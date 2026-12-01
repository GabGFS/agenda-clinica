import { DateTime } from 'luxon';
import { RegraDeNegocio } from '../../../shared/errors/app-error';
import { Periodo } from './periodo';
import { JANELA_DE_AGENDAMENTO_DIAS } from './politicas';

/** Faixa da grade semanal do profissional (dado que vem do contexto de Cadastro). */
export interface FaixaDeAtendimento {
  /** ISO 8601: 1 = segunda, 7 = domingo. */
  diaSemana: number;
  /** HH:mm no fuso da clínica. */
  horaInicio: string;
  horaFim: string;
}

/**
 * Serviço de domínio (função pura): gera os períodos de consulta de um dia a partir da grade
 * semanal. Uma faixa das 08:00 às 10:00 com consultas de 50 minutos produz 08:00 e 08:50;
 * o horário das 09:40 não entra porque terminaria depois do fim da faixa.
 */
export function gerarPeriodosDoDia(
  data: string,
  faixas: FaixaDeAtendimento[],
  duracaoConsultaMin: number,
  fuso: string,
): Periodo[] {
  const dia = DateTime.fromISO(data, { zone: fuso });
  if (!dia.isValid) throw new RegraDeNegocio('Data inválida.');

  const periodos: Periodo[] = [];
  const faixasDoDia = faixas
    .filter((faixa) => faixa.diaSemana === dia.weekday)
    .sort((a, b) => a.horaInicio.localeCompare(b.horaInicio));

  for (const faixa of faixasDoDia) {
    const fimDaFaixa = DateTime.fromISO(`${data}T${faixa.horaFim}`, { zone: fuso });
    let inicio = DateTime.fromISO(`${data}T${faixa.horaInicio}`, { zone: fuso });
    while (inicio.plus({ minutes: duracaoConsultaMin }) <= fimDaFaixa) {
      const fim = inicio.plus({ minutes: duracaoConsultaMin });
      periodos.push(Periodo.criar(inicio.toJSDate(), fim.toJSDate()));
      inicio = fim;
    }
  }
  return periodos;
}

/** Data (AAAA-MM-DD) de um instante no fuso da clínica. */
export function dataNoFuso(instante: Date, fuso: string): string {
  return DateTime.fromJSDate(instante, { zone: fuso }).toFormat('yyyy-MM-dd');
}

/** Primeiro instante do dia e primeiro instante do dia seguinte, no fuso da clínica. */
export function limitesDoDia(data: string, fuso: string): { inicio: Date; fim: Date } {
  const inicio = DateTime.fromISO(data, { zone: fuso }).startOf('day');
  return { inicio: inicio.toJSDate(), fim: inicio.plus({ days: 1 }).toJSDate() };
}

/** A agenda só aceita datas entre hoje e hoje + JANELA_DE_AGENDAMENTO_DIAS. */
export function exigirDataNaJanela(data: string, agora: Date, fuso: string): void {
  const dia = DateTime.fromISO(data, { zone: fuso }).startOf('day');
  const hoje = DateTime.fromJSDate(agora, { zone: fuso }).startOf('day');
  if (!dia.isValid) throw new RegraDeNegocio('Data inválida.');
  if (dia < hoje) throw new RegraDeNegocio('A data informada já passou.');
  if (dia > hoje.plus({ days: JANELA_DE_AGENDAMENTO_DIAS })) {
    throw new RegraDeNegocio(`A agenda só está aberta para os próximos ${JANELA_DE_AGENDAMENTO_DIAS} dias.`);
  }
}
