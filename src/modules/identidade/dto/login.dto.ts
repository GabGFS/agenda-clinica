import { z } from 'zod';

/** Entrada do login (POST /auth/login). */
export const loginSchema = z.object({
  email: z.email('E-mail inválido.').transform((valor) => valor.toLowerCase()),
  senha: z.string().min(1, 'Informe a senha.').max(72),
});

export type LoginDto = z.infer<typeof loginSchema>;
