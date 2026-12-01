import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { carregarConfigApi, carregarConfigWorker } from '../../src/config/env';
import { criarAgendamentoSchema, listarAgendamentosQuerySchema } from '../../src/modules/agendamentos/dto/agendamento.dto';
import { registrarSchema } from '../../src/modules/identidade/dto/registrar.dto';
import { atualizarProfissionalSchema, criarProfissionalSchema } from '../../src/modules/profissionais/dto/profissional.dto';

describe('DTOs (validação de entrada)', () => {
  it('registrar: normaliza o e-mail e recusa senha curta', () => {
    const valido = registrarSchema.parse({ nome: '  Ana Souza ', email: 'Ana@Exemplo.COM', senha: 'SenhaForte1' });
    assert.equal(valido.nome, 'Ana Souza');
    assert.equal(valido.email, 'ana@exemplo.com');
    assert.equal(registrarSchema.safeParse({ nome: 'Ana Souza', email: 'ana@exemplo.com', senha: '123' }).success, false);
  });

  it('criar agendamento: exige UUID e data com fuso', () => {
    const base = { profissionalId: '11111111-1111-4111-8111-111111111111' };
    assert.equal(criarAgendamentoSchema.safeParse({ ...base, inicio: '2026-12-03T09:00:00-03:00' }).success, true);
    assert.equal(criarAgendamentoSchema.safeParse({ ...base, inicio: '2026-12-03T09:00:00' }).success, false);
    assert.equal(criarAgendamentoSchema.safeParse({ profissionalId: 'abc', inicio: '2026-12-03T09:00:00-03:00' }).success, false);
  });

  it('listar agendamentos: aplica padrões de paginação e limita o tamanho da página', () => {
    assert.deepEqual(listarAgendamentosQuerySchema.parse({}), { pagina: 1, limite: 20 });
    assert.deepEqual(listarAgendamentosQuerySchema.parse({ pagina: '3', limite: '50' }), { pagina: 3, limite: 50 });
    assert.equal(listarAgendamentosQuerySchema.safeParse({ limite: '500' }).success, false);
    assert.equal(listarAgendamentosQuerySchema.safeParse({ status: 'INEXISTENTE' }).success, false);
  });

  it('profissional: recusa faixas sobrepostas, hora fora do formato e duração que não é múltiplo de 5', () => {
    const base = { nome: 'Helena Prado', especialidade: 'Psicologia', registroProfissional: 'DEMO-1', duracaoConsultaMin: 50 };
    const faixa = (horaInicio: string, horaFim: string) => ({ diaSemana: 1, horaInicio, horaFim });
    assert.equal(criarProfissionalSchema.safeParse({ ...base, horarios: [faixa('08:00', '12:00'), faixa('14:00', '18:00')] }).success, true);
    assert.equal(criarProfissionalSchema.safeParse({ ...base, horarios: [faixa('08:00', '12:00'), faixa('11:00', '13:00')] }).success, false);
    assert.equal(criarProfissionalSchema.safeParse({ ...base, horarios: [faixa('12:00', '08:00')] }).success, false);
    assert.equal(criarProfissionalSchema.safeParse({ ...base, horarios: [faixa('8h', '12:00')] }).success, false);
    assert.equal(criarProfissionalSchema.safeParse({ ...base, duracaoConsultaMin: 47 }).success, false);
    assert.deepEqual(criarProfissionalSchema.parse(base).horarios, []);
  });

  it('atualizar profissional: exige ao menos um campo', () => {
    assert.equal(atualizarProfissionalSchema.safeParse({}).success, false);
    assert.equal(atualizarProfissionalSchema.safeParse({ ativo: false }).success, true);
  });
});

describe('Configuração de ambiente', () => {
  const minimo = {
    DATABASE_URL: 'postgres://usuario:senha@localhost:5432/agenda',
    REDIS_URL: 'redis://localhost:6379',
    JWT_SECRET: 'x'.repeat(32),
  };

  it('aplica os padrões e converte os tipos', () => {
    const config = carregarConfigApi({ ...minimo, PORT: '4000', SEED_DEMO: 'true' });
    assert.equal(config.PORT, 4000);
    assert.equal(config.SEED_DEMO, true);
    assert.equal(config.RUN_MIGRATIONS, true);
    assert.equal(config.CACHE_TTL_DISPONIBILIDADE_S, 60);
    assert.equal(config.CACHE_TTL_PROFISSIONAIS_S, 300);
    assert.equal(config.CLINIC_TIMEZONE, 'America/Sao_Paulo');
  });

  it('variável vazia conta como ausente', () => {
    const config = carregarConfigApi({ ...minimo, ADMIN_EMAIL: '', ADMIN_PASSWORD: '' });
    assert.equal(config.ADMIN_EMAIL, undefined);
    assert.equal(config.ADMIN_PASSWORD, undefined);
  });

  it('falha na subida listando o que está errado', () => {
    assert.throws(() => carregarConfigApi({ ...minimo, JWT_SECRET: 'curto' }), /JWT_SECRET/);
    assert.throws(() => carregarConfigApi({ REDIS_URL: 'redis://localhost' }), /DATABASE_URL/);
  });

  it('o worker só exige o Redis', () => {
    const config = carregarConfigWorker({ REDIS_URL: 'redis://localhost:6379' });
    assert.equal(config.WORKER_PORT, 3001);
    assert.equal(config.NOTIFICACAO_TENTATIVAS, 3);
  });
});
