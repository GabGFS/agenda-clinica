import type { StatusAgendamento } from './domain/status-agendamento';

/**
 * Linguagem publicada do contexto de Agendamento: os eventos que outros contextos podem
 * assinar. Mudança incompatível neste contrato exige nova `versao` no envelope do evento.
 */
export const TIPOS_EVENTO_AGENDAMENTO = [
  'agendamento.criado',
  'agendamento.confirmado',
  'agendamento.cancelado',
  'agendamento.remarcado',
  'agendamento.concluido',
] as const;

export type TipoEventoAgendamento = (typeof TIPOS_EVENTO_AGENDAMENTO)[number];

/** Padrão usado com PSUBSCRIBE para receber todos os eventos de agendamento. */
export const PADRAO_EVENTOS_AGENDAMENTO = 'agenda.eventos.agendamento.*';

/** Campo `dados` do envelope para qualquer evento de agendamento. */
export interface DadosEventoAgendamento {
  agendamentoId: string;
  status: StatusAgendamento;
  inicio: string;
  fim: string;
  profissional: { id: string; nome: string };
  paciente: { id: string; nome: string; email: string };
  motivoCancelamento: string | null;
  /** Presente apenas em `agendamento.remarcado`. */
  inicioAnterior?: string;
}
