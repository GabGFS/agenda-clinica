import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { parse } from 'yaml';
import { subirAmbiente, type AmbienteDeTeste } from './apoio';

type Metodo = 'get' | 'post' | 'put' | 'patch' | 'delete';
const METODOS: Metodo[] = ['get', 'post', 'put', 'patch', 'delete'];

interface DocumentoOpenApi {
  info: { version: string };
  servers: Array<{ url: string }>;
  paths: Record<string, Partial<Record<Metodo, { operationId: string }>>>;
}

/**
 * Garante que a documentação não descreve rotas que não existem: cada operação do
 * docs/api/openapi.yaml precisa ser atendida por uma rota real da API.
 */
describe('Contrato: OpenAPI x rotas da API', () => {
  let ambiente: AmbienteDeTeste;
  const documento = parse(readFileSync(path.resolve(process.cwd(), 'docs/api/openapi.yaml'), 'utf8')) as DocumentoOpenApi;
  const base = documento.servers[0].url;

  before(async () => {
    ambiente = await subirAmbiente();
  });
  after(async () => {
    await ambiente.encerrar();
  });

  const operacoes = Object.entries(documento.paths).flatMap(([caminho, itens]) =>
    METODOS.filter((metodo) => itens[metodo]).map((metodo) => ({ metodo, caminho, operationId: itens[metodo]!.operationId })),
  );

  it('a versão do documento é a mesma do package.json', () => {
    const pacote = JSON.parse(readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8')) as { version: string };
    assert.equal(documento.info.version, pacote.version);
  });

  it('o documento descreve as 19 operações da API, cada uma com operationId único', () => {
    assert.equal(operacoes.length, 19);
    assert.equal(new Set(operacoes.map((operacao) => operacao.operationId)).size, operacoes.length);
  });

  for (const { metodo, caminho, operationId } of operacoes) {
    it(`${metodo.toUpperCase()} ${caminho} (${operationId}) existe na API`, async () => {
      const url = `${base}${caminho.replace('{id}', '11111111-1111-4111-8111-111111111111')}`;
      const resposta = await request(ambiente.app)[metodo](url).send({});
      // Sem token e sem dados válidos a resposta é 400, 401, 404 de recurso ou 200.
      // O que não pode acontecer é cair no 404 genérico de rota inexistente.
      const mensagem: string = resposta.body?.erro?.mensagem ?? '';
      assert.equal(/^Rota .* não existe\.$/.test(mensagem), false, `rota ausente: ${metodo.toUpperCase()} ${url}`);
      assert.notEqual(resposta.status, 500);
    });
  }

  it('a documentação interativa e o arquivo bruto são servidos pela API', async () => {
    const yaml = await request(ambiente.app).get('/api/docs/openapi.yaml').expect(200);
    assert.match(yaml.text, /^openapi: 3\.0\.3/);
    const pagina = await request(ambiente.app).get('/api/docs/').expect(200);
    assert.match(pagina.text, /swagger-ui/i);
  });
});
