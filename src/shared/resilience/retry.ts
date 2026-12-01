export interface OpcoesRetry {
  /** Total de tentativas, contando a primeira. */
  tentativas: number;
  atrasoBaseMs: number;
  atrasoMaximoMs?: number;
  /** Decide se o erro merece nova tentativa. Padrão: sempre. */
  deveTentarDeNovo?: (erro: unknown) => boolean;
  /** Chamado antes de cada espera, útil para log. */
  aoFalhar?: (erro: unknown, tentativa: number, proximoAtrasoMs: number) => void;
  esperar?: (ms: number) => Promise<void>;
}

const esperarPadrao = (ms: number): Promise<void> => new Promise((resolver) => setTimeout(resolver, ms));

/** Atraso exponencial: base, 2x base, 4x base... limitado a `maximoMs`. */
export function calcularAtraso(tentativa: number, baseMs: number, maximoMs = 30_000): number {
  return Math.min(baseMs * 2 ** (tentativa - 1), maximoMs);
}

/**
 * Executa `funcao` com novas tentativas e backoff exponencial.
 * Lança o último erro quando as tentativas se esgotam.
 */
export async function comRetry<T>(funcao: () => Promise<T>, opcoes: OpcoesRetry): Promise<T> {
  const esperar = opcoes.esperar ?? esperarPadrao;
  let ultimoErro: unknown;

  for (let tentativa = 1; tentativa <= opcoes.tentativas; tentativa += 1) {
    try {
      return await funcao();
    } catch (erro) {
      ultimoErro = erro;
      const acabou = tentativa === opcoes.tentativas;
      if (acabou || opcoes.deveTentarDeNovo?.(erro) === false) break;
      const atraso = calcularAtraso(tentativa, opcoes.atrasoBaseMs, opcoes.atrasoMaximoMs);
      opcoes.aoFalhar?.(erro, tentativa, atraso);
      await esperar(atraso);
    }
  }
  throw ultimoErro;
}
