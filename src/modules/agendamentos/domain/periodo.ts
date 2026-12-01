import { RegraDeNegocio } from '../../../shared/errors/app-error';

/**
 * Value Object: intervalo de tempo de uma consulta, fechado no início e aberto no fim.
 * Não tem identidade, é imutável e se compara pelo valor. Não existe Periodo inválido:
 * a única forma de criar um é pela fábrica `criar`, que verifica as invariantes.
 */
export class Periodo {
  private constructor(
    readonly inicio: Date,
    readonly fim: Date,
  ) {
    Object.freeze(this);
  }

  static criar(inicio: Date, fim: Date): Periodo {
    if (Number.isNaN(inicio.getTime()) || Number.isNaN(fim.getTime())) {
      throw new RegraDeNegocio('Período com data inválida.');
    }
    if (fim.getTime() <= inicio.getTime()) {
      throw new RegraDeNegocio('O fim do período deve ser depois do início.');
    }
    return new Periodo(new Date(inicio.getTime()), new Date(fim.getTime()));
  }

  get duracaoEmMinutos(): number {
    return Math.round((this.fim.getTime() - this.inicio.getTime()) / 60_000);
  }

  /** Dois períodos se sobrepõem quando um começa antes de o outro terminar, nos dois sentidos. */
  sobrepoe(outro: Periodo): boolean {
    return this.inicio < outro.fim && outro.inicio < this.fim;
  }

  igualA(outro: Periodo): boolean {
    return this.inicio.getTime() === outro.inicio.getTime() && this.fim.getTime() === outro.fim.getTime();
  }

  /** Minutos que faltam de `instante` até o início do período (negativo se já começou). */
  minutosAte(instante: Date): number {
    return (this.inicio.getTime() - instante.getTime()) / 60_000;
  }
}
