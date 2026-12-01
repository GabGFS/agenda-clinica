/**
 * Value Object: status do agendamento.
 *
 * Transições permitidas:
 *   PENDENTE   -> CONFIRMADO  (confirmar)
 *   CONFIRMADO -> CONCLUIDO   (concluir)
 *   PENDENTE ou CONFIRMADO -> CANCELADO (cancelar)
 *   PENDENTE ou CONFIRMADO -> PENDENTE  (remarcar: o novo horário precisa de nova confirmação)
 *
 * CANCELADO e CONCLUIDO são estados finais.
 */
export const STATUS_AGENDAMENTO = ['PENDENTE', 'CONFIRMADO', 'CANCELADO', 'CONCLUIDO'] as const;

export type StatusAgendamento = (typeof STATUS_AGENDAMENTO)[number];

/** Status em que o agendamento ocupa o horário do profissional. */
export const STATUS_ATIVOS: readonly StatusAgendamento[] = ['PENDENTE', 'CONFIRMADO'];

export const estaAtivo = (status: StatusAgendamento): boolean => STATUS_ATIVOS.includes(status);
