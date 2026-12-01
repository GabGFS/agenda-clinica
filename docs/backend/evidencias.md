# Back-end Avançado: implementação e evidências

Para cada item da rubrica: onde está no código, como reproduzir e o que foi observado em uma
execução real. Os arquivos completos das capturas estão em [`logs/`](logs/).

## Ambiente das capturas

| Item | Condição |
|---|---|
| Data | 30/11/2026 |
| Capturas `01` a `07` | API e worker em containers criados a partir do [`Dockerfile`](../../Dockerfile) do projeto. Nginx, PostgreSQL e Redis na rede do host, **sem `docker compose`** |
| Captura `08` | Os cinco serviços criados por `docker compose up -d --build`, com o [`docker-compose.yml`](../../docker-compose.yml) do projeto, do zero. Docker Engine 29.9.3 e Docker Compose v5.7.1 |
| Proxy | Nginx 1.24 carregando o [`nginx/default.conf`](../../nginx/default.conf) do projeto |
| Banco e cache | PostgreSQL 16.15 e Redis 7.0.15 |
| Imagens de base | **Não são as oficiais.** A máquina das capturas não acessava o Docker Hub. As tags `node:22-alpine`, `nginx:1.28-alpine`, `postgres:16-alpine` e `redis:7-alpine` apontavam para imagens locais equivalentes, com Node 22, Nginx 1.24, PostgreSQL 16.15 e Redis 7.0.15 |

A captura `08` é posterior às outras. Entre elas mudaram dois arquivos: o `nginx/default.conf`
(o redirecionamento da raiz passou a ser relativo) e o `docker-compose.dev.yml`. Nenhuma das
duas mudanças aparece nas capturas `01` a `07`.

Para gerar as mesmas evidências em outra máquina, siga a seção
[Como reproduzir](#como-reproduzir).

## Como reproduzir

```bash
cp .env.example .env
docker compose up -d --build
docker compose ps                      # os cinco serviços devem ficar "healthy"

node scripts/demo.mjs                  # roteiro: MISS, HIT, invalidação, eventos e erros
```

O roteiro imprime o `X-Cache` e o `X-Request-Id` de cada passo e, ao final, os comandos para
localizar cada evento nos logs. Saída de uma execução: [`logs/01-demonstracao.txt`](logs/01-demonstracao.txt).

```bash
docker compose logs api worker | grep <requestId>        # um evento, da API ao worker
docker compose logs api | grep '"modulo":"cache"'        # hit, miss, gravação e invalidação
docker compose exec redis redis-cli monitor              # comandos que chegam ao Redis
docker compose exec redis redis-cli pubsub numpat        # assinaturas ativas (1 = worker conectado)

curl -s -o /dev/null http://localhost:8080/api/v1/profissionais          # carrega a lista no cache
docker compose exec redis redis-cli ttl agenda:v1:profissionais:lista    # segundos que restam, de 300
```

## 1. Cache distribuído com Redis

| Requisito | Onde está |
|---|---|
| Cache-aside para consultas frequentes | [`cache.service.ts`](../../src/shared/cache/cache.service.ts), método `obterOuCarregar`. Usado em `GET /profissionais`, `GET /profissionais/{id}` ([`profissionais.service.ts`](../../src/modules/profissionais/profissionais.service.ts)) e `GET /profissionais/{id}/disponibilidade` ([`disponibilidade.service.ts`](../../src/modules/agendamentos/disponibilidade.service.ts)) |
| TTL para controlar a expiração | Toda gravação usa `SET ... EX <segundos>` ([`cache-store.ts`](../../src/shared/cache/cache-store.ts)). 300 s para profissionais e 60 s para disponibilidade, configuráveis em `CACHE_TTL_PROFISSIONAIS_S` e `CACHE_TTL_DISPONIBILIDADE_S` |
| Invalidação de cache em updates | `invalidar` e `invalidarPorPadrao`, chamados depois que o banco confirma a alteração: em `ProfissionaisService.invalidarCache` e em `AgendamentosService.finalizar` |
| Decisão e limites | [ADR 0003](../arquitetura/adr/0003-cache-aside-com-redis.md) |

### Evidência: comandos recebidos pelo Redis

Capturados com `redis-cli monitor` durante a demonstração
([`logs/02-redis-monitor.log`](logs/02-redis-monitor.log)). Os valores JSON foram abreviados.

```text
06:11:36.234 "GET" "agenda:v1:profissionais:lista"                                   <- leitura: não achou (MISS)
06:11:36.236 "SET" "agenda:v1:profissionais:lista" "<valor JSON>" "EX" "300"         <- grava com TTL de 300 s
06:11:36.253 "DEL" "agenda:v1:profissionais:lista" "agenda:v1:profissionais:item:17a7e6bd-..."   <- update do profissional: invalida
06:11:36.254 "SCAN" "0" "MATCH" "agenda:v1:disponibilidade:17a7e6bd-...:*" "COUNT" "100"
06:11:36.257 "GET" "agenda:v1:profissionais:lista"                                   <- MISS de novo
06:11:36.259 "SET" "agenda:v1:profissionais:lista" "<valor JSON>" "EX" "300"
06:11:36.263 "GET" "agenda:v1:profissionais:lista"                                   <- achou (HIT): nenhum SET depois
...
06:11:36.436 "GET" "agenda:v1:disponibilidade:17a7e6bd-...:2026-12-01"
06:11:36.442 "SET" "agenda:v1:disponibilidade:17a7e6bd-...:2026-12-01" "<valor JSON>" "EX" "60"   <- TTL de 60 s
...
06:11:36.472 "DEL" "agenda:v1:disponibilidade:17a7e6bd-...:2026-12-01"               <- agendamento criado: invalida o dia
06:11:36.473 "PUBLISH" "agenda.eventos.agendamento.criado" "<evento JSON>"
```

As anotações à direita (`<-`) e as reticências nos ids foram acrescentadas neste documento. O
arquivo de log traz as linhas inteiras.

### Evidência: logs da API

Trecho de [`logs/04-cache-aside.log`](logs/04-cache-aside.log): miss, gravação com TTL,
invalidação pelo update e hit.

```json
{"level":"info","time":"2026-11-30T06:11:36.236Z","servico":"api","modulo":"cache","requestId":"b202dca100cd4b65d328a5837b6c60e9","chave":"agenda:v1:profissionais:lista","recurso":"profissionais","msg":"cache miss, valor carregado do banco"}
{"level":"info","time":"2026-11-30T06:11:36.237Z","servico":"api","modulo":"cache","requestId":"b202dca100cd4b65d328a5837b6c60e9","chave":"agenda:v1:profissionais:lista","recurso":"profissionais","ttlSegundos":300,"msg":"cache gravado com TTL"}
{"level":"info","time":"2026-11-30T06:11:36.253Z","servico":"api","modulo":"cache","requestId":"56dcb1ff6adcaebf2e5ffe2021020157","chaves":["agenda:v1:profissionais:lista","agenda:v1:profissionais:item:17a7e6bd-1509-47cf-995b-6c35ddcd5388"],"removidas":1,"recurso":"profissionais","motivo":"profissional atualizado","msg":"cache invalidado"}
{"level":"info","time":"2026-11-30T06:11:36.263Z","servico":"api","modulo":"cache","requestId":"2be10e4556177acdb006d211e84ace31","chave":"agenda:v1:profissionais:lista","recurso":"profissionais","msg":"cache hit"}
```

### Evidência: testes automatizados

| Teste | O que comprova |
|---|---|
| [`tests/unit/shared/cache.service.test.ts`](../../tests/unit/shared/cache.service.test.ts) | MISS grava com o TTL informado; HIT não chama a fonte; invalidação por chave e por padrão; erro não é guardado; `BYPASS` com o Redis fora; abertura e fechamento do circuito |
| [`tests/integration/api.test.ts`](../../tests/integration/api.test.ts) | Com Redis real: `X-Cache` MISS e depois HIT; TTL da chave entre 1 e o valor configurado (`TTL` no Redis); a chave some depois de `PATCH` do profissional, de agendar, de remarcar (dia antigo e dia novo), de cancelar e de redefinir a grade |

## 2. Mensageria e assinatura de eventos

| Requisito | Onde está |
|---|---|
| Publicar eventos com Redis Pub/Sub | [`redis-publicador.ts`](../../src/shared/events/redis-publicador.ts): `PUBLISH` em um canal por tipo de evento. Chamado por `AgendamentosService.finalizar` |
| Consumir eventos | [`redis-assinante.ts`](../../src/shared/events/redis-assinante.ts): `PSUBSCRIBE agenda.eventos.agendamento.*`, em conexão dedicada, no processo [`worker.ts`](../../src/worker.ts). Tratador: [`notificacoes.service.ts`](../../src/modules/notificacoes/notificacoes.service.ts) |
| Contrato dos eventos | [`eventos.ts`](../../src/modules/agendamentos/eventos.ts) e envelope em [`evento.ts`](../../src/shared/events/evento.ts) |
| Logs que comprovam a circulação | `evento publicado` (API, com o número de assinantes), `evento recebido` (worker, com a latência) e `evento processado` (worker), todos com o mesmo `requestId` |
| Decisão e limites | [ADR 0004](../arquitetura/adr/0004-eventos-com-redis-pubsub.md) |

### Evidência: um evento, do proxy ao worker

Todas as linhas de log com o `requestId` `1e4092ae0538ef2c4bc694f4984ad2fa`, que é a requisição
`POST /api/v1/agendamentos` da demonstração
([`logs/03-circulacao-de-evento.log`](logs/03-circulacao-de-evento.log)).

```json
{"level":"info","time":"2026-11-30T06:11:36.470Z","servico":"api","modulo":"agendamentos","requestId":"1e4092ae0538ef2c4bc694f4984ad2fa","agendamentoId":"84ee91f5-c821-4010-82ec-b8d41d5ccd74","profissionalId":"17a7e6bd-1509-47cf-995b-6c35ddcd5388","inicio":"2026-12-01T16:00:00.000Z","msg":"agendamento criado"}
{"level":"info","time":"2026-11-30T06:11:36.472Z","servico":"api","modulo":"cache","requestId":"1e4092ae0538ef2c4bc694f4984ad2fa","chaves":["agenda:v1:disponibilidade:17a7e6bd-1509-47cf-995b-6c35ddcd5388:2026-12-01"],"removidas":1,"recurso":"disponibilidade","motivo":"agendamento criado","msg":"cache invalidado"}
{"level":"info","time":"2026-11-30T06:11:36.473Z","servico":"api","modulo":"eventos","requestId":"1e4092ae0538ef2c4bc694f4984ad2fa","canal":"agenda.eventos.agendamento.criado","eventoId":"d6af5905-ac79-4eb9-bbe5-81cfb3155c53","tipo":"agendamento.criado","correlationId":"1e4092ae0538ef2c4bc694f4984ad2fa","assinantes":1,"msg":"evento publicado"}
{"level":"info","time":"2026-11-30T06:11:36.474Z","servico":"api","req":{"metodo":"POST","url":"/api/v1/agendamentos"},"requestId":"1e4092ae0538ef2c4bc694f4984ad2fa","res":{"status":201},"duracaoMs":12,"msg":"POST /api/v1/agendamentos 201"}
{"level":"info","time":"2026-11-30T06:11:36.479Z","servico":"worker","modulo":"eventos","requestId":"1e4092ae0538ef2c4bc694f4984ad2fa","canal":"agenda.eventos.agendamento.criado","eventoId":"d6af5905-ac79-4eb9-bbe5-81cfb3155c53","tipo":"agendamento.criado","correlationId":"1e4092ae0538ef2c4bc694f4984ad2fa","latenciaMs":6,"msg":"evento recebido"}
{"level":"info","time":"2026-11-30T06:11:36.512Z","servico":"worker","modulo":"notificacoes","requestId":"1e4092ae0538ef2c4bc694f4984ad2fa","canalDeEnvio":"email","destinatario":"p***@exemplo.com","assunto":"Recebemos o seu pedido de agendamento","msg":"notificação enviada (envio simulado)"}
{"level":"info","time":"2026-11-30T06:11:36.513Z","servico":"worker","modulo":"eventos","requestId":"1e4092ae0538ef2c4bc694f4984ad2fa","canal":"agenda.eventos.agendamento.criado","eventoId":"d6af5905-ac79-4eb9-bbe5-81cfb3155c53","tipo":"agendamento.criado","correlationId":"1e4092ae0538ef2c4bc694f4984ad2fa","msg":"evento processado"}
{"time":"2026-11-30T03:11:36-03:00","servico":"nginx","requestId":"1e4092ae0538ef2c4bc694f4984ad2fa","metodo":"POST","url":"/api/v1/agendamentos","status":201,"duracaoS":0.012,"upstreamS":"0.012","upstream":"127.0.0.1:3000","cache":"","ip":"127.0.0.1"}
```

Leitura das linhas:

1. A API grava o agendamento, invalida a chave de disponibilidade do dia e publica o evento.
   `"assinantes":1` é o retorno do `PUBLISH`: um assinante recebeu a mensagem.
2. A resposta `201` sai em 12 ms, sem esperar a notificação.
3. O worker, em outro processo, recebe o mesmo `eventoId` 6 ms depois da publicação, envia a
   notificação (simulada) e registra o processamento.
4. O Nginx registra a requisição com o mesmo id.

Os quatro tipos de evento publicados na demonstração aparecem em
[`logs/02-redis-monitor.log`](logs/02-redis-monitor.log): `agendamento.criado`, `.confirmado`,
`.remarcado` e `.cancelado`.

### Evidência: testes automatizados

| Teste | O que comprova |
|---|---|
| [`tests/unit/eventos/eventos.test.ts`](../../tests/unit/eventos/eventos.test.ts) | Envelope completo; `correlationId` igual ao `requestId` de quem publicou; mensagem inválida é descartada; erro do tratador não derruba o assinante; novas tentativas no envio |
| [`tests/integration/api.test.ts`](../../tests/integration/api.test.ts) | Com Redis real: um assinante em conexão própria recebe `agendamento.criado`, `.confirmado`, `.remarcado` e `.cancelado`, com o `correlationId` igual ao `X-Request-Id` da resposta HTTP |

## 3. Docker Compose e Nginx como proxy reverso

| Requisito | Onde está |
|---|---|
| Orquestração | [`docker-compose.yml`](../../docker-compose.yml): `nginx`, `api`, `worker`, `postgres` e `redis`. Health check em todos; ordem de subida por `depends_on` com `condition: service_healthy`; rede `dados` interna; volume para o banco; variáveis obrigatórias com mensagem de erro; `restart: unless-stopped` |
| Imagem da aplicação | [`Dockerfile`](../../Dockerfile) em três estágios; a imagem final não tem dependências de desenvolvimento e roda com usuário sem privilégios |
| Nginx como proxy reverso | [`nginx/default.conf`](../../nginx/default.conf): `upstream` com keepalive, `proxy_pass` só de `/api/`, cabeçalhos `X-Forwarded-*` e `X-Request-Id`, timeouts, limite de requisições, limite de corpo, erros em JSON e log de acesso em JSON |
| Decisão | [ADR 0005](../arquitetura/adr/0005-nginx-como-proxy-reverso.md) |

### O que foi verificado

| Verificação | Resultado |
|---|---|
| `docker compose config` no arquivo base e com a sobreposição de desenvolvimento | Válido. Sem `.env`, o Compose recusa e informa as variáveis que faltam |
| `docker build` do `Dockerfile` | Concluído, sobre imagem base local (ver [Ambiente das capturas](#ambiente-das-capturas)) |
| Containers da API e do worker | Sobem com o usuário `node` (uid 1000); os comandos de health check do Compose retornam 0 dentro dos containers; a imagem não contém TypeScript |
| `nginx -t` com o `default.conf` | Sintaxe válida |
| Proxy em execução | `/api/` chega à API com o `X-Request-Id` do Nginx; `/` redireciona para `/api/docs/`; `/metrics` e `/health` da API respondem `404` pelo proxy; rota desconhecida responde `404` em JSON |
| Limite de requisições | 16 logins seguidos: os excedentes recebem `429` em JSON |
| API fora do ar | `503` em JSON com `Retry-After: 5`; o serviço volta quando o container volta ([`logs/06-api-fora-do-ar.log`](logs/06-api-fora-do-ar.log)) |

### Execução pelo Docker Compose

Saída completa dos comandos: [`logs/08-docker-compose.txt`](logs/08-docker-compose.txt).

| Verificação | Resultado |
|---|---|
| `docker compose up -d --build`, do zero | Os cinco serviços sobem na ordem do `depends_on` e ficam `healthy` |
| Entrada pela porta publicada (`8080`) | `/` redireciona para `/api/docs/`; readiness `200`; `/metrics` e `/health` da API respondem `404` |
| Roteiro de demonstração | Os 20 passos conferem |
| Um evento pelos containers | O mesmo `requestId` aparece nos logs de `nginx`, `api` e `worker` |
| Isolamento de rede | Só o `nginx` publica porta. `postgres`, `redis` e `worker` ficam só na rede interna `dados`. O `nginx` não resolve o nome `redis` |
| `docker compose stop api` | `503` em JSON pelo Nginx; depois do `start`, volta a responder `200` |
| `docker compose stop redis` | Leituras com `X-Cache: BYPASS` e readiness `degradado`; depois do `start`, o circuito fecha e o cache volta |
| `docker compose down` e `up -d` de novo | Os dados continuam no volume; administrador e profissionais de demonstração não são duplicados |
| Sobreposição [`docker-compose.dev.yml`](../../docker-compose.dev.yml) | Banco e Redis acessíveis em `127.0.0.1`; os 51 testes de integração passam contra os containers |
| Imagens oficiais do Docker Hub | **Não testadas** (ver [Ambiente das capturas](#ambiente-das-capturas)) |

Resposta do proxy com a API parada:

```http
HTTP/1.1 503 Service Temporarily Unavailable
Content-Type: application/json; charset=utf-8
X-Request-Id: 282d3aa88909368f364ae109c15a601b
Retry-After: 5

{"erro":{"codigo":"SERVICO_INDISPONIVEL","mensagem":"API temporariamente indisponível. Tente novamente em instantes.","requestId":"282d3aa88909368f364ae109c15a601b"}}
```

## 4. Boas práticas e observabilidade

### Organização do código

```text
src/
  server.ts            processo da API
  worker.ts            processo do worker de notificações
  app.ts               raiz de composição: instancia e liga os módulos
  config/env.ts        configuração validada na subida
  modules/
    identidade/        *.module.ts, *.controller.ts, *.service.ts, *.repository.ts, dto/
    profissionais/     *.module.ts, *.controller.ts, *.service.ts, *.repository.ts, dto/
    agendamentos/      *.module.ts, *.controller.ts, *.service.ts, *.repository.ts, dto/, domain/, portas.ts, eventos.ts
    notificacoes/      *.service.ts, notificador.ts
    saude/             rotas de health check
  shared/              cache, database, errors, events, http, logger, metrics, resilience, security
```

| Papel | Responsabilidade | Exemplo |
|---|---|---|
| Módulo | Monta controller, service e repositório e expõe o router | [`agendamentos.module.ts`](../../src/modules/agendamentos/agendamentos.module.ts) |
| DTO | Formato e validação da entrada (Zod) e formato da saída | [`agendamento.dto.ts`](../../src/modules/agendamentos/dto/agendamento.dto.ts) |
| Controller | Valida com o DTO, chama o service e monta a resposta HTTP. Sem regra de negócio | [`agendamentos.controller.ts`](../../src/modules/agendamentos/agendamentos.controller.ts) |
| Service | Caso de uso: regra, banco, cache e eventos, nessa ordem | [`agendamentos.service.ts`](../../src/modules/agendamentos/agendamentos.service.ts) |
| Repositório | Único lugar com SQL do módulo | [`agendamentos.repository.ts`](../../src/modules/agendamentos/agendamentos.repository.ts) |
| Domínio | Entidade e Value Objects com as invariantes | [`domain/agendamento.ts`](../../src/modules/agendamentos/domain/agendamento.ts) |

O lint recusa `import` direto entre módulos ([`eslint.config.mjs`](../../eslint.config.mjs)).

### Logs claros para identificar fluxos

- JSON estruturado, com `servico`, `modulo`, `requestId` e mensagem fixa
  ([`logger.ts`](../../src/shared/logger/logger.ts)).
- O mesmo `requestId` do Nginx ao worker, como mostrado no item 2.
- Senha e token nunca aparecem; o e-mail aparece mascarado.
- Detalhes em [observabilidade](../arquitetura/observabilidade.md).
- Métricas da execução: [`logs/07-metricas.txt`](logs/07-metricas.txt).

### Tratamento de erros

- Classes de erro com status HTTP e código estável ([`app-error.ts`](../../src/shared/errors/app-error.ts)).
- Um único tratador converte qualquer erro no mesmo formato de resposta
  ([`tratador-de-erros.ts`](../../src/shared/http/tratador-de-erros.ts)). Erro esperado (4xx)
  sai em nível `warn`; erro inesperado (5xx) sai em nível `error` com stack trace, e o cliente
  recebe só uma mensagem genérica e o `requestId`.
- Erros do banco viram erros de negócio no repositório: sobreposição de horário e registro
  duplicado respondem `409`.

| Situação | Status | `codigo` |
|---|---|---|
| Entrada fora do DTO | 400 | `VALIDACAO`, com a lista de campos |
| JSON malformado | 400 | `JSON_INVALIDO` |
| Sem token ou token inválido | 401 | `NAO_AUTENTICADO` |
| Papel sem permissão | 403 | `ACESSO_NEGADO` |
| Recurso inexistente ou de outro paciente | 404 | `NAO_ENCONTRADO` |
| Horário ocupado, duplicidade ou alteração concorrente | 409 | `CONFLITO` |
| Regra do domínio violada | 422 | `REGRA_DE_NEGOCIO` |
| Limite de requisições (Nginx) | 429 | `MUITAS_REQUISICOES` |
| Erro inesperado | 500 | `ERRO_INTERNO` |
| API fora (Nginx) | 503 | `SERVICO_INDISPONIVEL` |

Exemplo real de resposta de validação:

```json
{"erro":{"codigo":"VALIDACAO","mensagem":"Dados inválidos.","detalhes":[{"campo":"nome","mensagem":"Informe o nome completo (mínimo de 3 caracteres)."},{"campo":"email","mensagem":"E-mail inválido."},{"campo":"senha","mensagem":"A senha precisa ter pelo menos 8 caracteres."}],"requestId":"39241355-a0f9-4900-83be-90ac7ec47d14"}}
```

### Resiliência observada: Redis fora do ar

Com o Redis derrubado durante a execução
([`logs/05-redis-fora-do-ar.log`](logs/05-redis-fora-do-ar.log)):

| Momento | Observado |
|---|---|
| Antes da falha | `X-Cache: MISS` e depois `HIT` |
| Redis fora | 7 leituras seguidas com `200` e `X-Cache: BYPASS`, em 2 a 3 ms cada |
| Readiness | `200` com `"status":"degradado"` e `"redis":"indisponivel"` |
| Escrita | `POST /agendamentos` respondeu `201`; a API registrou `falha ao publicar evento` |
| Circuit breaker | `FECHADO` para `ABERTO` na quinta falha; teste em `MEIO_ABERTO` falhou e voltou a `ABERTO` |
| Redis de volta | `MEIO_ABERTO` para `FECHADO`; leituras `MISS` e depois `HIT`; readiness `ok` |
| Worker | Refez a assinatura sozinho (`PUBSUB NUMPAT` = 1) e recebeu o evento seguinte |

## Testes

| Suíte | Comando | Quantidade | Depende de |
|---|---|---|---|
| Unitários | `npm test` | 75 | Nada: banco, Redis e relógio são substituídos por dublês |
| Integração | `npm run test:integration` | 51 | PostgreSQL e Redis reais |
| Lint e tipos | `npm run lint`, `npm run typecheck` | | |
| OpenAPI | `npm run openapi:lint` | | Acesso ao registro npm |

Os testes de integração incluem a verificação de contrato: cada uma das 19 operações do
[`openapi.yaml`](../api/openapi.yaml) precisa ser atendida por uma rota real da API.
