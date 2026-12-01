import pino, { type Logger } from 'pino';
import { contextoAtual } from '../http/contexto-requisicao';

export type { Logger };

export interface OpcoesLogger {
  servico: 'api' | 'worker';
  nivel: string;
  pretty: boolean;
}

/**
 * Logger estruturado (JSON, uma linha por evento).
 * Todo registro leva `servico` e, quando existe contexto, o `requestId`, que é o mesmo id
 * gerado no Nginx, propagado para a API e para os eventos consumidos pelo worker.
 */
export function criarLogger(opcoes: OpcoesLogger): Logger {
  return pino({
    level: opcoes.nivel,
    base: { servico: opcoes.servico },
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: { level: (rotulo) => ({ level: rotulo }) },
    redact: {
      paths: ['senha', '*.senha', 'req.headers.authorization', 'req.headers.cookie'],
      censor: '[oculto]',
    },
    mixin() {
      const contexto = contextoAtual();
      return contexto ? { requestId: contexto.requestId } : {};
    },
    transport: opcoes.pretty
      ? { target: 'pino-pretty', options: { colorize: true, translateTime: 'SYS:HH:MM:ss.l', ignore: 'pid,hostname' } }
      : undefined,
  });
}
