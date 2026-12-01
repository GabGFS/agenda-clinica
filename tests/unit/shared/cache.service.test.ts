import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { criarCacheDeTeste } from '../../apoio/fakes';

describe('CacheService (cache-aside)', () => {
  it('primeira leitura é MISS: carrega da fonte e grava com o TTL informado', async () => {
    const { cache, store } = criarCacheDeTeste();
    let cargas = 0;
    const resultado = await cache.obterOuCarregar('chave:1', 60, 'teste', async () => {
      cargas += 1;
      return { nome: 'Ana' };
    });
    assert.deepEqual(resultado, { valor: { nome: 'Ana' }, origem: 'MISS' });
    assert.equal(cargas, 1);
    assert.deepEqual(store.dados.get('chave:1'), { valor: '{"nome":"Ana"}', ttlSegundos: 60 });
  });

  it('segunda leitura é HIT: devolve do cache sem chamar a fonte', async () => {
    const { cache } = criarCacheDeTeste();
    let cargas = 0;
    const carregar = async () => {
      cargas += 1;
      return ['a', 'b'];
    };
    await cache.obterOuCarregar('chave:2', 60, 'teste', carregar);
    const segunda = await cache.obterOuCarregar('chave:2', 60, 'teste', carregar);
    assert.deepEqual(segunda, { valor: ['a', 'b'], origem: 'HIT' });
    assert.equal(cargas, 1);
  });

  it('depois de invalidar, a leitura volta a ser MISS e traz o dado novo', async () => {
    const { cache, store } = criarCacheDeTeste();
    let versao = 1;
    const carregar = async () => ({ versao });
    await cache.obterOuCarregar('chave:3', 60, 'teste', carregar);

    versao = 2; // update na fonte de verdade...
    await cache.invalidar(['chave:3'], 'teste', 'update'); // ...seguido da invalidação
    assert.equal(store.dados.has('chave:3'), false);

    const depois = await cache.obterOuCarregar('chave:3', 60, 'teste', carregar);
    assert.deepEqual(depois, { valor: { versao: 2 }, origem: 'MISS' });
  });

  it('invalida por padrão todas as chaves de um prefixo, e só elas', async () => {
    const { cache, store } = criarCacheDeTeste();
    await cache.obterOuCarregar('disp:prof-1:2026-12-01', 60, 'teste', async () => 1);
    await cache.obterOuCarregar('disp:prof-1:2026-12-02', 60, 'teste', async () => 2);
    await cache.obterOuCarregar('disp:prof-2:2026-12-01', 60, 'teste', async () => 3);
    await cache.invalidarPorPadrao('disp:prof-1:*', 'teste', 'grade alterada');
    assert.deepEqual([...store.dados.keys()], ['disp:prof-2:2026-12-01']);
  });

  it('erro da fonte não é gravado no cache', async () => {
    const { cache, store } = criarCacheDeTeste();
    await assert.rejects(
      cache.obterOuCarregar('chave:4', 60, 'teste', async () => {
        throw new Error('não encontrado');
      }),
      /não encontrado/,
    );
    assert.equal(store.dados.size, 0);
  });

  it('valor corrompido no cache é tratado como MISS e substituído', async () => {
    const { cache, store } = criarCacheDeTeste();
    store.dados.set('chave:5', { valor: '{json quebrado', ttlSegundos: 60 });
    const resultado = await cache.obterOuCarregar('chave:5', 60, 'teste', async () => 'certo');
    assert.deepEqual(resultado, { valor: 'certo', origem: 'MISS' });
    assert.equal(store.dados.get('chave:5')?.valor, '"certo"');
  });

  it('com o Redis fora, responde pela fonte (BYPASS) em vez de falhar', async () => {
    const { cache, store } = criarCacheDeTeste();
    store.foraDoAr = true;
    const resultado = await cache.obterOuCarregar('chave:6', 60, 'teste', async () => 'do banco');
    assert.deepEqual(resultado, { valor: 'do banco', origem: 'BYPASS' });
  });

  it('falha na invalidação não derruba quem chamou', async () => {
    const { cache, store } = criarCacheDeTeste();
    store.foraDoAr = true;
    await assert.doesNotReject(cache.invalidar(['chave:7'], 'teste', 'update'));
    await assert.doesNotReject(cache.invalidarPorPadrao('chave:*', 'teste', 'update'));
  });

  it('depois de falhas seguidas o circuito abre e o Redis deixa de ser chamado', async () => {
    const { cache, store, disjuntor } = criarCacheDeTeste({ limiteDeFalhas: 3 });
    store.foraDoAr = true;
    for (let i = 0; i < 3; i += 1) await cache.obterOuCarregar(`k:${i}`, 60, 'teste', async () => i);
    assert.equal(disjuntor.estadoAtual, 'ABERTO');

    const chamadasAntes = store.chamadas;
    const resultado = await cache.obterOuCarregar('k:9', 60, 'teste', async () => 'direto do banco');
    assert.equal(resultado.origem, 'BYPASS');
    assert.equal(store.chamadas, chamadasAntes, 'com o circuito aberto o Redis não é tocado');
  });

  it('quando o Redis volta, o circuito fecha e o cache volta a ser usado', async () => {
    let relogio = 0;
    const { cache, store, disjuntor } = criarCacheDeTeste({ limiteDeFalhas: 1, agora: () => relogio });
    store.foraDoAr = true;
    await cache.obterOuCarregar('k:1', 60, 'teste', async () => 1);
    assert.equal(disjuntor.estadoAtual, 'ABERTO');

    store.foraDoAr = false;
    relogio += 10_000;
    const depois = await cache.obterOuCarregar('k:1', 60, 'teste', async () => 1);
    assert.equal(depois.origem, 'MISS');
    assert.equal(disjuntor.estadoAtual, 'FECHADO');
    assert.equal((await cache.obterOuCarregar('k:1', 60, 'teste', async () => 1)).origem, 'HIT');
  });
});
