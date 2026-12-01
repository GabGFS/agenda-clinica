import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { PgAgendamentosRepository } from '../../src/modules/agendamentos/agendamentos.repository';
import { chavesCache } from '../../src/shared/cache/chaves';
import { Conflito } from '../../src/shared/errors/app-error';
import { ADMIN, AGORA, aguardar, entrar, registrarPaciente, subirAmbiente, type AmbienteDeTeste } from './apoio';

const API = '/api/v1';
// Com o relógio fixo em terça 2026-12-01, quinta (03) e sexta (04) são os dias usados nos testes.
const QUINTA = '2026-12-03';
const SEXTA = '2026-12-04';

describe('API (integração com PostgreSQL e Redis reais)', () => {
  let ambiente: AmbienteDeTeste;
  let tokenAdmin: string;
  let ana: { id: string; token: string };
  let bruno: { id: string; token: string };
  let profissionalId: string;

  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const disponibilidade = (data: string) => `${API}/profissionais/${profissionalId}/disponibilidade?data=${data}`;

  before(async () => {
    ambiente = await subirAmbiente();
    tokenAdmin = await entrar(ambiente.app, ADMIN);
    ana = await registrarPaciente(ambiente.app, 'Ana Souza', 'ana@exemplo.com');
    bruno = await registrarPaciente(ambiente.app, 'Bruno Lima', 'bruno@exemplo.com');
  });

  after(async () => {
    await ambiente.encerrar();
  });

  describe('saúde e observabilidade', () => {
    it('readiness informa o estado de cada dependência', async () => {
      const resposta = await request(ambiente.app).get('/health/ready').expect(200);
      assert.deepEqual(resposta.body.dependencias, { postgres: 'ok', redis: 'ok' });
      assert.equal(resposta.body.status, 'ok');
    });

    it('toda resposta leva X-Request-Id, e o id recebido do proxy é preservado', async () => {
      const gerado = await request(ambiente.app).get(`${API}/health`).expect(200);
      assert.match(gerado.headers['x-request-id'], /^[0-9a-f-]{36}$/);
      const propagado = await request(ambiente.app).get(`${API}/health`).set('X-Request-Id', 'id-vindo-do-nginx-0001');
      assert.equal(propagado.headers['x-request-id'], 'id-vindo-do-nginx-0001');
    });

    it('expõe métricas no formato Prometheus', async () => {
      const resposta = await request(ambiente.app).get('/metrics').expect(200);
      assert.match(resposta.text, /http_requisicao_duracao_segundos_bucket/);
      assert.match(resposta.text, /cache_operacoes_total/);
    });
  });

  describe('identidade e tratamento de erros', () => {
    it('recusa e-mail duplicado com 409', async () => {
      const resposta = await request(ambiente.app)
        .post(`${API}/auth/registrar`)
        .send({ nome: 'Outra Ana', email: 'ANA@exemplo.com', senha: 'SenhaPaciente@1' })
        .expect(409);
      assert.equal(resposta.body.erro.codigo, 'CONFLITO');
    });

    it('entrada inválida vira 400 com a lista de campos', async () => {
      const resposta = await request(ambiente.app).post(`${API}/auth/registrar`).send({ nome: 'A', email: 'x', senha: '1' }).expect(400);
      assert.equal(resposta.body.erro.codigo, 'VALIDACAO');
      assert.deepEqual(resposta.body.erro.detalhes.map((detalhe: { campo: string }) => detalhe.campo), ['nome', 'email', 'senha']);
      assert.equal(resposta.body.erro.requestId, resposta.headers['x-request-id']);
    });

    it('login com senha errada e com e-mail inexistente dão a mesma resposta 401', async () => {
      const senhaErrada = await request(ambiente.app).post(`${API}/auth/login`).send({ email: 'ana@exemplo.com', senha: 'errada' }).expect(401);
      const emailInexistente = await request(ambiente.app).post(`${API}/auth/login`).send({ email: 'ninguem@exemplo.com', senha: 'errada' }).expect(401);
      assert.equal(senhaErrada.body.erro.mensagem, emailInexistente.body.erro.mensagem);
    });

    it('perfil exige token válido e não devolve o hash da senha', async () => {
      await request(ambiente.app).get(`${API}/auth/perfil`).expect(401);
      await request(ambiente.app).get(`${API}/auth/perfil`).set(bearer('token-invalido')).expect(401);
      const perfil = await request(ambiente.app).get(`${API}/auth/perfil`).set(bearer(ana.token)).expect(200);
      assert.equal(perfil.body.email, 'ana@exemplo.com');
      assert.equal(perfil.body.papel, 'PACIENTE');
      assert.equal('senhaHash' in perfil.body || 'senha_hash' in perfil.body, false);
    });

    it('JSON malformado vira 400 e rota inexistente vira 404, no mesmo formato de erro', async () => {
      const malformado = await request(ambiente.app).post(`${API}/auth/login`).set('Content-Type', 'application/json').send('{oi').expect(400);
      assert.equal(malformado.body.erro.codigo, 'JSON_INVALIDO');
      const inexistente = await request(ambiente.app).get(`${API}/nao-existe`).expect(404);
      assert.equal(inexistente.body.erro.codigo, 'NAO_ENCONTRADO');
    });
  });

  describe('profissionais: cache-aside com TTL e invalidação em updates', () => {
    it('só a clínica cadastra profissional', async () => {
      const corpo = {
        nome: 'Helena Prado',
        especialidade: 'Psicologia',
        registroProfissional: 'TESTE-0001',
        duracaoConsultaMin: 50,
        horarios: [
          { diaSemana: 4, horaInicio: '09:00', horaFim: '11:30' },
          { diaSemana: 5, horaInicio: '09:00', horaFim: '11:30' },
        ],
      };
      await request(ambiente.app).post(`${API}/profissionais`).send(corpo).expect(401);
      await request(ambiente.app).post(`${API}/profissionais`).set(bearer(ana.token)).send(corpo).expect(403);
      const criado = await request(ambiente.app).post(`${API}/profissionais`).set(bearer(tokenAdmin)).send(corpo).expect(201);
      profissionalId = criado.body.id;
      assert.equal(criado.body.horarios.length, 2);
      await request(ambiente.app).post(`${API}/profissionais`).set(bearer(tokenAdmin)).send(corpo).expect(409);
    });

    it('1a leitura é MISS, grava no Redis com TTL; 2a leitura é HIT', async () => {
      const primeira = await request(ambiente.app).get(`${API}/profissionais`).expect(200);
      assert.equal(primeira.headers['x-cache'], 'MISS');

      const ttl = await ambiente.redis.ttl(chavesCache.listaProfissionais);
      assert.ok(ttl > 0 && ttl <= ambiente.config.CACHE_TTL_PROFISSIONAIS_S, `TTL esperado entre 1 e 300, veio ${ttl}`);

      const segunda = await request(ambiente.app).get(`${API}/profissionais`).expect(200);
      assert.equal(segunda.headers['x-cache'], 'HIT');
      assert.deepEqual(segunda.body, primeira.body);
    });

    it('update invalida o cache: a leitura seguinte é MISS e já traz o dado novo', async () => {
      await request(ambiente.app).get(`${API}/profissionais/${profissionalId}`).expect(200);
      assert.equal((await request(ambiente.app).get(`${API}/profissionais/${profissionalId}`)).headers['x-cache'], 'HIT');

      await request(ambiente.app)
        .patch(`${API}/profissionais/${profissionalId}`)
        .set(bearer(tokenAdmin))
        .send({ especialidade: 'Psicologia Clínica' })
        .expect(200);
      assert.equal(await ambiente.redis.exists([chavesCache.listaProfissionais, chavesCache.profissional(profissionalId)]), 0);

      const item = await request(ambiente.app).get(`${API}/profissionais/${profissionalId}`).expect(200);
      assert.equal(item.headers['x-cache'], 'MISS');
      assert.equal(item.body.especialidade, 'Psicologia Clínica');
      const lista = await request(ambiente.app).get(`${API}/profissionais?especialidade=psicologia%20cl%C3%ADnica`).expect(200);
      assert.equal(lista.headers['x-cache'], 'MISS');
      assert.equal(lista.body.length, 1);
    });

    it('id malformado vira 400 e id inexistente vira 404, sem gravar nada no cache', async () => {
      await request(ambiente.app).get(`${API}/profissionais/123`).expect(400);
      const inexistente = '99999999-9999-4999-8999-999999999999';
      await request(ambiente.app).get(`${API}/profissionais/${inexistente}`).expect(404);
      assert.equal(await ambiente.redis.exists(chavesCache.profissional(inexistente)), 0);
    });
  });

  describe('agendamento: disponibilidade em cache, invalidação e eventos Pub/Sub', () => {
    let agendamentoId: string;
    const chaveQuinta = () => chavesCache.disponibilidade(profissionalId, QUINTA);
    const chaveSexta = () => chavesCache.disponibilidade(profissionalId, SEXTA);

    it('disponibilidade: MISS, depois HIT, com TTL curto no Redis', async () => {
      const primeira = await request(ambiente.app).get(disponibilidade(QUINTA)).expect(200);
      assert.equal(primeira.headers['x-cache'], 'MISS');
      assert.deepEqual(
        primeira.body.horariosLivres.map((horario: { inicio: string }) => horario.inicio),
        ['2026-12-03T12:00:00.000Z', '2026-12-03T12:50:00.000Z', '2026-12-03T13:40:00.000Z'],
      );
      const ttl = await ambiente.redis.ttl(chaveQuinta());
      assert.ok(ttl > 0 && ttl <= ambiente.config.CACHE_TTL_DISPONIBILIDADE_S, `TTL esperado entre 1 e 60, veio ${ttl}`);
      assert.equal((await request(ambiente.app).get(disponibilidade(QUINTA))).headers['x-cache'], 'HIT');
    });

    it('agendar grava no banco, invalida a chave do dia e publica agendamento.criado', async () => {
      const resposta = await request(ambiente.app)
        .post(`${API}/agendamentos`)
        .set(bearer(ana.token))
        .send({ profissionalId, inicio: '2026-12-03T09:00:00-03:00', observacao: 'Primeira consulta' })
        .expect(201);
      agendamentoId = resposta.body.id;
      assert.equal(resposta.body.status, 'PENDENTE');
      assert.equal(resposta.headers.location, `${API}/agendamentos/${agendamentoId}`);

      assert.equal(await ambiente.redis.exists(chaveQuinta()), 0, 'a chave de disponibilidade do dia foi invalidada');

      // O evento atravessa o Redis de verdade e chega ao assinante com o requestId da requisição.
      await aguardar(() => ambiente.eventosRecebidos.some((evento) => evento.tipo === 'agendamento.criado'));
      const evento = ambiente.eventosRecebidos.find((recebido) => recebido.tipo === 'agendamento.criado');
      assert.equal(evento?.correlationId, resposta.headers['x-request-id']);
      assert.equal(evento?.dados.agendamentoId, agendamentoId);
      assert.deepEqual(evento?.dados.paciente, { id: ana.id, nome: 'Ana Souza', email: 'ana@exemplo.com' });
    });

    it('depois de agendar, a disponibilidade é recalculada (MISS) sem o horário ocupado', async () => {
      const resposta = await request(ambiente.app).get(disponibilidade(QUINTA)).expect(200);
      assert.equal(resposta.headers['x-cache'], 'MISS');
      assert.deepEqual(
        resposta.body.horariosLivres.map((horario: { inicio: string }) => horario.inicio),
        ['2026-12-03T12:50:00.000Z', '2026-12-03T13:40:00.000Z'],
      );
    });

    it('recusa horário ocupado (409) e horário fora da grade (422)', async () => {
      const ocupado = await request(ambiente.app)
        .post(`${API}/agendamentos`)
        .set(bearer(bruno.token))
        .send({ profissionalId, inicio: '2026-12-03T09:00:00-03:00' })
        .expect(409);
      assert.equal(ocupado.body.erro.codigo, 'CONFLITO');
      const foraDaGrade = await request(ambiente.app)
        .post(`${API}/agendamentos`)
        .set(bearer(bruno.token))
        .send({ profissionalId, inicio: '2026-12-03T09:10:00-03:00' })
        .expect(422);
      assert.equal(foraDaGrade.body.erro.codigo, 'REGRA_DE_NEGOCIO');
    });

    it('duas requisições simultâneas para o mesmo horário: uma entra, a outra recebe 409', async () => {
      const corpo = { profissionalId, inicio: '2026-12-03T10:40:00-03:00' };
      const respostas = await Promise.all([
        request(ambiente.app).post(`${API}/agendamentos`).set(bearer(ana.token)).send(corpo),
        request(ambiente.app).post(`${API}/agendamentos`).set(bearer(bruno.token)).send(corpo),
      ]);
      assert.deepEqual(respostas.map((resposta) => resposta.status).sort(), [201, 409]);
      const { rows } = await ambiente.pool.query(
        `SELECT count(*)::int AS total FROM agendamentos WHERE profissional_id = $1 AND inicio = $2`,
        [profissionalId, corpo.inicio],
      );
      assert.equal(rows[0].total, 1);
    });

    it('paciente não confirma (403) nem alcança agendamento de outro paciente (404)', async () => {
      await request(ambiente.app).patch(`${API}/agendamentos/${agendamentoId}/confirmar`).set(bearer(ana.token)).expect(403);
      await request(ambiente.app).get(`${API}/agendamentos/${agendamentoId}`).set(bearer(bruno.token)).expect(404);
      await request(ambiente.app).patch(`${API}/agendamentos/${agendamentoId}/cancelar`).set(bearer(bruno.token)).send({}).expect(404);
    });

    it('clínica confirma e o evento agendamento.confirmado circula', async () => {
      const resposta = await request(ambiente.app).patch(`${API}/agendamentos/${agendamentoId}/confirmar`).set(bearer(tokenAdmin)).expect(200);
      assert.equal(resposta.body.status, 'CONFIRMADO');
      await aguardar(() => ambiente.eventosRecebidos.some((evento) => evento.tipo === 'agendamento.confirmado'));
      await request(ambiente.app).patch(`${API}/agendamentos/${agendamentoId}/confirmar`).set(bearer(tokenAdmin)).expect(422);
    });

    it('remarcar invalida a disponibilidade do dia antigo e do dia novo', async () => {
      await request(ambiente.app).get(disponibilidade(QUINTA)).expect(200);
      await request(ambiente.app).get(disponibilidade(SEXTA)).expect(200);
      assert.equal(await ambiente.redis.exists([chaveQuinta(), chaveSexta()]), 2);

      const resposta = await request(ambiente.app)
        .patch(`${API}/agendamentos/${agendamentoId}/remarcar`)
        .set(bearer(ana.token))
        .send({ inicio: '2026-12-04T09:00:00-03:00' })
        .expect(200);
      assert.equal(resposta.body.inicio, '2026-12-04T12:00:00.000Z');
      assert.equal(resposta.body.status, 'PENDENTE');
      assert.equal(await ambiente.redis.exists([chaveQuinta(), chaveSexta()]), 0);

      await aguardar(() => ambiente.eventosRecebidos.some((evento) => evento.tipo === 'agendamento.remarcado'));
      const evento = ambiente.eventosRecebidos.find((recebido) => recebido.tipo === 'agendamento.remarcado');
      assert.equal(evento?.dados.inicioAnterior, '2026-12-03T12:00:00.000Z');
    });

    it('cancelar libera o horário e publica agendamento.cancelado', async () => {
      await request(ambiente.app).get(disponibilidade(SEXTA)).expect(200);
      const resposta = await request(ambiente.app)
        .patch(`${API}/agendamentos/${agendamentoId}/cancelar`)
        .set(bearer(ana.token))
        .send({ motivo: 'Viagem' })
        .expect(200);
      assert.equal(resposta.body.status, 'CANCELADO');
      assert.equal(resposta.body.motivoCancelamento, 'Viagem');

      const livres = await request(ambiente.app).get(disponibilidade(SEXTA)).expect(200);
      assert.equal(livres.headers['x-cache'], 'MISS');
      assert.equal(livres.body.horariosLivres.length, 3);
      await aguardar(() => ambiente.eventosRecebidos.some((evento) => evento.tipo === 'agendamento.cancelado'));
    });

    it('listagem: o paciente vê só os seus; a clínica filtra por status', async () => {
      const daAna = await request(ambiente.app).get(`${API}/agendamentos`).set(bearer(ana.token)).expect(200);
      assert.equal(daAna.body.itens.every((item: { paciente: { id: string } }) => item.paciente.id === ana.id), true);
      const cancelados = await request(ambiente.app).get(`${API}/agendamentos?status=CANCELADO`).set(bearer(tokenAdmin)).expect(200);
      assert.equal(cancelados.body.total, 1);
      assert.equal(cancelados.body.itens[0].id, agendamentoId);
      const todos = await request(ambiente.app).get(`${API}/agendamentos?limite=1`).set(bearer(tokenAdmin)).expect(200);
      assert.equal(todos.body.total, 2);
      assert.equal(todos.body.itens.length, 1);
    });

    it('concorrência otimista: duas alterações a partir da mesma versão, só a primeira grava', async () => {
      const criado = await request(ambiente.app)
        .post(`${API}/agendamentos`)
        .set(bearer(bruno.token))
        .send({ profissionalId, inicio: '2026-12-03T09:50:00-03:00' })
        .expect(201);

      // Duas operações leem o mesmo agendamento (mesma versão) antes de qualquer uma gravar.
      const repositorio = new PgAgendamentosRepository(ambiente.pool);
      const copiaDaClinica = await repositorio.buscarPorId(criado.body.id);
      const copiaDoPaciente = await repositorio.buscarPorId(criado.body.id);
      assert.ok(copiaDaClinica && copiaDoPaciente);

      copiaDaClinica.confirmar();
      await repositorio.atualizar(copiaDaClinica);

      copiaDoPaciente.cancelar({ motivo: null, porPaciente: true }, AGORA);
      await assert.rejects(repositorio.atualizar(copiaDoPaciente), Conflito);

      const gravado = await repositorio.buscarPorId(criado.body.id);
      assert.equal(gravado?.status, 'CONFIRMADO', 'a alteração feita sobre a versão antiga não sobrescreveu a primeira');
      assert.equal(gravado?.versao, 2);
    });

    it('redefinir a grade invalida toda a disponibilidade em cache do profissional', async () => {
      await request(ambiente.app).get(disponibilidade(QUINTA)).expect(200);
      await request(ambiente.app).get(disponibilidade(SEXTA)).expect(200);
      await request(ambiente.app)
        .put(`${API}/profissionais/${profissionalId}/horarios`)
        .set(bearer(tokenAdmin))
        .send({ horarios: [{ diaSemana: 5, horaInicio: '14:00', horaFim: '15:40' }] })
        .expect(200);
      assert.equal(await ambiente.redis.exists([chaveQuinta(), chaveSexta()]), 0);
      const sexta = await request(ambiente.app).get(disponibilidade(SEXTA)).expect(200);
      assert.deepEqual(
        sexta.body.horariosLivres.map((horario: { inicio: string }) => horario.inicio),
        ['2026-12-04T17:00:00.000Z', '2026-12-04T17:50:00.000Z'],
      );
    });

    it('as métricas registram hits, misses, invalidações e eventos', async () => {
      const texto = (await request(ambiente.app).get('/metrics').expect(200)).text;
      assert.match(texto, /cache_operacoes_total\{recurso="disponibilidade",resultado="hit",servico="teste"\} [1-9]/);
      assert.match(texto, /cache_operacoes_total\{recurso="disponibilidade",resultado="miss",servico="teste"\} [1-9]/);
      assert.match(texto, /cache_operacoes_total\{recurso="disponibilidade",resultado="invalidado",servico="teste"\} [1-9]/);
      assert.match(texto, /eventos_publicados_total\{tipo="agendamento.criado",resultado="ok",servico="teste"\} 3/);
      assert.match(texto, /eventos_consumidos_total\{tipo="agendamento.cancelado",resultado="ok",servico="teste"\} 1/);
    });
  });
});
