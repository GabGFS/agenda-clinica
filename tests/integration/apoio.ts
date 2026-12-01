import type { Express } from 'express';
import type { Pool } from 'pg';
import request from 'supertest';
import { criarAplicacao } from '../../src/app';
import { carregarConfigApi, type ConfigApi } from '../../src/config/env';
import { RedisCacheStore } from '../../src/shared/cache/cache-store';
import { CacheService } from '../../src/shared/cache/cache.service';
import { criarClienteRedis, type ClienteRedis } from '../../src/shared/cache/redis';
import { aplicarMigracoes } from '../../src/shared/database/migracoes';
import { criarPool } from '../../src/shared/database/pool';
import type { EventoDeDominio } from '../../src/shared/events/evento';
import { RedisAssinanteDeEventos } from '../../src/shared/events/redis-assinante';
import { RedisPublicadorDeEventos } from '../../src/shared/events/redis-publicador';
import { Metricas } from '../../src/shared/metrics/metricas';
import { CircuitBreaker } from '../../src/shared/resilience/circuit-breaker';
import { loggerSilencioso } from '../apoio/fakes';

/**
 * Testes de integração: API completa contra PostgreSQL e Redis reais.
 * Local: `docker compose up -d postgres redis` com as portas publicadas, ou serviços nativos.
 * CI: service containers do GitHub Actions (ver .github/workflows/ci-cd.yml).
 */
export const DATABASE_URL = process.env.DATABASE_URL ?? 'postgres://agenda:agenda_dev@127.0.0.1:5432/agenda_teste';
export const REDIS_URL = process.env.REDIS_URL ?? 'redis://127.0.0.1:6379/15';

/** Terça-feira, 2026-12-01, meio-dia em São Paulo. O relógio fixo deixa os testes independentes da data real. */
export const AGORA = new Date('2026-12-01T12:00:00-03:00');

export const ADMIN = { email: 'admin@teste.local', senha: 'Admin@Teste123' };

export interface AmbienteDeTeste {
  app: Express;
  config: ConfigApi;
  pool: Pool;
  redis: ClienteRedis;
  metricas: Metricas;
  /** Eventos recebidos por um assinante real conectado ao mesmo Redis. */
  eventosRecebidos: EventoDeDominio[];
  encerrar: () => Promise<void>;
}

export function configDeTeste(redisUrl = REDIS_URL): ConfigApi {
  return carregarConfigApi({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_URL,
    REDIS_URL: redisUrl,
    JWT_SECRET: 'segredo-somente-para-testes-de-integracao-0123456789',
    BCRYPT_ROUNDS: '4',
    REDIS_COMMAND_TIMEOUT_MS: '300',
  });
}

export async function subirAmbiente(): Promise<AmbienteDeTeste> {
  const config = configDeTeste();
  // Os testes apagam o schema inteiro: só rodam em banco cujo nome termina com "_teste".
  if (!new URL(config.DATABASE_URL).pathname.endsWith('_teste')) {
    throw new Error('DATABASE_URL dos testes de integração precisa apontar para um banco terminado em "_teste".');
  }
  const pool = criarPool(
    { connectionString: config.DATABASE_URL, max: 5, statementTimeoutMs: 5_000, nomeAplicacao: 'agenda-clinica-testes' },
    loggerSilencioso,
  );

  // Banco limpo a cada execução: derruba tudo e reaplica as migrações do repositório.
  await pool.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
  await aplicarMigracoes(pool, loggerSilencioso);

  const redis = criarClienteRedis({ url: config.REDIS_URL, nome: 'teste', filaOffline: false }, loggerSilencioso);
  await redis.connect();
  await redis.flushDb();

  const metricas = new Metricas('teste');
  const disjuntor = new CircuitBreaker({ nome: 'redis-cache', limiteDeFalhas: 5, tempoAbertoMs: 10_000 });
  const cache = new CacheService(new RedisCacheStore(redis), disjuntor, loggerSilencioso, metricas, {
    timeoutMs: config.REDIS_COMMAND_TIMEOUT_MS,
  });
  const publicador = new RedisPublicadorDeEventos(redis, loggerSilencioso, metricas, { origem: 'api', timeoutMs: 300 });

  // Assinante real, em conexão própria, como o worker faz.
  const redisAssinante = criarClienteRedis({ url: config.REDIS_URL, nome: 'teste-assinante', filaOffline: true }, loggerSilencioso);
  await redisAssinante.connect();
  const eventosRecebidos: EventoDeDominio[] = [];
  await new RedisAssinanteDeEventos(redisAssinante, loggerSilencioso, metricas).assinar(
    'agenda.eventos.agendamento.*',
    async (evento) => void eventosRecebidos.push(evento),
  );

  const { app, identidade } = criarAplicacao({
    config,
    versao: 'teste',
    logger: loggerSilencioso,
    metricas,
    pool,
    cache,
    publicador,
    redisRespondendo: async () => redis.isReady && (await redis.ping()) === 'PONG',
    relogio: () => AGORA,
  });
  await identidade.service.garantirAdministrador(ADMIN.email, ADMIN.senha);

  return {
    app,
    config,
    pool,
    redis,
    metricas,
    eventosRecebidos,
    encerrar: async () => {
      await redisAssinante.close();
      await redis.close();
      await pool.end();
    },
  };
}

export async function entrar(app: Express, credenciais: { email: string; senha: string }): Promise<string> {
  const resposta = await request(app).post('/api/v1/auth/login').send(credenciais).expect(200);
  return resposta.body.token as string;
}

export async function registrarPaciente(app: Express, nome: string, email: string): Promise<{ id: string; token: string }> {
  const senha = 'SenhaPaciente@1';
  const cadastro = await request(app).post('/api/v1/auth/registrar').send({ nome, email, senha }).expect(201);
  return { id: cadastro.body.id as string, token: await entrar(app, { email, senha }) };
}

/** Espera até `condicao` ser verdadeira ou o prazo acabar (a entrega de eventos é assíncrona). */
export async function aguardar(condicao: () => boolean, prazoMs = 2_000): Promise<void> {
  const limite = Date.now() + prazoMs;
  while (!condicao()) {
    if (Date.now() > limite) throw new Error('Condição não atendida dentro do prazo.');
    await new Promise((resolver) => setTimeout(resolver, 10));
  }
}
