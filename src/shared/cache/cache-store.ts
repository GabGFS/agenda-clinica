import type { ClienteRedis } from './redis';

/** Porta de armazenamento do cache. O Redis é a implementação usada; os testes usam memória. */
export interface CacheStore {
  get(chave: string): Promise<string | null>;
  /** Grava com expiração obrigatória: não existe chave de cache sem TTL. */
  set(chave: string, valor: string, ttlSegundos: number): Promise<void>;
  del(chaves: string[]): Promise<number>;
  chavesPorPadrao(padrao: string): Promise<string[]>;
}

export class RedisCacheStore implements CacheStore {
  constructor(private readonly cliente: ClienteRedis) {}

  async get(chave: string): Promise<string | null> {
    return this.cliente.get(chave);
  }

  async set(chave: string, valor: string, ttlSegundos: number): Promise<void> {
    await this.cliente.set(chave, valor, { EX: ttlSegundos });
  }

  async del(chaves: string[]): Promise<number> {
    if (chaves.length === 0) return 0;
    return this.cliente.del(chaves);
  }

  /** Usa SCAN (incremental) em vez de KEYS, que bloqueia o Redis em bases grandes. */
  async chavesPorPadrao(padrao: string): Promise<string[]> {
    const encontradas: string[] = [];
    for await (const lote of this.cliente.scanIterator({ MATCH: padrao, COUNT: 100 })) {
      encontradas.push(...lote);
    }
    return encontradas;
  }
}
