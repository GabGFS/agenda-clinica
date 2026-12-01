import type { Logger } from '../logger/logger';
import type { Metricas } from '../metrics/metricas';
import { CircuitBreaker, CircuitoAbertoError } from '../resilience/circuit-breaker';
import { comTimeout } from '../resilience/timeout';
import type { CacheStore } from './cache-store';

/** De onde veio a resposta: do cache (HIT), do banco (MISS) ou do banco com o cache fora (BYPASS). */
export type OrigemCache = 'HIT' | 'MISS' | 'BYPASS';

export interface ResultadoCache<T> {
  valor: T;
  origem: OrigemCache;
}

export interface OpcoesCacheService {
  /** Tempo máximo de espera por um comando do Redis. */
  timeoutMs: number;
}

/**
 * Cache distribuído no padrão cache-aside.
 *
 * Leitura: procura no cache; se achar, devolve (HIT). Se não achar, carrega da fonte de
 * verdade (banco), grava no cache com TTL e devolve (MISS).
 * Escrita: quem altera o dado no banco chama `invalidar`, e a próxima leitura repopula.
 *
 * O cache é otimização, não dependência: qualquer falha do Redis (erro, timeout ou
 * circuito aberto) vira BYPASS e a requisição é atendida direto pelo banco.
 */
export class CacheService {
  constructor(
    private readonly store: CacheStore,
    private readonly disjuntor: CircuitBreaker,
    private readonly logger: Logger,
    private readonly metricas: Metricas,
    private readonly opcoes: OpcoesCacheService,
  ) {}

  async obterOuCarregar<T>(
    chave: string,
    ttlSegundos: number,
    recurso: string,
    carregar: () => Promise<T>,
  ): Promise<ResultadoCache<T>> {
    let emCache: string | null = null;
    let cacheDisponivel = true;

    try {
      emCache = await this.protegido('get', () => this.store.get(chave));
    } catch (erro) {
      cacheDisponivel = false;
      this.registrarFalha('leitura', recurso, chave, erro);
    }

    if (emCache !== null) {
      const valor = this.desserializar<T>(emCache);
      if (valor !== undefined) {
        this.metricas.operacoesCache.inc({ recurso, resultado: 'hit' });
        this.logger.info({ chave, recurso }, 'cache hit');
        return { valor, origem: 'HIT' };
      }
      this.logger.warn({ chave, recurso }, 'valor inválido no cache, tratado como miss');
    }

    const valor = await carregar();

    if (!cacheDisponivel) {
      this.metricas.operacoesCache.inc({ recurso, resultado: 'bypass' });
      return { valor, origem: 'BYPASS' };
    }

    this.metricas.operacoesCache.inc({ recurso, resultado: 'miss' });
    this.logger.info({ chave, recurso }, 'cache miss, valor carregado do banco');

    try {
      await this.protegido('set', () => this.store.set(chave, JSON.stringify(valor), ttlSegundos));
      this.metricas.operacoesCache.inc({ recurso, resultado: 'gravado' });
      this.logger.info({ chave, recurso, ttlSegundos }, 'cache gravado com TTL');
    } catch (erro) {
      this.registrarFalha('escrita', recurso, chave, erro);
    }
    return { valor, origem: 'MISS' };
  }

  /** Remove chaves exatas. Chamado depois de uma alteração confirmada no banco. */
  async invalidar(chaves: string[], recurso: string, motivo: string): Promise<void> {
    if (chaves.length === 0) return;
    try {
      const removidas = await this.protegido('del', () => this.store.del(chaves));
      this.metricas.operacoesCache.inc({ recurso, resultado: 'invalidado' });
      this.logger.info({ chaves, removidas, recurso, motivo }, 'cache invalidado');
    } catch (erro) {
      // Se a invalidação falhar, o dado antigo vive no máximo até o TTL expirar.
      this.registrarFalha('invalidacao', recurso, chaves.join(','), erro);
    }
  }

  /** Remove todas as chaves que casam com o padrão (ex.: toda a disponibilidade de um profissional). */
  async invalidarPorPadrao(padrao: string, recurso: string, motivo: string): Promise<void> {
    try {
      const chaves = await this.protegido('scan', () => this.store.chavesPorPadrao(padrao));
      const removidas = chaves.length > 0 ? await this.protegido('del', () => this.store.del(chaves)) : 0;
      this.metricas.operacoesCache.inc({ recurso, resultado: 'invalidado' });
      this.logger.info({ padrao, removidas, recurso, motivo }, 'cache invalidado por padrão');
    } catch (erro) {
      this.registrarFalha('invalidacao', recurso, padrao, erro);
    }
  }

  private protegido<T>(operacao: string, funcao: () => Promise<T>): Promise<T> {
    return this.disjuntor.executar(() => comTimeout(funcao(), this.opcoes.timeoutMs, `redis ${operacao}`));
  }

  private desserializar<T>(texto: string): T | undefined {
    try {
      return JSON.parse(texto) as T;
    } catch {
      return undefined;
    }
  }

  private registrarFalha(operacao: string, recurso: string, chave: string, erro: unknown): void {
    this.metricas.operacoesCache.inc({ recurso, resultado: 'erro' });
    const motivo = erro instanceof Error ? erro.message : String(erro);
    if (erro instanceof CircuitoAbertoError) {
      // Circuito aberto é esperado enquanto o Redis está fora: não polui o log em nível warn.
      this.logger.debug({ operacao, recurso, chave }, 'cache ignorado: circuito aberto');
      return;
    }
    this.logger.warn({ operacao, recurso, chave, motivo }, 'falha no cache, seguindo sem ele');
  }
}
