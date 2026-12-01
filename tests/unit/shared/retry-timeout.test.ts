import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { calcularAtraso, comRetry } from '../../../src/shared/resilience/retry';
import { comTimeout, TempoEsgotadoError } from '../../../src/shared/resilience/timeout';

describe('comRetry', () => {
  it('devolve o resultado sem esperar quando a primeira tentativa funciona', async () => {
    const esperas: number[] = [];
    const resultado = await comRetry(async () => 'ok', {
      tentativas: 3,
      atrasoBaseMs: 100,
      esperar: async (ms) => void esperas.push(ms),
    });
    assert.equal(resultado, 'ok');
    assert.deepEqual(esperas, []);
  });

  it('tenta de novo com backoff exponencial até funcionar', async () => {
    const esperas: number[] = [];
    let chamadas = 0;
    const resultado = await comRetry(
      async () => {
        chamadas += 1;
        if (chamadas < 3) throw new Error('falha temporária');
        return 'ok';
      },
      { tentativas: 4, atrasoBaseMs: 100, esperar: async (ms) => void esperas.push(ms) },
    );
    assert.equal(resultado, 'ok');
    assert.equal(chamadas, 3);
    assert.deepEqual(esperas, [100, 200]);
  });

  it('lança o último erro quando as tentativas acabam', async () => {
    let chamadas = 0;
    await assert.rejects(
      comRetry(
        async () => {
          chamadas += 1;
          throw new Error(`falha ${chamadas}`);
        },
        { tentativas: 3, atrasoBaseMs: 1, esperar: async () => undefined },
      ),
      /falha 3/,
    );
    assert.equal(chamadas, 3);
  });

  it('não tenta de novo quando o erro não é recuperável', async () => {
    let chamadas = 0;
    await assert.rejects(
      comRetry(
        async () => {
          chamadas += 1;
          throw new Error('erro definitivo');
        },
        { tentativas: 5, atrasoBaseMs: 1, deveTentarDeNovo: () => false, esperar: async () => undefined },
      ),
    );
    assert.equal(chamadas, 1);
  });

  it('limita o atraso ao máximo configurado', () => {
    assert.equal(calcularAtraso(1, 500, 8_000), 500);
    assert.equal(calcularAtraso(4, 500, 8_000), 4_000);
    assert.equal(calcularAtraso(10, 500, 8_000), 8_000);
  });
});

describe('comTimeout', () => {
  it('devolve o valor quando a promessa termina dentro do limite', async () => {
    assert.equal(await comTimeout(Promise.resolve(42), 50, 'teste'), 42);
  });

  it('rejeita com TempoEsgotadoError quando o limite estoura', async () => {
    const lenta = new Promise((resolver) => setTimeout(resolver, 200));
    await assert.rejects(comTimeout(lenta, 10, 'operação lenta'), TempoEsgotadoError);
  });
});
