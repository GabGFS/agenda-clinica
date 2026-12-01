import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Pool } from 'pg';
import type { Logger } from '../logger/logger';

/** Chave do advisory lock: impede duas instâncias de migrarem ao mesmo tempo. */
const TRAVA_MIGRACAO = 727_001;

/**
 * Aplica, em ordem alfabética, os arquivos .sql de `diretorio` que ainda não foram aplicados.
 * Cada arquivo roda em uma transação e é registrado em `schema_migrations`.
 */
export async function aplicarMigracoes(
  pool: Pool,
  logger: Logger,
  diretorio = path.resolve(process.cwd(), 'migrations'),
): Promise<string[]> {
  const cliente = await pool.connect();
  const aplicadasAgora: string[] = [];
  try {
    await cliente.query('SELECT pg_advisory_lock($1)', [TRAVA_MIGRACAO]);
    await cliente.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        nome        text        PRIMARY KEY,
        aplicada_em timestamptz NOT NULL DEFAULT now()
      )`);

    const { rows } = await cliente.query<{ nome: string }>('SELECT nome FROM schema_migrations');
    const jaAplicadas = new Set(rows.map((linha) => linha.nome));
    const arquivos = (await readdir(diretorio)).filter((nome) => nome.endsWith('.sql')).sort();

    for (const arquivo of arquivos) {
      if (jaAplicadas.has(arquivo)) continue;
      const sql = await readFile(path.join(diretorio, arquivo), 'utf8');
      try {
        await cliente.query('BEGIN');
        await cliente.query(sql);
        await cliente.query('INSERT INTO schema_migrations (nome) VALUES ($1)', [arquivo]);
        await cliente.query('COMMIT');
      } catch (erro) {
        await cliente.query('ROLLBACK');
        throw erro;
      }
      aplicadasAgora.push(arquivo);
      logger.info({ migracao: arquivo }, 'migração aplicada');
    }
    return aplicadasAgora;
  } finally {
    await cliente.query('SELECT pg_advisory_unlock($1)', [TRAVA_MIGRACAO]).catch(() => undefined);
    cliente.release();
  }
}
