import { z } from 'zod';

/** Entrada do cadastro de paciente (POST /auth/registrar). */
export const registrarSchema = z.object({
  nome: z.string().trim().min(3, 'Informe o nome completo (mínimo de 3 caracteres).').max(120),
  email: z
    .email('E-mail inválido.')
    .max(254)
    .transform((valor) => valor.toLowerCase()),
  senha: z
    .string()
    .min(8, 'A senha precisa ter pelo menos 8 caracteres.')
    .max(72, 'A senha pode ter no máximo 72 caracteres.'),
  telefone: z
    .string()
    .trim()
    .regex(/^\+?\d{10,13}$/, 'Telefone deve ter de 10 a 13 dígitos, somente números.')
    .optional(),
});

export type RegistrarDto = z.infer<typeof registrarSchema>;
