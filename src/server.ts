import type { Server } from 'node:http';
import { criarAplicacao } from './app';
import { carregarDadosDeDemonstracao } from './carga-demo';
import { carregarConfigApi } from './config/env';
import { RedisCacheStore } from './shared/cache/cache-store';
import { CacheService } from './shared/cache/cache.service';
import { criarClienteRedis } from './shared/cache/redis';
import { aplicarMigracoes } from './shared/database/migracoes';
import { aguardarBanco, criarPool } from './shared/database/pool';
import { RedisPublicadorDeEventos } from './shared/events/redis-publicador';
import { criarLogger } from './shared/logger/logger';
import { Metricas } from './shared/metrics/metricas';
import { CircuitBreaker, type EstadoCircuito } from './shared/resilience/circuit-breaker';
import { lerVersao } from './versao';

const VALOR_DO_ESTADO: Record<EstadoCircuito, number> = { FECHADO: 0, MEIO_ABERTO: 1, ABERTO: 2 };
const PRAZO_DE_ENCERRAMENTO_MS = 10_000;

async function iniciar(): Promise<void> {
  const config = carregarConfigApi();
  const versao = lerVersao();
  const logger = criarLogger({ servico: 'api', nivel: config.LOG_LEVEL, pretty: config.LOG_PRETTY });
  const metricas = new Metricas('api');

  // PostgreSQL é dependência obrigatória: a API só sobe depois que ele responde.
  const pool = criarPool(
    {
      connectionString: config.DATABASE_URL,
      max: config.DB_POOL_MAX,
      statementTimeoutMs: config.DB_STATEMENT_TIMEOUT_MS,
      nomeAplicacao: 'agenda-clinica-api',
    },
    logger,
  );
  await aguardarBanco(pool, logger);
  if (config.RUN_MIGRATIONS) await aplicarMigracoes(pool, logger);

  // Redis é dependência opcional: a conexão acontece em segundo plano e a API sobe mesmo sem ele.
  const redis = criarClienteRedis({ url: config.REDIS_URL, nome: 'api', filaOffline: false }, logger);
  redis.connect().catch((erro: Error) => logger.warn({ motivo: erro.message }, 'Redis indisponível na subida'));

  const disjuntorRedis = new CircuitBreaker({
    nome: 'redis-cache',
    limiteDeFalhas: 5,
    tempoAbertoMs: 10_000,
    aoMudarEstado: (de, para) => {
      metricas.estadoCircuito.set({ nome: 'redis-cache' }, VALOR_DO_ESTADO[para]);
      logger.warn({ circuito: 'redis-cache', de, para }, 'circuit breaker mudou de estado');
    },
  });
  metricas.estadoCircuito.set({ nome: 'redis-cache' }, VALOR_DO_ESTADO.FECHADO);

  const cache = new CacheService(new RedisCacheStore(redis), disjuntorRedis, logger.child({ modulo: 'cache' }), metricas, {
    timeoutMs: config.REDIS_COMMAND_TIMEOUT_MS,
  });
  const publicador = new RedisPublicadorDeEventos(redis, logger.child({ modulo: 'eventos' }), metricas, {
    origem: 'api',
    timeoutMs: config.REDIS_COMMAND_TIMEOUT_MS,
  });

  const { app, identidade, profissionais } = criarAplicacao({
    config,
    versao,
    logger,
    metricas,
    pool,
    cache,
    publicador,
    redisRespondendo: async () => redis.isReady && (await redis.ping()) === 'PONG',
  });

  if (config.ADMIN_EMAIL && config.ADMIN_PASSWORD) {
    await identidade.service.garantirAdministrador(config.ADMIN_EMAIL, config.ADMIN_PASSWORD);
  }
  if (config.SEED_DEMO) await carregarDadosDeDemonstracao(profissionais.service);

  const servidor: Server = app.listen(config.PORT, () => {
    logger.info({ porta: config.PORT, versao, ambiente: config.NODE_ENV }, 'API no ar');
  });
  // Limites de tempo do servidor HTTP. keepAlive maior que o do Nginx evita conexão fechada no meio do reuso.
  servidor.requestTimeout = 30_000;
  servidor.headersTimeout = 15_000;
  servidor.keepAliveTimeout = 65_000;

  // Encerramento gracioso: para de aceitar conexões, termina o que está em andamento e fecha as dependências.
  let encerrando = false;
  const encerrar = (sinal: string): void => {
    if (encerrando) return;
    encerrando = true;
    logger.info({ sinal }, 'encerrando a API');
    const prazo = setTimeout(() => {
      logger.error('prazo de encerramento esgotado, saindo à força');
      process.exit(1);
    }, PRAZO_DE_ENCERRAMENTO_MS);
    prazo.unref();
    servidor.close(() => {
      Promise.allSettled([pool.end(), redis.isOpen ? redis.close() : Promise.resolve()])
        .then(() => {
          logger.info('API encerrada');
          process.exit(0);
        })
        .catch(() => process.exit(1));
    });
  };
  process.on('SIGTERM', () => encerrar('SIGTERM'));
  process.on('SIGINT', () => encerrar('SIGINT'));
}

iniciar().catch((erro: unknown) => {
  // Falha antes de o logger existir (ex.: configuração inválida): escreve direto no stderr.
  process.stderr.write(`Falha ao iniciar a API: ${erro instanceof Error ? erro.stack ?? erro.message : String(erro)}\n`);
  process.exit(1);
});
