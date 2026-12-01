import { z } from 'zod';

const hora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use o formato HH:mm (24 horas).');

/** Uma faixa da grade semanal. diaSemana segue a ISO 8601: 1 = segunda, 7 = domingo. */
export const horarioSchema = z
  .object({
    diaSemana: z.number().int().min(1, 'diaSemana vai de 1 (segunda) a 7 (domingo).').max(7),
    horaInicio: hora,
    horaFim: hora,
  })
  .refine((faixa) => faixa.horaFim > faixa.horaInicio, {
    message: 'horaFim deve ser depois de horaInicio.',
    path: ['horaFim'],
  });

export type HorarioDto = z.infer<typeof horarioSchema>;

/** Duas faixas do mesmo dia não podem se sobrepor. */
function semSobreposicao(horarios: HorarioDto[]): boolean {
  const porDia = new Map<number, HorarioDto[]>();
  for (const faixa of horarios) {
    porDia.set(faixa.diaSemana, [...(porDia.get(faixa.diaSemana) ?? []), faixa]);
  }
  for (const faixas of porDia.values()) {
    const ordenadas = [...faixas].sort((a, b) => a.horaInicio.localeCompare(b.horaInicio));
    for (let i = 1; i < ordenadas.length; i += 1) {
      if (ordenadas[i].horaInicio < ordenadas[i - 1].horaFim) return false;
    }
  }
  return true;
}

export const horariosSchema = z
  .array(horarioSchema)
  .max(28, 'No máximo 28 faixas de atendimento.')
  .refine(semSobreposicao, { message: 'Há faixas de atendimento sobrepostas no mesmo dia.' });

const duracaoConsulta = z
  .number()
  .int()
  .min(10, 'A consulta dura no mínimo 10 minutos.')
  .max(240, 'A consulta dura no máximo 240 minutos.')
  .refine((minutos) => minutos % 5 === 0, { message: 'Use múltiplos de 5 minutos.' });

/** Entrada de POST /profissionais. */
export const criarProfissionalSchema = z.object({
  nome: z.string().trim().min(3, 'Informe o nome (mínimo de 3 caracteres).').max(120),
  especialidade: z.string().trim().min(2, 'Informe a especialidade.').max(60),
  registroProfissional: z.string().trim().min(3, 'Informe o registro profissional (CRM, CRP...).').max(30),
  duracaoConsultaMin: duracaoConsulta,
  horarios: horariosSchema.default([]),
});

/** Entrada de PATCH /profissionais/:id. Todos os campos são opcionais, mas ao menos um é exigido. */
export const atualizarProfissionalSchema = z
  .object({
    nome: z.string().trim().min(3).max(120).optional(),
    especialidade: z.string().trim().min(2).max(60).optional(),
    duracaoConsultaMin: duracaoConsulta.optional(),
    ativo: z.boolean().optional(),
  })
  .refine((campos) => Object.values(campos).some((valor) => valor !== undefined), {
    message: 'Informe ao menos um campo para atualizar.',
  });

/** Entrada de PUT /profissionais/:id/horarios: substitui a grade inteira. */
export const definirHorariosSchema = z.object({ horarios: horariosSchema });

/** Filtro de GET /profissionais. */
export const listarProfissionaisQuerySchema = z.object({
  especialidade: z.string().trim().min(1).max(60).optional(),
});

export type CriarProfissionalDto = z.infer<typeof criarProfissionalSchema>;
export type AtualizarProfissionalDto = z.infer<typeof atualizarProfissionalSchema>;

/** Saída pública de um profissional. É também o formato guardado no cache. */
export interface ProfissionalResponseDto {
  id: string;
  nome: string;
  especialidade: string;
  registroProfissional: string;
  duracaoConsultaMin: number;
  ativo: boolean;
  horarios: HorarioDto[];
}
