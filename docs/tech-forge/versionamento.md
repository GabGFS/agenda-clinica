# Versões e lançamento de parciais

O software é entregue em versões parciais. Cada versão é um incremento que funciona sozinho,
tem número, registro do que mudou e uma imagem publicada.

## Padrão: versionamento semântico

Formato `MAIOR.MENOR.CORREÇÃO` ([SemVer 2.0.0](https://semver.org/lang/pt-BR/)).

| Parte | Quando aumenta | Exemplo |
|---|---|---|
| **MAIOR** | Mudança incompatível no contrato público | Remover um campo da resposta, mudar o formato de um evento |
| **MENOR** | Funcionalidade nova, compatível com a anterior | Nova rota, novo campo opcional, novo tipo de evento |
| **CORREÇÃO** | Correção de defeito, sem mudar o contrato | Corrigir uma validação |

O **contrato público** deste projeto é formado por:

1. a API REST descrita em [`docs/api/openapi.yaml`](../api/openapi.yaml);
2. os eventos publicados, descritos em [`eventos.ts`](../../src/modules/agendamentos/eventos.ts).

Enquanto a versão for `0.x`, o contrato ainda pode mudar entre versões menores. A `1.0.0` é a
primeira versão estável: a partir dela, mudança incompatível exige nova versão MAIOR.

## Onde a versão aparece

A fonte é o campo `version` do [`package.json`](../../package.json). Os demais lugares
acompanham.

| Lugar | Formato | Como é mantido |
|---|---|---|
| `package.json` | `0.1.0` | `npm version` |
| Tag Git | `v0.1.0` | Criada por `npm version` |
| Imagem Docker | `ghcr.io/<usuario>/<repositorio>:0.1.0` | Publicada pelo pipeline a partir da tag |
| OpenAPI (`info.version`) | `0.1.0` | Manual. Um teste falha se for diferente do `package.json` |
| `GET /health` (`versao`) | `0.1.0` | Lida do `package.json` na subida |
| [`CHANGELOG.md`](../../CHANGELOG.md) | Seção `[0.1.0]` | Manual, a cada item concluído |
| Jira | Versão de correção `0.1.0` | Cada item do backlog pertence a uma versão |

## Mensagens de commit

Padrão [Conventional Commits](https://www.conventionalcommits.org/pt-br/v1.0.0/):
`tipo(escopo): descrição`, com a chave do item do Jira quando houver.

| Tipo | Uso | Efeito na versão |
|---|---|---|
| `feat` | Funcionalidade nova | MENOR |
| `fix` | Correção de defeito | CORREÇÃO |
| `feat!` ou rodapé `BREAKING CHANGE:` | Mudança incompatível | MAIOR |
| `docs`, `test`, `refactor`, `chore`, `ci` | Sem mudança de comportamento | Nenhum |

Exemplo: `feat(agendamentos): remarcar agendamento (AC-21)`.

## Branches

- `main` está sempre em condição de ser publicada.
- O trabalho acontece em branches curtas (`feat/...`, `fix/...`), que entram em `main` por pull
  request, com o pipeline verde.
- As tags de versão saem de `main`.

## Como lançar uma versão

1. Todos os itens da versão estão em "Concluído" no board.
2. Atualizar o [`CHANGELOG.md`](../../CHANGELOG.md): mover o conteúdo de "Não lançado" para a
   seção da versão, com a data.
3. Atualizar `info.version` em `docs/api/openapi.yaml`.
4. Criar a versão e a tag:

   ```bash
   npm version minor -m "chore(release): %s"     # ou patch, ou major
   git push origin main --follow-tags
   ```

   `npm version` altera o `package.json`, cria o commit e a tag `vX.Y.Z`.
5. A tag dispara o [pipeline](../../.github/workflows/ci-cd.yml): testes, imagem com a tag da
   versão e, com o deploy habilitado, a publicação em produção
   ([estratégia de deploy](../entrega-continua/estrategia-de-deploy.md)).
6. No Jira, marcar a versão como lançada.

A primeira versão já está com o número definido no `package.json`. Para ela, basta criar a tag
no commit da entrega:

```bash
git tag -a v0.1.0 -m "Versão 0.1.0: MVP"
git push origin v0.1.0
```

## Plano de versões

| Versão | Objetivo | Itens do backlog | Situação |
|---|---|---|---|
| **0.1.0** | **MVP:** agendar de ponta a ponta, com cache, eventos, proxy, observabilidade, pipeline e documentação | US-01 a US-15, TS-01 a TS-16, BUG-01 a BUG-03 | Implementada |
| **0.2.0** | **Notificações de verdade:** envio por e-mail, entrega garantida de eventos e lembrete na véspera | US-16, TS-17, US-17 | Planejada |
| **0.3.0** | **Pagamentos e profissional:** cobrança da consulta e agenda do dia para o profissional | US-18, US-19 | Planejada |
| **1.0.0** | **Produção:** HTTPS, monitoramento com alertas, backup automatizado e interface web. Contrato da API estável | TS-18, TS-19, TS-20, US-20 | Planejada |

Os itens estão detalhados no [Product Backlog](product-backlog.md).

Cada versão parcial só é lançada se:

- o `docker compose up` sobe o sistema completo;
- o [roteiro de demonstração](../../scripts/demo.mjs) passa;
- o pipeline está verde;
- a versão anterior continua compatível com o banco, pela regra de expandir e contrair
  ([estratégia de deploy](../entrega-continua/estrategia-de-deploy.md#migrações-de-banco)).
