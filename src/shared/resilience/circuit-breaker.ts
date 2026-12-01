export type EstadoCircuito = 'FECHADO' | 'ABERTO' | 'MEIO_ABERTO';

export class CircuitoAbertoError extends Error {
  constructor(nome: string) {
    super(`Circuito "${nome}" aberto: chamada recusada sem tentar a dependência.`);
    this.name = 'CircuitoAbertoError';
  }
}

export interface OpcoesCircuitBreaker {
  nome: string;
  /** Falhas consecutivas que abrem o circuito. */
  limiteDeFalhas: number;
  /** Tempo que o circuito fica aberto antes de permitir uma chamada de teste. */
  tempoAbertoMs: number;
  agora?: () => number;
  aoMudarEstado?: (de: EstadoCircuito, para: EstadoCircuito) => void;
}

/**
 * Circuit breaker de três estados.
 *
 * FECHADO: as chamadas passam; falhas consecutivas são contadas.
 * ABERTO: as chamadas são recusadas na hora, sem tocar a dependência.
 * MEIO_ABERTO: depois de `tempoAbertoMs`, uma única chamada de teste passa. Se der certo,
 * o circuito fecha; se falhar, abre de novo.
 *
 * É usado em volta do Redis: quando o cache cai, a API para de esperar timeout a cada
 * requisição e segue direto para o banco.
 */
export class CircuitBreaker {
  private estado: EstadoCircuito = 'FECHADO';
  private falhasConsecutivas = 0;
  private abertoEm = 0;
  private testeEmAndamento = false;
  private readonly agora: () => number;

  constructor(private readonly opcoes: OpcoesCircuitBreaker) {
    this.agora = opcoes.agora ?? Date.now;
  }

  get nome(): string {
    return this.opcoes.nome;
  }

  get estadoAtual(): EstadoCircuito {
    return this.estado;
  }

  async executar<T>(funcao: () => Promise<T>): Promise<T> {
    if (this.estado === 'ABERTO') {
      if (this.agora() - this.abertoEm < this.opcoes.tempoAbertoMs) {
        throw new CircuitoAbertoError(this.opcoes.nome);
      }
      this.mudarPara('MEIO_ABERTO');
    }

    if (this.estado === 'MEIO_ABERTO') {
      if (this.testeEmAndamento) {
        throw new CircuitoAbertoError(this.opcoes.nome);
      }
      this.testeEmAndamento = true;
    }

    try {
      const resultado = await funcao();
      this.registrarSucesso();
      return resultado;
    } catch (erro) {
      this.registrarFalha();
      throw erro;
    } finally {
      this.testeEmAndamento = false;
    }
  }

  private registrarSucesso(): void {
    this.falhasConsecutivas = 0;
    if (this.estado !== 'FECHADO') {
      this.mudarPara('FECHADO');
    }
  }

  private registrarFalha(): void {
    if (this.estado === 'MEIO_ABERTO') {
      this.abrir();
      return;
    }
    this.falhasConsecutivas += 1;
    if (this.falhasConsecutivas >= this.opcoes.limiteDeFalhas) {
      this.abrir();
    }
  }

  private abrir(): void {
    this.abertoEm = this.agora();
    this.falhasConsecutivas = 0;
    this.mudarPara('ABERTO');
  }

  private mudarPara(novo: EstadoCircuito): void {
    const anterior = this.estado;
    if (anterior === novo) return;
    this.estado = novo;
    this.opcoes.aoMudarEstado?.(anterior, novo);
  }
}
