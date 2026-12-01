import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import express, { type Express } from 'express';
import helmet from 'helmet';
import type { Pool } from 'pg';
import pinoHttp from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import { parse as interpretarYaml } from 'yaml';
import { z } from 'zod';
import type { ConfigApi } from './config/env';
import { criarModuloAgendamentos } from './modules/agendamentos/agendamentos.module';
import { criarModuloIdentidade, type ModuloIdentidade } from './modules/identidade/identidade.module';
import { criarModuloProfissionais, type ModuloProfissionais } from './modules/profissionais/profissionais.module';
import { rotasDeSaude } from './modules/saude/saude.routes';
import type { CacheService } from './shared/cache/cache.service';
import { bancoRespondendo } from './shared/database/pool';
import type { PublicadorDeEventos } from './shared/events/evento';
import { executarComContexto } from './shared/http/contexto-requisicao';
import { rotaNaoEncontrada, tratadorDeErros } from './shared/http/tratador-de-erros';
import type { Logger } from './shared/logger/logger';
import type { Metricas } from './shared/metrics/metricas';
import { autenticar, exigirPapel } from './shared/security/autenticacao.middleware';
import { ServicoDeToken } from './shared/security/token';

// Mensagens de validação em português.
z.config(z.locales.pt());

export interface DependenciasDaAplicacao {
  config: ConfigApi;
  versao: string;
  logger: Logger;
  metricas: Metricas;
  pool: Pool;
  cache: CacheService;
  publicador: PublicadorDeEventos;
  redisRespondendo: () => Promise<boolean>;
  relogio?: () => Date;
}

export interface Aplicacao {
  app: Express;
  identidade: ModuloIdentidade;
  profissionais: ModuloProfissionais;
}

const PREFIXO_API = '/api/v1';
const ID_ACEITAVEL = /^[\w-]{8,64}$/;

/** Dentro de um router o Express encurta `req.url`; o log de acesso usa sempre a URL completa. */
const urlOriginal = (req: { url?: string }): string => (req as { originalUrl?: string }).originalUrl ?? req.url ?? '';

/**
 * Raiz de composição: é aqui, e só aqui, que os módulos são instanciados e ligados entre si.
 * Cada módulo recebe suas dependências prontas e expõe um router e um service.
 */
export function criarAplicacao(deps: DependenciasDaAplicacao): Aplicacao {
  const { config, logger, metricas } = deps;
  const relogio = deps.relogio ?? (() => new Date());
  const app = express();

  // Atrás do Nginx: confia em um salto de proxy para ler o IP real do cliente.
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // 1. Log de requisição. O id vem do Nginx (X-Request-Id) ou é gerado aqui, e volta na resposta.
  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        const recebido = req.headers['x-request-id'];
        const id = typeof recebido === 'string' && ID_ACEITAVEL.test(recebido) ? recebido : randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
      customLogLevel: (_req, res, erro) => {
        if (erro || res.statusCode >= 500) return 'error';
        return res.statusCode >= 400 ? 'warn' : 'info';
      },
      customSuccessMessage: (req, res) => `${req.method} ${urlOriginal(req)} ${res.statusCode}`,
      customErrorMessage: (req, res) => `${req.method} ${urlOriginal(req)} ${res.statusCode}`,
      customAttributeKeys: { reqId: 'requestId', responseTime: 'duracaoMs' },
      serializers: {
        req: (req: { method: string; url: string }) => ({ metodo: req.method, url: req.url }),
        res: (res: { statusCode: number }) => ({ status: res.statusCode }),
      },
      // Health e métricas são chamados a cada poucos segundos: ficam fora do log de acesso.
      autoLogging: { ignore: (req) => req.url === '/metrics' || (req.url ?? '').startsWith('/health') },
    }),
  );
  // 2. Contexto assíncrono: todo log emitido durante a requisição sai com o mesmo requestId.
  app.use((req, _res, next) => executarComContexto({ requestId: String(req.id) }, next));
  app.use(metricas.middlewareHttp());

  // Documentação interativa (Swagger UI) a partir do arquivo OpenAPI versionado no repositório.
  const caminhoOpenApi = path.resolve(process.cwd(), 'docs/api/openapi.yaml');
  const documentoOpenApi = interpretarYaml(readFileSync(caminhoOpenApi, 'utf8')) as Record<string, unknown>;
  app.get('/api/docs/openapi.yaml', (_req, res) => res.type('text/yaml').sendFile(caminhoOpenApi));
  // O Swagger UI usa script inline, então a CSP padrão do helmet fica desligada só nesta rota.
  app.use('/api/docs', helmet({ contentSecurityPolicy: false }), swaggerUi.serve, swaggerUi.setup(documentoOpenApi));

  app.use(helmet());
  app.use(express.json({ limit: '100kb' }));

  const tokens = new ServicoDeToken({ segredo: config.JWT_SECRET, expiraEmSegundos: config.JWT_EXPIRES_IN_S });
  const exigirLogin = autenticar(tokens);
  const somenteAdmin = exigirPapel('ADMIN');

  const identidade = criarModuloIdentidade({
    pool: deps.pool,
    tokens,
    autenticar: exigirLogin,
    opcoes: { bcryptRounds: config.BCRYPT_ROUNDS, tokenExpiraEmSegundos: config.JWT_EXPIRES_IN_S },
    logger,
  });

  const profissionais = criarModuloProfissionais({
    pool: deps.pool,
    cache: deps.cache,
    cacheTtlSegundos: config.CACHE_TTL_PROFISSIONAIS_S,
    autenticar: exigirLogin,
    somenteAdmin,
    logger,
  });

  const agendamentos = criarModuloAgendamentos({
    pool: deps.pool,
    cache: deps.cache,
    publicador: deps.publicador,
    // Adaptadores das portas do Agendamento para os módulos de Cadastro e de Identidade.
    profissionais: { buscarAgenda: (id) => profissionais.service.buscarSemCache(id) },
    pacientes: {
      ehPaciente: async (id) => (await identidade.usuarios.buscarPorId(id))?.papel === 'PACIENTE',
    },
    cacheTtlDisponibilidadeSegundos: config.CACHE_TTL_DISPONIBILIDADE_S,
    fuso: config.CLINIC_TIMEZONE,
    relogio,
    autenticar: exigirLogin,
    somenteAdmin,
    logger,
  });

  const saude = rotasDeSaude({
    versao: deps.versao,
    postgres: () => bancoRespondendo(deps.pool),
    redis: deps.redisRespondendo,
  });

  // /health e /metrics ficam na raiz e não passam pelo Nginx: são para o orquestrador e o Prometheus.
  app.use('/health', saude);
  app.get('/metrics', async (_req, res) => {
    res.type(metricas.registro.contentType).send(await metricas.registro.metrics());
  });

  app.use(`${PREFIXO_API}/health`, saude);
  app.use(`${PREFIXO_API}/auth`, identidade.router);
  app.use(`${PREFIXO_API}/profissionais`, profissionais.router);
  app.use(`${PREFIXO_API}/profissionais`, agendamentos.routerDisponibilidade);
  app.use(`${PREFIXO_API}/agendamentos`, agendamentos.router);

  app.use(rotaNaoEncontrada);
  app.use(tratadorDeErros);

  return { app, identidade, profissionais };
}
