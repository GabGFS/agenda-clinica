import { Router } from 'express';
import { comTimeout } from '../../shared/resilience/timeout';

export interface VerificacoesDeSaude {
  versao: string;
  postgres: () => Promise<boolean>;
  redis: () => Promise<boolean>;
}

const LIMITE_DA_VERIFICACAO_MS = 1_500;

async function verificar(checagem: () => Promise<boolean>, nome: string): Promise<boolean> {
  try {
    return await comTimeout(checagem(), LIMITE_DA_VERIFICACAO_MS, `verificação de ${nome}`);
  } catch {
    return false;
  }
}

/**
 * Health checks.
 *
 * GET /health        liveness: o processo está de pé. Não toca dependências.
 * GET /health/ready  readiness: pode receber tráfego? Exige o PostgreSQL. O Redis fora
 *                    deixa o serviço "degradado", mas pronto: a API segue sem cache.
 */
export function rotasDeSaude(verificacoes: VerificacoesDeSaude): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    res.status(200).json({ status: 'ok', versao: verificacoes.versao, uptimeSegundos: Math.round(process.uptime()) });
  });

  router.get('/ready', async (_req, res) => {
    const [postgres, redis] = await Promise.all([
      verificar(verificacoes.postgres, 'postgres'),
      verificar(verificacoes.redis, 'redis'),
    ]);
    const status = !postgres ? 'indisponivel' : redis ? 'ok' : 'degradado';
    res.status(postgres ? 200 : 503).json({
      status,
      versao: verificacoes.versao,
      dependencias: { postgres: postgres ? 'ok' : 'indisponivel', redis: redis ? 'ok' : 'indisponivel' },
    });
  });

  return router;
}
