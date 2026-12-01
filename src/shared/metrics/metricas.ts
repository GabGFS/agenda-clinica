import client from 'prom-client';
import type { RequestHandler } from 'express';

/**
 * Métricas no formato Prometheus. Uma instância por processo (API ou worker).
 * São a fonte dos SLIs descritos em docs/arquitetura/slo-sli.md.
 */
export class Metricas {
  readonly registro = new client.Registry();

  readonly duracaoHttp = new client.Histogram({
    name: 'http_requisicao_duracao_segundos',
    help: 'Duração das requisições HTTP, por método, rota e status.',
    labelNames: ['metodo', 'rota', 'status'] as const,
    buckets: [0.01, 0.025, 0.05, 0.1, 0.2, 0.3, 0.5, 0.8, 1, 2, 5],
    registers: [this.registro],
  });

  readonly operacoesCache = new client.Counter({
    name: 'cache_operacoes_total',
    help: 'Operações de cache por recurso e resultado (hit, miss, gravado, invalidado, bypass, erro).',
    labelNames: ['recurso', 'resultado'] as const,
    registers: [this.registro],
  });

  readonly estadoCircuito = new client.Gauge({
    name: 'circuit_breaker_estado',
    help: 'Estado do circuit breaker: 0 fechado, 1 meio aberto, 2 aberto.',
    labelNames: ['nome'] as const,
    registers: [this.registro],
  });

  readonly eventosPublicados = new client.Counter({
    name: 'eventos_publicados_total',
    help: 'Eventos de domínio publicados no Redis Pub/Sub, por tipo e resultado.',
    labelNames: ['tipo', 'resultado'] as const,
    registers: [this.registro],
  });

  readonly eventosConsumidos = new client.Counter({
    name: 'eventos_consumidos_total',
    help: 'Eventos de domínio consumidos do Redis Pub/Sub, por tipo e resultado.',
    labelNames: ['tipo', 'resultado'] as const,
    registers: [this.registro],
  });

  readonly latenciaEvento = new client.Histogram({
    name: 'evento_latencia_entrega_segundos',
    help: 'Tempo entre a publicação e o recebimento de um evento.',
    labelNames: ['tipo'] as const,
    buckets: [0.005, 0.01, 0.05, 0.1, 0.5, 1, 2, 5],
    registers: [this.registro],
  });

  constructor(servico: string) {
    this.registro.setDefaultLabels({ servico });
    client.collectDefaultMetrics({ register: this.registro });
  }

  /** Mede a duração de cada requisição usando o padrão da rota, não a URL crua. */
  middlewareHttp(): RequestHandler {
    return (req, res, next) => {
      const fim = this.duracaoHttp.startTimer();
      res.on('finish', () => {
        const rota = req.route ? `${req.baseUrl}${String(req.route.path)}` : 'nao_mapeada';
        fim({ metodo: req.method, rota, status: String(res.statusCode) });
      });
      next();
    };
  }
}
