import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Agendamento } from '../../../src/modules/agendamentos/domain/agendamento';
import { dataNoFuso, exigirDataNaJanela, gerarPeriodosDoDia, limitesDoDia } from '../../../src/modules/agendamentos/domain/grade';
import { Periodo } from '../../../src/modules/agendamentos/domain/periodo';
import { RegraDeNegocio } from '../../../src/shared/errors/app-error';

const FUSO = 'America/Sao_Paulo';
const instante = (iso: string): Date => new Date(iso);
const periodo = (inicio: string, fim: string): Periodo => Periodo.criar(instante(inicio), instante(fim));

const AGORA = instante('2026-12-01T12:00:00-03:00');
const CONSULTA = periodo('2026-12-03T09:00:00-03:00', '2026-12-03T09:50:00-03:00');

function novoAgendamento(p: Periodo = CONSULTA): Agendamento {
  return Agendamento.agendar({ id: 'ag-1', profissionalId: 'prof-1', pacienteId: 'pac-1', periodo: p, observacao: null }, AGORA);
}

describe('Periodo (value object)', () => {
  it('não aceita fim antes ou igual ao início', () => {
    assert.throws(() => periodo('2026-12-03T10:00:00-03:00', '2026-12-03T10:00:00-03:00'), RegraDeNegocio);
    assert.throws(() => periodo('2026-12-03T10:00:00-03:00', '2026-12-03T09:00:00-03:00'), RegraDeNegocio);
  });

  it('é imutável e se compara por valor', () => {
    const a = periodo('2026-12-03T09:00:00-03:00', '2026-12-03T09:50:00-03:00');
    const b = periodo('2026-12-03T12:00:00Z', '2026-12-03T12:50:00Z');
    assert.equal(a.igualA(b), true);
    assert.equal(Object.isFrozen(a), true);
    assert.equal(a.duracaoEmMinutos, 50);
  });

  it('detecta sobreposição; períodos encostados não se sobrepõem', () => {
    const base = periodo('2026-12-03T09:00:00-03:00', '2026-12-03T09:50:00-03:00');
    assert.equal(base.sobrepoe(periodo('2026-12-03T09:30:00-03:00', '2026-12-03T10:20:00-03:00')), true);
    assert.equal(base.sobrepoe(periodo('2026-12-03T09:50:00-03:00', '2026-12-03T10:40:00-03:00')), false);
    assert.equal(base.sobrepoe(periodo('2026-12-03T08:00:00-03:00', '2026-12-03T09:00:00-03:00')), false);
  });
});

describe('Agendamento (raiz do agregado)', () => {
  it('nasce PENDENTE e registra o evento agendamento.criado', () => {
    const agendamento = novoAgendamento();
    assert.equal(agendamento.status, 'PENDENTE');
    assert.deepEqual(agendamento.extrairEventos().map((evento) => evento.tipo), ['agendamento.criado']);
    assert.deepEqual(agendamento.extrairEventos(), [], 'os eventos são entregues uma única vez');
  });

  it('não permite agendar no passado', () => {
    const passado = periodo('2026-12-01T09:00:00-03:00', '2026-12-01T09:50:00-03:00');
    assert.throws(() => novoAgendamento(passado), /já passou/);
  });

  it('confirma apenas agendamento pendente', () => {
    const agendamento = novoAgendamento();
    agendamento.confirmar();
    assert.equal(agendamento.status, 'CONFIRMADO');
    assert.throws(() => agendamento.confirmar(), RegraDeNegocio);
  });

  it('paciente cancela com antecedência e o motivo fica registrado', () => {
    const agendamento = novoAgendamento();
    agendamento.cancelar({ motivo: 'Imprevisto', porPaciente: true }, AGORA);
    assert.equal(agendamento.status, 'CANCELADO');
    assert.equal(agendamento.motivoCancelamento, 'Imprevisto');
  });

  it('paciente não cancela com menos de 120 minutos de antecedência, mas a clínica sim', () => {
    const emCimaDaHora = instante('2026-12-03T08:00:00-03:00');
    const doPaciente = novoAgendamento();
    assert.throws(() => doPaciente.cancelar({ motivo: null, porPaciente: true }, emCimaDaHora), /120 minutos/);
    assert.equal(doPaciente.status, 'PENDENTE');

    const daClinica = novoAgendamento();
    daClinica.cancelar({ motivo: 'Profissional ausente', porPaciente: false }, emCimaDaHora);
    assert.equal(daClinica.status, 'CANCELADO');
  });

  it('agendamento cancelado é estado final', () => {
    const agendamento = novoAgendamento();
    agendamento.cancelar({ motivo: null, porPaciente: false }, AGORA);
    assert.throws(() => agendamento.cancelar({ motivo: null, porPaciente: false }, AGORA), RegraDeNegocio);
    assert.throws(() => agendamento.confirmar(), RegraDeNegocio);
    assert.throws(() => agendamento.remarcar(periodo('2026-12-04T09:00:00-03:00', '2026-12-04T09:50:00-03:00'), { porPaciente: false }, AGORA), RegraDeNegocio);
  });

  it('remarcar troca o período, volta para PENDENTE e informa o início anterior no evento', () => {
    const agendamento = novoAgendamento();
    agendamento.confirmar();
    agendamento.extrairEventos();
    const novo = periodo('2026-12-04T10:00:00-03:00', '2026-12-04T10:50:00-03:00');
    agendamento.remarcar(novo, { porPaciente: true }, AGORA);
    assert.equal(agendamento.status, 'PENDENTE');
    assert.equal(agendamento.periodo.igualA(novo), true);
    assert.deepEqual(agendamento.extrairEventos(), [
      { tipo: 'agendamento.remarcado', extras: { inicioAnterior: CONSULTA.inicio.toISOString() } },
    ]);
  });

  it('não remarca para o mesmo horário nem para o passado', () => {
    const agendamento = novoAgendamento();
    assert.throws(() => agendamento.remarcar(CONSULTA, { porPaciente: false }, AGORA), /igual ao horário atual/);
    const passado = periodo('2026-11-30T09:00:00-03:00', '2026-11-30T09:50:00-03:00');
    assert.throws(() => agendamento.remarcar(passado, { porPaciente: false }, AGORA), /já passou/);
  });

  it('conclui apenas agendamento confirmado e depois do horário de início', () => {
    const agendamento = novoAgendamento();
    const depoisDaConsulta = instante('2026-12-03T10:00:00-03:00');
    assert.throws(() => agendamento.concluir(depoisDaConsulta), /confirmado/);
    agendamento.confirmar();
    assert.throws(() => agendamento.concluir(AGORA), /depois do horário de início/);
    agendamento.concluir(depoisDaConsulta);
    assert.equal(agendamento.status, 'CONCLUIDO');
  });
});

describe('Grade de atendimento', () => {
  // 2026-12-03 é uma quinta-feira (diaSemana 4).
  const faixas = [
    { diaSemana: 4, horaInicio: '14:00', horaFim: '15:40' },
    { diaSemana: 4, horaInicio: '08:00', horaFim: '10:00' },
    { diaSemana: 5, horaInicio: '08:00', horaFim: '12:00' },
  ];

  it('gera os períodos do dia em ordem, respeitando o fim de cada faixa', () => {
    const periodos = gerarPeriodosDoDia('2026-12-03', faixas, 50, FUSO);
    assert.deepEqual(
      periodos.map((p) => p.inicio.toISOString()),
      ['2026-12-03T11:00:00.000Z', '2026-12-03T11:50:00.000Z', '2026-12-03T17:00:00.000Z', '2026-12-03T17:50:00.000Z'],
    );
    assert.equal(periodos.every((p) => p.duracaoEmMinutos === 50), true);
  });

  it('dia sem faixa na grade não tem períodos', () => {
    assert.deepEqual(gerarPeriodosDoDia('2026-12-06', faixas, 50, FUSO), []);
  });

  it('converte instante em data no fuso da clínica', () => {
    // 01:30 UTC do dia 4 ainda é dia 3 em São Paulo (UTC-3).
    assert.equal(dataNoFuso(instante('2026-12-04T01:30:00Z'), FUSO), '2026-12-03');
    const dia = limitesDoDia('2026-12-03', FUSO);
    assert.equal(dia.inicio.toISOString(), '2026-12-03T03:00:00.000Z');
    assert.equal(dia.fim.toISOString(), '2026-12-04T03:00:00.000Z');
  });

  it('só aceita datas entre hoje e a janela de 90 dias', () => {
    assert.doesNotThrow(() => exigirDataNaJanela('2026-12-01', AGORA, FUSO));
    assert.doesNotThrow(() => exigirDataNaJanela('2027-03-01', AGORA, FUSO));
    assert.throws(() => exigirDataNaJanela('2026-11-30', AGORA, FUSO), /já passou/);
    assert.throws(() => exigirDataNaJanela('2027-03-02', AGORA, FUSO), /próximos 90 dias/);
  });
});
