import { z } from 'zod';
import { STATUS_AGENDAMENTO, type StatusAgendamento } from '../domain/status-agendamento';

const instante = z.iso.datetime({ offset: true, error: 'Use data e hora ISO 8601 com fuso, ex.: 2026-12-01T09:00:00-03:00.' });
const dataIso = z.iso.date('Use o formato AAAA-MM-DD.');

/** Entrada de POST /agendamentos. */
export const criarAgendamentoSchema = z.object({
  profissionalId: z.uuid('profissionalId deve ser um UUID.'),
  inicio: instante,
  observacao: z.string().trim().max(500, 'A observação pode ter no máximo 500 caracteres.').optional(),
  /** Usado apenas pela clínica (ADMIN) para agendar em nome de um paciente. */
  pacienteId: z.uuid('pacienteId deve ser um UUID.').optional(),
});

/** Entrada de PATCH /agendamentos/:id/remarcar. */
export const remarcarAgendamentoSchema = z.object({ inicio: instante });

/** Entrada de PATCH /agendamentos/:id/cancelar. */
export const cancelarAgendamentoSchema = z.object({
  motivo: z.string().trim().min(3, 'Descreva o motivo com pelo menos 3 caracteres.').max(300).optional(),
});

/** Filtros e paginação de GET /agendamentos. */
export const listarAgendamentosQuerySchema = z.object({
  status: z.enum(STATUS_AGENDAMENTO).optional(),
  profissionalId: z.uuid('profissionalId deve ser um UUID.').optional(),
  data: dataIso.optional(),
  pagina: z.coerce.number().int().min(1).default(1),
  limite: z.coerce.number().int().min(1).max(100).default(20),
});

/** Query de GET /profissionais/:id/disponibilidade. */
export const disponibilidadeQuerySchema = z.object({ data: dataIso });

export type CriarAgendamentoDto = z.infer<typeof criarAgendamentoSchema>;
export type RemarcarAgendamentoDto = z.infer<typeof remarcarAgendamentoSchema>;
export type CancelarAgendamentoDto = z.infer<typeof cancelarAgendamentoSchema>;
export type ListarAgendamentosQueryDto = z.infer<typeof listarAgendamentosQuerySchema>;

/** Saída pública de um agendamento. */
export interface AgendamentoResponseDto {
  id: string;
  profissional: { id: string; nome: string; especialidade: string };
  paciente: { id: string; nome: string };
  inicio: string;
  fim: string;
  status: StatusAgendamento;
  observacao: string | null;
  motivoCancelamento: string | null;
  criadoEm: string;
  atualizadoEm: string;
}

export interface PaginaDeAgendamentosDto {
  itens: AgendamentoResponseDto[];
  pagina: number;
  limite: number;
  total: number;
}

/** Saída de GET /profissionais/:id/disponibilidade. É também o formato guardado no cache. */
export interface DisponibilidadeResponseDto {
  profissionalId: string;
  data: string;
  fusoHorario: string;
  duracaoConsultaMin: number;
  horariosLivres: Array<{ inicio: string; fim: string }>;
}
