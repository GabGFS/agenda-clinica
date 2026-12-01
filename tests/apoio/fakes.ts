import pino from 'pino';
import type { AgendamentoDetalhe, AgendamentosRepository, FiltroDeAgendamentos } from '../../src/modules/agendamentos/agendamentos.repository';
import { Agendamento } from '../../src/modules/agendamentos/domain/agendamento';
import type { Periodo } from '../../src/modules/agendamentos/domain/periodo';
import { estaAtivo } from '../../src/modules/agendamentos/domain/status-agendamento';
import type { CacheStore } from '../../src/shared/cache/cache-store';
import { CacheService } from '../../src/shared/cache/cache.service';
import { Conflito } from '../../src/shared/errors/app-error';
import type { PublicadorDeEventos } from '../../src/shared/events/evento';
import { Metricas } from '../../src/shared/metrics/metricas';
import { CircuitBreaker } from '../../src/shared/resilience/circuit-breaker';

/** Dublês usados nos testes unitários: nenhum deles toca Redis ou PostgreSQL. */

export const loggerSilencioso = pino({ level: 'silent' });

export class CacheStoreEmMemoria implements CacheStore {
  readonly dados = new Map<string, { valor: string; ttlSegundos: number }>();
  chamadas = 0;
  /** Quando verdadeiro, toda operação falha, simulando o Redis fora do ar. */
  foraDoAr = false;

  private tocar(): void {
    this.chamadas += 1;
    if (this.foraDoAr) throw new Error('Redis indisponível (simulado)');
  }

  async get(chave: string): Promise<string | null> {
    this.tocar();
    return this.dados.get(chave)?.valor ?? null;
  }

  async set(chave: string, valor: string, ttlSegundos: number): Promise<void> {
    this.tocar();
    this.dados.set(chave, { valor, ttlSegundos });
  }

  async del(chaves: string[]): Promise<number> {
    this.tocar();
    return chaves.filter((chave) => this.dados.delete(chave)).length;
  }

  async chavesPorPadrao(padrao: string): Promise<string[]> {
    this.tocar();
    const prefixo = padrao.replace(/\*$/, '');
    return [...this.dados.keys()].filter((chave) => chave.startsWith(prefixo));
  }
}

export function criarCacheDeTeste(opcoes: { limiteDeFalhas?: number; agora?: () => number } = {}) {
  const store = new CacheStoreEmMemoria();
  const metricas = new Metricas('teste');
  const disjuntor = new CircuitBreaker({
    nome: 'cache-teste',
    limiteDeFalhas: opcoes.limiteDeFalhas ?? 3,
    tempoAbertoMs: 10_000,
    agora: opcoes.agora,
  });
  const cache = new CacheService(store, disjuntor, loggerSilencioso, metricas, { timeoutMs: 200 });
  return { cache, store, disjuntor, metricas };
}

export class PublicadorEmMemoria implements PublicadorDeEventos {
  readonly publicados: Array<{ tipo: string; dados: Record<string, unknown> }> = [];

  async publicar(tipo: string, dados: Record<string, unknown>): Promise<void> {
    this.publicados.push({ tipo, dados });
  }

  get tipos(): string[] {
    return this.publicados.map((evento) => evento.tipo);
  }
}

/** Repositório em memória com as mesmas garantias do PostgreSQL que os testes exercitam. */
export class AgendamentosRepositoryEmMemoria implements AgendamentosRepository {
  private readonly itens = new Map<string, Agendamento>();

  constructor(
    private readonly nomes: { profissional: string; especialidade: string; paciente: string; email: string } = {
      profissional: 'Profissional de Teste',
      especialidade: 'Psicologia',
      paciente: 'Paciente de Teste',
      email: 'paciente@exemplo.com',
    },
  ) {}

  private conflita(candidato: Agendamento): boolean {
    return [...this.itens.values()].some(
      (existente) =>
        existente.id !== candidato.id &&
        existente.profissionalId === candidato.profissionalId &&
        estaAtivo(existente.status) &&
        estaAtivo(candidato.status) &&
        existente.periodo.sobrepoe(candidato.periodo),
    );
  }

  private copiar(agendamento: Agendamento, versao = agendamento.versao): Agendamento {
    return Agendamento.reconstituir({
      id: agendamento.id,
      profissionalId: agendamento.profissionalId,
      pacienteId: agendamento.pacienteId,
      periodo: agendamento.periodo,
      status: agendamento.status,
      observacao: agendamento.observacao,
      motivoCancelamento: agendamento.motivoCancelamento,
      versao,
    });
  }

  async inserir(agendamento: Agendamento): Promise<void> {
    if (this.conflita(agendamento)) throw new Conflito('Horário indisponível.');
    this.itens.set(agendamento.id, this.copiar(agendamento));
  }

  async atualizar(agendamento: Agendamento): Promise<void> {
    const gravado = this.itens.get(agendamento.id);
    if (!gravado || gravado.versao !== agendamento.versao) throw new Conflito('Alterado por outra operação.');
    if (this.conflita(agendamento)) throw new Conflito('Horário indisponível.');
    this.itens.set(agendamento.id, this.copiar(agendamento, agendamento.versao + 1));
  }

  async buscarPorId(id: string): Promise<Agendamento | null> {
    const gravado = this.itens.get(id);
    return gravado ? this.copiar(gravado) : null;
  }

  async buscarDetalhe(id: string): Promise<AgendamentoDetalhe | null> {
    const gravado = this.itens.get(id);
    return gravado ? this.paraDetalhe(gravado) : null;
  }

  async listar(filtro: FiltroDeAgendamentos): Promise<{ itens: AgendamentoDetalhe[]; total: number }> {
    const filtrados = [...this.itens.values()].filter(
      (item) =>
        (!filtro.pacienteId || item.pacienteId === filtro.pacienteId) &&
        (!filtro.profissionalId || item.profissionalId === filtro.profissionalId) &&
        (!filtro.status || item.status === filtro.status),
    );
    const inicio = (filtro.pagina - 1) * filtro.limite;
    return { itens: filtrados.slice(inicio, inicio + filtro.limite).map((item) => this.paraDetalhe(item)), total: filtrados.length };
  }

  async periodosOcupados(profissionalId: string, de: Date, ate: Date): Promise<Periodo[]> {
    return [...this.itens.values()]
      .filter(
        (item) =>
          item.profissionalId === profissionalId &&
          estaAtivo(item.status) &&
          item.periodo.inicio < ate &&
          item.periodo.fim > de,
      )
      .map((item) => item.periodo);
  }

  private paraDetalhe(item: Agendamento): AgendamentoDetalhe {
    return {
      id: item.id,
      profissional: { id: item.profissionalId, nome: this.nomes.profissional, especialidade: this.nomes.especialidade },
      paciente: { id: item.pacienteId, nome: this.nomes.paciente, email: this.nomes.email },
      inicio: item.periodo.inicio,
      fim: item.periodo.fim,
      status: item.status,
      observacao: item.observacao,
      motivoCancelamento: item.motivoCancelamento,
      criadoEm: new Date(0),
      atualizadoEm: new Date(0),
    };
  }
}
