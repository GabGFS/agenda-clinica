import { createServer } from 'node:http';
import { z } from 'zod';
import { carregarConfigWorker } from './config/env';
import { PADRAO_EVENTOS_AGENDAMENTO } from './modules/agendamentos/eventos';
import { NotificadorSimulado } from './modules/notificacoes/notificador';
import { NotificacoesService } from './modules/notificacoes/notificacoes.service';
import { criarClienteRedis } from './shared/cache/redis';
import { RedisAssinanteDeEventos } from './shared/events/redis-assinante';
import { criarLogger } from './shared/logger/logger';
import { Metricas } from './shared/metrics/metricas';
import { lerVersao } from './versao';

z.config(z.locales.pt());

/**
 * Worker de notificações: processo separado da API que assina os eventos de agendamento no
 * Redis Pub/Sub. Não acessa o banco: tudo o que precisa vem no próprio evento.
 */
async function iniciar(): Promise<void> {
  const config = carregarConfigWorker();
  const versao = lerVersao();
  const logger = criarLogger({ servico: 'worker', nivel: config.LOG_LEVEL, pretty: config.LOG_PRETTY });
  const metricas = new Metricas('worker');

  // Conexão dedicada em modo subscriber. Com a fila offline ligada, o cliente espera o Redis
  // voltar e refaz as assinaturas sozinho depois de uma queda.
  const redis = criarClienteRedis({ url: config.REDIS_URL, nome: 'worker-assinante', filaOffline: true }, logger);
  await redis.connect();

  const notificacoes = new NotificacoesService(
    new NotificadorSimulado(logger.child({ modulo: 'notificacoes' })),
    logger.child({ modulo: 'notificacoes' }),
    { tentativas: config.NOTIFICACAO_TENTATIVAS, atrasoBaseMs: 200, fuso: process.env.CLINIC_TIMEZONE ?? 'America/Sao_Paulo' },
  );
  const assinante = new RedisAssinanteDeEventos(redis, logger.child({ modulo: 'eventos' }), metricas);
  await assinante.assinar(PADRAO_EVENTOS_AGENDAMENTO, notificacoes.tratarEvento);

  // Servidor HTTP mínimo, só para health check e métricas.
  const servidor = createServer((req, res) => {
    if (req.url === '/health') {
      const pronto = redis.isReady;
      res.writeHead(pronto ? 200 : 503, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: pronto ? 'ok' : 'indisponivel', versao, redis: pronto ? 'ok' : 'indisponivel' }));
      return;
    }
    if (req.url === '/metrics') {
      metricas.registro
        .metrics()
        .then((texto) => {
          res.writeHead(200, { 'Content-Type': metricas.registro.contentType });
          res.end(texto);
        })
        .catch(() => {
          res.writeHead(500);
          res.end();
        });
      return;
    }
    res.writeHead(404);
    res.end();
  });
  servidor.listen(config.WORKER_PORT, () => {
    logger.info({ porta: config.WORKER_PORT, versao, padrao: PADRAO_EVENTOS_AGENDAMENTO }, 'worker no ar');
  });

  let encerrando = false;
  const encerrar = (sinal: string): void => {
    if (encerrando) return;
    encerrando = true;
    logger.info({ sinal }, 'encerrando o worker');
    servidor.close();
    Promise.resolve(redis.isOpen ? redis.close() : undefined)
      .catch(() => undefined)
      .finally(() => {
        logger.info('worker encerrado');
        process.exit(0);
      });
  };
  process.on('SIGTERM', () => encerrar('SIGTERM'));
  process.on('SIGINT', () => encerrar('SIGINT'));
}

iniciar().catch((erro: unknown) => {
  process.stderr.write(`Falha ao iniciar o worker: ${erro instanceof Error ? erro.stack ?? erro.message : String(erro)}\n`);
  process.exit(1);
});
