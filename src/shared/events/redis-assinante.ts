import { executarComContexto } from '../http/contexto-requisicao';
import type { Logger } from '../logger/logger';
import type { Metricas } from '../metrics/metricas';
import { esquemaEvento, type EventoDeDominio } from './evento';

/** Parte do cliente Redis que o assinante usa (conexão dedicada, em modo subscriber). */
export interface ClienteAssinante {
  pSubscribe(padrao: string, ouvinte: (mensagem: string, canal: string) => unknown): Promise<void>;
}

export type TratadorDeEvento = (evento: EventoDeDominio) => Promise<void>;

/**
 * Assina canais do Redis Pub/Sub por padrão (PSUBSCRIBE) e entrega cada evento ao tratador.
 * Cada evento é processado dentro de um contexto com o `correlationId`, então os logs do
 * consumidor saem com o mesmo requestId da requisição que gerou o evento.
 */
export class RedisAssinanteDeEventos {
  constructor(
    private readonly cliente: ClienteAssinante,
    private readonly logger: Logger,
    private readonly metricas: Metricas,
  ) {}

  async assinar(padrao: string, tratar: TratadorDeEvento): Promise<void> {
    await this.cliente.pSubscribe(padrao, (mensagem, canal) => {
      void this.receber(mensagem, canal, tratar);
    });
    this.logger.info({ padrao }, 'assinatura de eventos registrada');
  }

  /** Público para permitir teste sem Redis. Nunca lança: erro de um evento não derruba o assinante. */
  async receber(mensagem: string, canal: string, tratar: TratadorDeEvento): Promise<void> {
    const evento = this.interpretar(mensagem);
    if (!evento) {
      this.metricas.eventosConsumidos.inc({ tipo: 'desconhecido', resultado: 'descartado' });
      this.logger.error({ canal }, 'mensagem fora do formato de evento, descartada');
      return;
    }

    await executarComContexto({ requestId: evento.correlationId }, async () => {
      const latenciaMs = Math.max(0, Date.now() - Date.parse(evento.ocorridoEm));
      const registro = { canal, eventoId: evento.id, tipo: evento.tipo, correlationId: evento.correlationId };
      this.metricas.latenciaEvento.observe({ tipo: evento.tipo }, latenciaMs / 1000);
      this.logger.info({ ...registro, latenciaMs }, 'evento recebido');
      try {
        await tratar(evento);
        this.metricas.eventosConsumidos.inc({ tipo: evento.tipo, resultado: 'ok' });
        this.logger.info(registro, 'evento processado');
      } catch (erro) {
        this.metricas.eventosConsumidos.inc({ tipo: evento.tipo, resultado: 'erro' });
        const motivo = erro instanceof Error ? erro.message : String(erro);
        this.logger.error({ ...registro, motivo }, 'falha ao processar evento');
      }
    });
  }

  private interpretar(mensagem: string): EventoDeDominio | undefined {
    try {
      const resultado = esquemaEvento.safeParse(JSON.parse(mensagem));
      return resultado.success ? resultado.data : undefined;
    } catch {
      return undefined;
    }
  }
}
