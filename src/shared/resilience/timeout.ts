export class TempoEsgotadoError extends Error {
  constructor(operacao: string, limiteMs: number) {
    super(`Tempo esgotado em "${operacao}" depois de ${limiteMs} ms.`);
    this.name = 'TempoEsgotadoError';
  }
}

/**
 * Limita o tempo de espera por uma promessa. A operação original não é cancelada, mas quem
 * chamou deixa de esperar por ela, o que impede uma dependência lenta de segurar a requisição.
 */
export function comTimeout<T>(promessa: Promise<T>, limiteMs: number, operacao: string): Promise<T> {
  let temporizador: NodeJS.Timeout | undefined;
  const limite = new Promise<never>((_, rejeitar) => {
    temporizador = setTimeout(() => rejeitar(new TempoEsgotadoError(operacao, limiteMs)), limiteMs);
  });
  return Promise.race([promessa, limite]).finally(() => clearTimeout(temporizador));
}
