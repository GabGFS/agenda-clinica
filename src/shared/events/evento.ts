import { z } from 'zod';

/** Prefixo dos canais de evento no Redis Pub/Sub. */
export const PREFIXO_CANAL = 'agenda.eventos.';

/** Um canal por tipo de evento, ex.: `agenda.eventos.agendamento.criado`. */
export const canalDoEvento = (tipo: string): string => `${PREFIXO_CANAL}${tipo}`;

/**
 * Envelope comum a todo evento de domínio publicado.
 * `correlationId` é o requestId da requisição HTTP que originou o evento: é ele que liga,
 * nos logs, o que a API publicou ao que o worker consumiu.
 */
export const esquemaEvento = z.object({
  id: z.string().min(1),
  tipo: z.string().min(1),
  versao: z.number().int().positive(),
  ocorridoEm: z.string().min(1),
  correlationId: z.string().min(1),
  origem: z.string().min(1),
  dados: z.record(z.string(), z.unknown()),
});

export type EventoDeDominio = z.infer<typeof esquemaEvento>;

/** Porta de publicação usada pelos módulos de negócio. */
export interface PublicadorDeEventos {
  publicar(tipo: string, dados: Record<string, unknown>): Promise<void>;
}
