import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CircuitBreaker, CircuitoAbertoError, type EstadoCircuito } from '../../../src/shared/resilience/circuit-breaker';

const falhar = async (): Promise<never> => {
  throw new Error('dependência fora');
};
const funcionar = async (): Promise<string> => 'ok';

function criar(limiteDeFalhas = 3) {
  let relogio = 0;
  const transicoes: string[] = [];
  const disjuntor = new CircuitBreaker({
    nome: 'teste',
    limiteDeFalhas,
    tempoAbertoMs: 1_000,
    agora: () => relogio,
    aoMudarEstado: (de: EstadoCircuito, para: EstadoCircuito) => transicoes.push(`${de}>${para}`),
  });
  return { disjuntor, transicoes, avancar: (ms: number) => (relogio += ms) };
}

describe('CircuitBreaker', () => {
  it('fica fechado enquanto as chamadas funcionam', async () => {
    const { disjuntor } = criar();
    assert.equal(await disjuntor.executar(funcionar), 'ok');
    assert.equal(disjuntor.estadoAtual, 'FECHADO');
  });

  it('abre depois do limite de falhas consecutivas', async () => {
    const { disjuntor, transicoes } = criar(3);
    for (let i = 0; i < 3; i += 1) await assert.rejects(disjuntor.executar(falhar), /dependência fora/);
    assert.equal(disjuntor.estadoAtual, 'ABERTO');
    assert.deepEqual(transicoes, ['FECHADO>ABERTO']);
  });

  it('um sucesso zera a contagem de falhas', async () => {
    const { disjuntor } = criar(3);
    await assert.rejects(disjuntor.executar(falhar));
    await assert.rejects(disjuntor.executar(falhar));
    await disjuntor.executar(funcionar);
    await assert.rejects(disjuntor.executar(falhar));
    await assert.rejects(disjuntor.executar(falhar));
    assert.equal(disjuntor.estadoAtual, 'FECHADO');
  });

  it('aberto, recusa na hora sem chamar a dependência', async () => {
    const { disjuntor } = criar(1);
    await assert.rejects(disjuntor.executar(falhar));
    let chamou = false;
    await assert.rejects(
      disjuntor.executar(async () => {
        chamou = true;
      }),
      CircuitoAbertoError,
    );
    assert.equal(chamou, false);
  });

  it('depois do tempo aberto, deixa passar um teste e fecha se der certo', async () => {
    const { disjuntor, transicoes, avancar } = criar(1);
    await assert.rejects(disjuntor.executar(falhar));
    avancar(1_000);
    assert.equal(await disjuntor.executar(funcionar), 'ok');
    assert.equal(disjuntor.estadoAtual, 'FECHADO');
    assert.deepEqual(transicoes, ['FECHADO>ABERTO', 'ABERTO>MEIO_ABERTO', 'MEIO_ABERTO>FECHADO']);
  });

  it('se o teste em meio aberto falhar, abre de novo', async () => {
    const { disjuntor, avancar } = criar(1);
    await assert.rejects(disjuntor.executar(falhar));
    avancar(1_000);
    await assert.rejects(disjuntor.executar(falhar), /dependência fora/);
    assert.equal(disjuntor.estadoAtual, 'ABERTO');
    await assert.rejects(disjuntor.executar(funcionar), CircuitoAbertoError);
  });

  it('em meio aberto, só uma chamada de teste passa por vez', async () => {
    const { disjuntor, avancar } = criar(1);
    await assert.rejects(disjuntor.executar(falhar));
    avancar(1_000);
    let liberar: (valor: string) => void = () => undefined;
    const teste = disjuntor.executar(() => new Promise<string>((resolver) => (liberar = resolver)));
    await assert.rejects(disjuntor.executar(funcionar), CircuitoAbertoError);
    liberar('ok');
    assert.equal(await teste, 'ok');
    assert.equal(disjuntor.estadoAtual, 'FECHADO');
  });
});
