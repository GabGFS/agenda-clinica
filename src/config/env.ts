import { z } from 'zod';

/**
 * Configuração lida das variáveis de ambiente e validada na subida do processo.
 * Se algo obrigatório faltar, o processo falha na hora com a lista do que está errado
 * (fail fast), em vez de quebrar depois em tempo de execução.
 */
const booleano = z.enum(['true', 'false']).transform((valor) => valor === 'true');
const inteiroPositivo = z.coerce.number().int().positive();

const esquemaComum = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  LOG_PRETTY: booleano.default(false),
  REDIS_URL: z.string().min(1),
  /** Tempo máximo de espera por um comando Redis antes de tratá-lo como falha. */
  REDIS_COMMAND_TIMEOUT_MS: inteiroPositivo.default(500),
});

const esquemaApi = esquemaComum.extend({
  PORT: inteiroPositivo.default(3000),
  DATABASE_URL: z.string().min(1),
  DB_POOL_MAX: inteiroPositivo.default(10),
  DB_STATEMENT_TIMEOUT_MS: inteiroPositivo.default(5000),
  RUN_MIGRATIONS: booleano.default(true),
  SEED_DEMO: booleano.default(false),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET precisa ter pelo menos 32 caracteres'),
  JWT_EXPIRES_IN_S: inteiroPositivo.default(7200),
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(14).default(10),
  ADMIN_EMAIL: z.email().optional(),
  ADMIN_PASSWORD: z.string().min(8).optional(),
  /** Fuso em que a grade de atendimento da clínica é definida. */
  CLINIC_TIMEZONE: z.string().default('America/Sao_Paulo'),
  /** TTL do cache de profissionais (dado que muda pouco). */
  CACHE_TTL_PROFISSIONAIS_S: inteiroPositivo.default(300),
  /** TTL do cache de disponibilidade (dado que muda a cada agendamento). */
  CACHE_TTL_DISPONIBILIDADE_S: inteiroPositivo.default(60),
});

const esquemaWorker = esquemaComum.extend({
  WORKER_PORT: inteiroPositivo.default(3001),
  NOTIFICACAO_TENTATIVAS: inteiroPositivo.default(3),
});

export type ConfigApi = z.infer<typeof esquemaApi>;
export type ConfigWorker = z.infer<typeof esquemaWorker>;

type Ambiente = Record<string, string | undefined>;

function validar<T>(esquema: z.ZodType<T>, ambiente: Ambiente): T {
  // Variável definida como string vazia (comum no docker compose) conta como ausente.
  const semVazios = Object.fromEntries(Object.entries(ambiente).filter(([, valor]) => valor !== ''));
  const resultado = esquema.safeParse(semVazios);
  if (!resultado.success) {
    const problemas = resultado.error.issues
      .map((problema) => `  ${problema.path.join('.') || '(raiz)'}: ${problema.message}`)
      .join('\n');
    throw new Error(`Configuração de ambiente inválida:\n${problemas}`);
  }
  return resultado.data;
}

export const carregarConfigApi = (ambiente: Ambiente = process.env): ConfigApi => validar(esquemaApi, ambiente);

export const carregarConfigWorker = (ambiente: Ambiente = process.env): ConfigWorker =>
  validar(esquemaWorker, ambiente);
