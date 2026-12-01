import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { AgendamentosService } from '../../../src/modules/agendamentos/agendamentos.service';
import { DisponibilidadeService } from '../../../src/modules/agendamentos/disponibilidade.service';
import type { AgendaDoProfissional } from '../../../src/modules/agendamentos/portas';
import { chavesCache } from '../../../src/shared/cache/chaves';
import { AcessoNegado, Conflito, ErroDeValidacao, NaoEncontrado, RegraDeNegocio } from '../../../src/shared/errors/app-error';
import type { UsuarioAutenticado } from '../../../src/shared/security/token';
import { AgendamentosRepositoryEmMemoria, criarCacheDeTeste, loggerSilencioso, PublicadorEmMemoria } from '../../apoio/fakes';

const FUSO = 'America/Sao_Paulo';
const PROFISSIONAL_ID = '11111111-1111-4111-8111-111111111111';
const PACIENTE: UsuarioAutenticado = { id: '22222222-2222-4222-8222-222222222222', papel: 'PACIENTE' };
const OUTRO_PACIENTE: UsuarioAutenticado = { id: '33333333-3333-4333-8333-333333333333', papel: 'PACIENTE' };
const ADMIN: UsuarioAutenticado = { id: '44444444-4444-4444-8444-444444444444', papel: 'ADMIN' };

// Terça-feira, 2026-12-01, meio-dia em São Paulo. Quinta (dia 3) e sexta (dia 4) têm grade.
const AGORA = new Date('2026-12-01T12:00:00-03:00');
const QUINTA_9H = '2026-12-03T09:00:00-03:00';
const QUINTA_9H50 = '2026-12-03T09:50:00-03:00';
const SEXTA_9H = '2026-12-04T09:00:00-03:00';

const profissional: AgendaDoProfissional = {
  id: PROFISSIONAL_ID,
  nome: 'Profissional de Teste',
  ativo: true,
  duracaoConsultaMin: 50,
  horarios: [
    { diaSemana: 4, horaInicio: '09:00', horaFim: '11:30' },
    { diaSemana: 5, horaInicio: '09:00', horaFim: '11:30' },
  ],
};

function montar() {
  const { cache, store } = criarCacheDeTeste();
  const repositorio = new AgendamentosRepositoryEmMemoria();
  const publicador = new PublicadorEmMemoria();
  let agora = AGORA;
  const comuns = {
    repositorio,
    cache,
    fuso: FUSO,
    relogio: () => agora,
    profissionais: { buscarAgenda: async (id: string) => (id === PROFISSIONAL_ID ? profissional : null) },
  };
  const service = new AgendamentosService({
    ...comuns,
    publicador,
    pacientes: { ehPaciente: async (id: string) => id === PACIENTE.id || id === OUTRO_PACIENTE.id },
    logger: loggerSilencioso,
  });
  const disponibilidade = new DisponibilidadeService({ ...comuns, ttlSegundos: 60 });
  return { service, disponibilidade, store, publicador, definirAgora: (data: Date) => (agora = data) };
}

describe('AgendamentosService', () => {
  let contexto: ReturnType<typeof montar>;
  beforeEach(() => {
    contexto = montar();
  });

  const chaveDaQuinta = chavesCache.disponibilidade(PROFISSIONAL_ID, '2026-12-03');
  const chaveDaSexta = chavesCache.disponibilidade(PROFISSIONAL_ID, '2026-12-04');

  describe('agendar', () => {
    it('cria o agendamento PENDENTE e publica agendamento.criado com os dados do envelope', async () => {
      const { service, publicador } = contexto;
      const criado = await service.agendar({ profissionalId: PROFISSIONAL_ID, inicio: QUINTA_9H }, PACIENTE);

      assert.equal(criado.status, 'PENDENTE');
      assert.equal(criado.inicio, '2026-12-03T12:00:00.000Z');
      assert.equal(criado.fim, '2026-12-03T12:50:00.000Z');
      assert.equal(criado.paciente.id, PACIENTE.id);
      assert.equal('email' in criado.paciente, false, 'o e-mail do paciente não sai na resposta');

      assert.deepEqual(publicador.tipos, ['agendamento.criado']);
      const dados = publicador.publicados[0].dados;
      assert.equal(dados.agendamentoId, criado.id);
      assert.equal(dados.status, 'PENDENTE');
      assert.deepEqual(dados.paciente, { id: PACIENTE.id, nome: 'Paciente de Teste', email: 'paciente@exemplo.com' });
    });

    it('invalida o cache de disponibilidade do dia agendado', async () => {
      const { service, disponibilidade, store } = contexto;
      const antes = await disponibilidade.consultar(PROFISSIONAL_ID, '2026-12-03');
      assert.equal(antes.origem, 'MISS');
      assert.equal(antes.valor.horariosLivres.length, 3);
      assert.equal(store.dados.has(chaveDaQuinta), true);

      await service.agendar({ profissionalId: PROFISSIONAL_ID, inicio: QUINTA_9H }, PACIENTE);
      assert.equal(store.dados.has(chaveDaQuinta), false, 'a chave do dia foi removida');

      const depois = await disponibilidade.consultar(PROFISSIONAL_ID, '2026-12-03');
      assert.equal(depois.origem, 'MISS');
      assert.deepEqual(
        depois.valor.horariosLivres.map((horario) => horario.inicio),
        ['2026-12-03T12:50:00.000Z', '2026-12-03T13:40:00.000Z'],
      );
    });

    it('recusa horário fora da grade do profissional', async () => {
      const { service, publicador } = contexto;
      await assert.rejects(
        service.agendar({ profissionalId: PROFISSIONAL_ID, inicio: '2026-12-03T09:10:00-03:00' }, PACIENTE),
        RegraDeNegocio,
      );
      await assert.rejects(
        service.agendar({ profissionalId: PROFISSIONAL_ID, inicio: '2026-12-02T09:00:00-03:00' }, PACIENTE),
        /fora da grade/,
      );
      assert.deepEqual(publicador.tipos, [], 'nada é publicado quando a regra de negócio recusa');
    });

    it('recusa o mesmo horário duas vezes com Conflito', async () => {
      const { service } = contexto;
      await service.agendar({ profissionalId: PROFISSIONAL_ID, inicio: QUINTA_9H }, PACIENTE);
      await assert.rejects(service.agendar({ profissionalId: PROFISSIONAL_ID, inicio: QUINTA_9H }, OUTRO_PACIENTE), Conflito);
    });

    it('paciente só agenda para si; a clínica precisa informar um paciente válido', async () => {
      const { service } = contexto;
      const base = { profissionalId: PROFISSIONAL_ID, inicio: QUINTA_9H };
      await assert.rejects(service.agendar({ ...base, pacienteId: OUTRO_PACIENTE.id }, PACIENTE), AcessoNegado);
      await assert.rejects(service.agendar(base, ADMIN), ErroDeValidacao);
      await assert.rejects(service.agendar({ ...base, pacienteId: ADMIN.id }, ADMIN), NaoEncontrado);
      const emNomeDoPaciente = await service.agendar({ ...base, pacienteId: PACIENTE.id }, ADMIN);
      assert.equal(emNomeDoPaciente.paciente.id, PACIENTE.id);
    });

    it('profissional inexistente vira NaoEncontrado', async () => {
      const { service } = contexto;
      await assert.rejects(
        service.agendar({ profissionalId: '99999999-9999-4999-8999-999999999999', inicio: QUINTA_9H }, PACIENTE),
        NaoEncontrado,
      );
    });
  });

  describe('alterações de estado', () => {
    it('confirmar publica o evento e não mexe no cache de disponibilidade', async () => {
      const { service, disponibilidade, store, publicador } = contexto;
      const criado = await service.agendar({ profissionalId: PROFISSIONAL_ID, inicio: QUINTA_9H }, PACIENTE);
      await disponibilidade.consultar(PROFISSIONAL_ID, '2026-12-03');

      const confirmado = await service.confirmar(criado.id, ADMIN);
      assert.equal(confirmado.status, 'CONFIRMADO');
      assert.deepEqual(publicador.tipos, ['agendamento.criado', 'agendamento.confirmado']);
      assert.equal(store.dados.has(chaveDaQuinta), true, 'confirmar não libera horário, o cache continua válido');
    });

    it('cancelar libera o horário: invalida o cache e publica agendamento.cancelado', async () => {
      const { service, disponibilidade, store, publicador } = contexto;
      const criado = await service.agendar({ profissionalId: PROFISSIONAL_ID, inicio: QUINTA_9H }, PACIENTE);
      await disponibilidade.consultar(PROFISSIONAL_ID, '2026-12-03');

      const cancelado = await service.cancelar(criado.id, { motivo: 'Imprevisto' }, PACIENTE);
      assert.equal(cancelado.status, 'CANCELADO');
      assert.equal(store.dados.has(chaveDaQuinta), false);
      assert.equal(publicador.publicados.at(-1)?.tipo, 'agendamento.cancelado');
      assert.equal(publicador.publicados.at(-1)?.dados.motivoCancelamento, 'Imprevisto');

      const livres = (await disponibilidade.consultar(PROFISSIONAL_ID, '2026-12-03')).valor.horariosLivres;
      assert.equal(livres.length, 3, 'o horário cancelado voltou a ficar livre');
    });

    it('remarcar invalida o dia antigo e o dia novo', async () => {
      const { service, disponibilidade, store, publicador } = contexto;
      const criado = await service.agendar({ profissionalId: PROFISSIONAL_ID, inicio: QUINTA_9H }, PACIENTE);
      await disponibilidade.consultar(PROFISSIONAL_ID, '2026-12-03');
      await disponibilidade.consultar(PROFISSIONAL_ID, '2026-12-04');

      const remarcado = await service.remarcar(criado.id, { inicio: SEXTA_9H }, PACIENTE);
      assert.equal(remarcado.inicio, '2026-12-04T12:00:00.000Z');
      assert.equal(remarcado.status, 'PENDENTE');
      assert.equal(store.dados.has(chaveDaQuinta), false);
      assert.equal(store.dados.has(chaveDaSexta), false);
      assert.equal(publicador.publicados.at(-1)?.tipo, 'agendamento.remarcado');
      assert.equal(publicador.publicados.at(-1)?.dados.inicioAnterior, '2026-12-03T12:00:00.000Z');
    });

    it('remarcar para horário ocupado é Conflito e o agendamento continua onde estava', async () => {
      const { service } = contexto;
      const primeiro = await service.agendar({ profissionalId: PROFISSIONAL_ID, inicio: QUINTA_9H }, PACIENTE);
      await service.agendar({ profissionalId: PROFISSIONAL_ID, inicio: QUINTA_9H50 }, OUTRO_PACIENTE);
      await assert.rejects(service.remarcar(primeiro.id, { inicio: QUINTA_9H50 }, PACIENTE), Conflito);
      assert.equal((await service.buscar(primeiro.id, PACIENTE)).inicio, '2026-12-03T12:00:00.000Z');
    });

    it('regra do agregado bloqueia cancelamento do paciente em cima da hora', async () => {
      const { service, publicador, definirAgora } = contexto;
      const criado = await service.agendar({ profissionalId: PROFISSIONAL_ID, inicio: QUINTA_9H }, PACIENTE);
      definirAgora(new Date('2026-12-03T08:00:00-03:00'));
      await assert.rejects(service.cancelar(criado.id, {}, PACIENTE), /120 minutos/);
      assert.deepEqual(publicador.tipos, ['agendamento.criado']);
    });
  });

  describe('autorização', () => {
    it('paciente não enxerga nem altera agendamento de outro paciente', async () => {
      const { service } = contexto;
      const criado = await service.agendar({ profissionalId: PROFISSIONAL_ID, inicio: QUINTA_9H }, PACIENTE);
      await assert.rejects(service.buscar(criado.id, OUTRO_PACIENTE), NaoEncontrado);
      await assert.rejects(service.cancelar(criado.id, {}, OUTRO_PACIENTE), NaoEncontrado);
      await assert.rejects(service.remarcar(criado.id, { inicio: SEXTA_9H }, OUTRO_PACIENTE), NaoEncontrado);
    });

    it('listagem do paciente traz só os dele; a da clínica traz todos', async () => {
      const { service } = contexto;
      await service.agendar({ profissionalId: PROFISSIONAL_ID, inicio: QUINTA_9H }, PACIENTE);
      await service.agendar({ profissionalId: PROFISSIONAL_ID, inicio: QUINTA_9H50 }, OUTRO_PACIENTE);
      const query = { pagina: 1, limite: 20 };
      assert.equal((await service.listar(query, PACIENTE)).total, 1);
      assert.equal((await service.listar(query, ADMIN)).total, 2);
    });
  });
});

describe('DisponibilidadeService', () => {
  it('segunda consulta do mesmo dia vem do cache', async () => {
    const { disponibilidade } = montar();
    assert.equal((await disponibilidade.consultar(PROFISSIONAL_ID, '2026-12-03')).origem, 'MISS');
    assert.equal((await disponibilidade.consultar(PROFISSIONAL_ID, '2026-12-03')).origem, 'HIT');
  });

  it('horários que já passaram saem da resposta mesmo quando o valor vem do cache', async () => {
    const { disponibilidade, definirAgora } = montar();
    assert.equal((await disponibilidade.consultar(PROFISSIONAL_ID, '2026-12-03')).valor.horariosLivres.length, 3);
    definirAgora(new Date('2026-12-03T09:30:00-03:00'));
    const depois = await disponibilidade.consultar(PROFISSIONAL_ID, '2026-12-03');
    assert.equal(depois.origem, 'HIT');
    assert.deepEqual(
      depois.valor.horariosLivres.map((horario) => horario.inicio),
      ['2026-12-03T12:50:00.000Z', '2026-12-03T13:40:00.000Z'],
    );
  });

  it('recusa data no passado e profissional inexistente', async () => {
    const { disponibilidade } = montar();
    await assert.rejects(disponibilidade.consultar(PROFISSIONAL_ID, '2026-11-30'), RegraDeNegocio);
    await assert.rejects(disponibilidade.consultar('99999999-9999-4999-8999-999999999999', '2026-12-03'), NaoEncontrado);
  });
});
