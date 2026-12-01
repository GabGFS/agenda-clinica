import { z } from 'zod';

/** Parâmetro de rota `:id` em formato UUID. */
export const idParamSchema = z.object({
  id: z.uuid('Identificador inválido: esperado um UUID.'),
});
