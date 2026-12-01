import { Pool } from 'pg';
import type { Logger } from '../logger/logger';
import { comRetry } from '../resilience/retry';

export interface OpcoesPool {
  connectionString: string;
  max: number;
  statementTimeoutMs: number;
  nomeAplicacao: string;
}

/**
 * Pool de conexões com o PostgreSQL com os limites de tempo que evitam requisição presa:
 * conexão (3 s), consulta no servidor (`statement_timeout`) e espera no cliente (`query_timeout`).
 */
export function criarPool(opcoes: OpcoesPool, logger: Logger): Pool {
  const pool = new Pool({
    connectionString: opcoes.connectionString,
    max: opcoes.max,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 3_000,
    statement_timeout: opcoes.statementTimeoutMs,
    query_timeout: opcoes.statementTimeoutMs + 1_000,
    application_name: opcoes.nomeAplicacao,
  });
  pool.on('error', (erro) => logger.error({ err: erro }, 'erro em conexão ociosa do pool do PostgreSQL'));
  return pool;
}

/** Espera o banco aceitar conexões, com novas tentativas e backoff exponencial. */
export async function aguardarBanco(pool: Pool, logger: Logger, tentativas = 8): Promise<void> {
  await comRetry(() => pool.query('SELECT 1'), {
    tentativas,
    atrasoBaseMs: 500,
    atrasoMaximoMs: 8_000,
    aoFalhar: (erro, tentativa, atrasoMs) =>
      logger.warn(
        { tentativa, proximaTentativaEmMs: atrasoMs, motivo: erro instanceof Error ? erro.message : String(erro) },
        'PostgreSQL indisponível, nova tentativa agendada',
      ),
  });
}

export async function bancoRespondendo(pool: Pool): Promise<boolean> {
  try {
    await pool.query('SELECT 1');
    return true;
  } catch {
    return false;
  }
}
