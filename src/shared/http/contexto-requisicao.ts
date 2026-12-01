import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Contexto que acompanha uma requisição (ou o tratamento de um evento) por toda a cadeia
 * assíncrona. É dele que o logger tira o requestId, sem precisar passar o id por parâmetro.
 */
export interface ContextoRequisicao {
  requestId: string;
}

const armazenamento = new AsyncLocalStorage<ContextoRequisicao>();

export function executarComContexto<T>(contexto: ContextoRequisicao, funcao: () => T): T {
  return armazenamento.run(contexto, funcao);
}

export function contextoAtual(): ContextoRequisicao | undefined {
  return armazenamento.getStore();
}
