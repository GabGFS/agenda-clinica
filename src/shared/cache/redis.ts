import { createClient } from 'redis';
import type { Logger } from '../logger/logger';

export interface OpcoesClienteRedis {
  url: string;
  nome: string;
  /**
   * Com a fila offline desligada, um comando enviado sem conexão falha na hora em vez de
   * ficar esperando o Redis voltar. É o que permite à API seguir sem cache (fail open).
   */
  filaOffline: boolean;
}

/** Reconexão com backoff exponencial e teto de 5 s, somado a um pequeno jitter. */
export function atrasoDeReconexao(tentativas: number): number {
  const exponencial = Math.min(100 * 2 ** Math.min(tentativas, 10), 5_000);
  return exponencial + Math.floor(Math.random() * 100);
}

function construir(opcoes: OpcoesClienteRedis) {
  return createClient({
    url: opcoes.url,
    name: opcoes.nome,
    disableOfflineQueue: !opcoes.filaOffline,
    socket: { connectTimeout: 2_000, reconnectStrategy: atrasoDeReconexao },
  });
}

export type ClienteRedis = ReturnType<typeof construir>;

export function criarClienteRedis(opcoes: OpcoesClienteRedis, logger: Logger): ClienteRedis {
  const cliente = construir(opcoes);

  let ultimoErro = '';
  cliente.on('error', (erro: Error) => {
    // O cliente emite o mesmo erro a cada tentativa de reconexão: registra só quando muda.
    if (erro.message === ultimoErro) return;
    ultimoErro = erro.message;
    logger.warn({ cliente: opcoes.nome, motivo: erro.message }, 'erro na conexão com o Redis');
  });
  cliente.on('reconnecting', () => logger.debug({ cliente: opcoes.nome }, 'reconectando ao Redis'));
  cliente.on('ready', () => {
    ultimoErro = '';
    logger.info({ cliente: opcoes.nome }, 'conexão com o Redis pronta');
  });
  return cliente;
}
