import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { criarAplicacao } from '../../src/app';
import { RedisCacheStore } from '../../src/shared/cache/cache-store';
import { CacheService } from '../../src/shared/cache/cache.service';
import { criarClienteRedis } from '../../src/shared/cache/redis';
import { RedisPublicadorDeEventos } from '../../src/shared/events/redis-publicador';
import { Metricas } from '../../src/shared/metrics/metricas';
import { CircuitBreaker, type EstadoCircuito } from '../../src/shared/resilience/circuit-breaker';
import { loggerSilencioso } from '../apoio/fakes';
import { ADMIN, AGORA, configDeTeste, entrar, registrarPaciente, subirAmbiente, type AmbienteDeTeste } from './apoio';

const API = '/api/v1';
/** Porta em que nenhum Redis está ouvindo: simula o Redis fora do ar. */
const REDIS_FORA_DO_AR = 'redis://127.0.0.1:6399';

describe('Resiliência: API com o Redis fora do ar', () => {
  let base: AmbienteDeTeste;
  let app: ReturnType<typeof criarAplicacao>['app'];
  let disjuntor: CircuitBreaker;
  const transicoes: EstadoCircuito[] = [];
  let redisQuebrado: ReturnType<typeof criarClienteRedis>;

  before(async () => {
    // Banco limpo e migrado pelo ambiente padrão; a aplicação sob teste usa um Redis inalcançável.
    base = await subirAmbiente();
    const config = configDeTeste(REDIS_FORA_DO_AR);
    redisQuebrado = criarClienteRedis({ url: REDIS_FORA_DO_AR, nome: 'teste-fora', filaOffline: false }, loggerSilencioso);
    redisQuebrado.connect().catch(() => undefined);

    const metricas = new Metricas('teste-resiliencia');
    disjuntor = new CircuitBreaker({
      nome: 'redis-cache',
      limiteDeFalhas: 3,
      tempoAbertoMs: 60_000,
      aoMudarEstado: (_de, para) => transicoes.push(para),
    });
    const cache = new CacheService(new RedisCacheStore(redisQuebrado), disjuntor, loggerSilencioso, metricas, { timeoutMs: 300 });
    const publicador = new RedisPublicadorDeEventos(redisQuebrado, loggerSilencioso, metricas, { origem: 'api', timeoutMs: 300 });
    ({ app } = criarAplicacao({
      config,
      versao: 'teste',
      logger: loggerSilencioso,
      metricas,
      pool: base.pool,
      cache,
      publicador,
      redisRespondendo: async () => redisQuebrado.isReady,
      relogio: () => AGORA,
    }));
  });

  after(async () => {
    redisQuebrado.destroy();
    await base.encerrar();
  });

  it('readiness responde 200 "degradado": o Redis é opcional, o PostgreSQL não', async () => {
    const resposta = await request(app).get('/health/ready').expect(200);
    assert.equal(resposta.body.status, 'degradado');
    assert.deepEqual(resposta.body.dependencias, { postgres: 'ok', redis: 'indisponivel' });
  });

  it('leituras continuam funcionando direto do banco (X-Cache: BYPASS)', async () => {
    const resposta = await request(app).get(`${API}/profissionais`).expect(200);
    assert.equal(resposta.headers['x-cache'], 'BYPASS');
    assert.deepEqual(resposta.body, []);
  });

  it('escritas continuam funcionando: cadastro, agendamento e cancelamento', async () => {
    const tokenAdmin = await entrar(app, ADMIN);
    const profissional = await request(app)
      .post(`${API}/profissionais`)
      .set({ Authorization: `Bearer ${tokenAdmin}` })
      .send({
        nome: 'Caio Mendes',
        especialidade: 'Clínica Geral',
        registroProfissional: 'TESTE-0002',
        duracaoConsultaMin: 30,
        horarios: [{ diaSemana: 4, horaInicio: '09:00', horaFim: '10:00' }],
      })
      .expect(201);

    const paciente = await registrarPaciente(app, 'Carla Dias', 'carla@exemplo.com');
    const livres = await request(app).get(`${API}/profissionais/${profissional.body.id}/disponibilidade?data=2026-12-03`).expect(200);
    assert.equal(livres.headers['x-cache'], 'BYPASS');
    assert.equal(livres.body.horariosLivres.length, 2);

    const agendamento = await request(app)
      .post(`${API}/agendamentos`)
      .set({ Authorization: `Bearer ${paciente.token}` })
      .send({ profissionalId: profissional.body.id, inicio: livres.body.horariosLivres[0].inicio })
      .expect(201);
    await request(app)
      .patch(`${API}/agendamentos/${agendamento.body.id}/cancelar`)
      .set({ Authorization: `Bearer ${paciente.token}` })
      .send({})
      .expect(200);
  });

  it('o circuit breaker abriu depois das falhas seguidas e a API não espera mais pelo Redis', async () => {
    assert.equal(disjuntor.estadoAtual, 'ABERTO');
    assert.deepEqual(transicoes, ['ABERTO']);
    const inicio = Date.now();
    await request(app).get(`${API}/profissionais`).expect(200);
    assert.ok(Date.now() - inicio < 250, 'com o circuito aberto a resposta não paga timeout de Redis');
  });
});
