import { randomUUID } from 'node:crypto';
import { contextoAtual } from '../http/contexto-requisicao';
import type { Logger } from '../logger/logger';
import type { Metricas } from '../metrics/metricas';
import { comTimeout } from '../resilience/timeout';
import { canalDoEvento, type EventoDeDominio, type PublicadorDeEventos } from './evento';

/** Parte do cliente Redis que o publicador usa. */
export interface ClientePublicador {
  publish(canal: string, mensagem: string): Promise<number>;
}

export interface OpcoesPublicador {
  origem: string;
  timeoutMs: number;
}

/**
 * Publica eventos de domínio no Redis Pub/Sub.
 *
 * A publicação acontece depois que a alteração já foi gravada no banco. Se o Redis estiver
 * fora, o erro é registrado e a requisição segue: o agendamento não é desfeito por causa de
 * uma notificação. Pub/Sub entrega no máximo uma vez (ver ADR 0004).
 */
export class RedisPublicadorDeEventos implements PublicadorDeEventos {
  constructor(
    private readonly cliente: ClientePublicador,
    private readonly logger: Logger,
    private readonly metricas: Metricas,
    private readonly opcoes: OpcoesPublicador,
  ) {}

  async publicar(tipo: string, dados: Record<string, unknown>): Promise<void> {
    const evento: EventoDeDominio = {
      id: randomUUID(),
      tipo,
      versao: 1,
      ocorridoEm: new Date().toISOString(),
      correlationId: contextoAtual()?.requestId ?? randomUUID(),
      origem: this.opcoes.origem,
      dados,
    };
    const canal = canalDoEvento(tipo);
    const registro = { canal, eventoId: evento.id, tipo, correlationId: evento.correlationId };

    try {
      const assinantes = await comTimeout(
        this.cliente.publish(canal, JSON.stringify(evento)),
        this.opcoes.timeoutMs,
        'redis publish',
      );
      this.metricas.eventosPublicados.inc({ tipo, resultado: 'ok' });
      // PUBLISH devolve quantos assinantes receberam a mensagem.
      this.logger.info({ ...registro, assinantes }, 'evento publicado');
      if (assinantes === 0) {
        this.logger.warn(registro, 'evento publicado sem nenhum assinante conectado');
      }
    } catch (erro) {
      this.metricas.eventosPublicados.inc({ tipo, resultado: 'erro' });
      const motivo = erro instanceof Error ? erro.message : String(erro);
      this.logger.error({ ...registro, motivo }, 'falha ao publicar evento');
    }
  }
}
