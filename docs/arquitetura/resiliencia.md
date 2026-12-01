# Estratégias de resiliência aplicadas

Todas as estratégias desta lista estão implementadas no código ou na configuração do
repositório. O que não foi implementado está na última seção.

## Resumo

| Estratégia | Onde é aplicada |
|---|---|
| Timeout | Nginx, servidor HTTP, PostgreSQL, Redis, health checks |
| Retry com backoff exponencial | Conexão com o PostgreSQL, reconexão ao Redis, envio de notificação, proxy |
| Circuit breaker | Em volta do Redis, no cache |
| Fallback e degradação | Cache fora: resposta sai do banco. Publicação falhou: a requisição segue |
| Fail fast | Configuração validada na subida; comandos Redis sem fila offline |
| Isolamento | Pool de conexões limitado; worker em processo separado; rede interna |
| Limite de requisições | Nginx, por IP |
| Health check e reinício automático | Docker Compose |
| Encerramento gracioso | API e worker |
| Controle de concorrência | Restrição no banco e versão otimista |

## Timeout

Nenhuma chamada a outro componente espera sem limite.

| Onde | Limite | Configuração |
|---|---|---|
| Nginx para a API: conexão | 3 s | `proxy_connect_timeout` em [`nginx/default.conf`](../../nginx/default.conf) |
| Nginx para a API: envio e leitura | 15 s | `proxy_send_timeout`, `proxy_read_timeout` |
| Servidor HTTP da API: requisição completa | 30 s | `requestTimeout` em [`src/server.ts`](../../src/server.ts) |
| Servidor HTTP da API: cabeçalhos | 15 s | `headersTimeout` |
| PostgreSQL: obter conexão do pool | 3 s | `connectionTimeoutMillis` em [`pool.ts`](../../src/shared/database/pool.ts) |
| PostgreSQL: execução da consulta | 5 s | `statement_timeout` (no servidor) e `query_timeout` de 6 s (no cliente) |
| Redis: conexão | 2 s | `connectTimeout` em [`redis.ts`](../../src/shared/cache/redis.ts) |
| Redis: cada comando de cache ou publicação | 500 ms | [`comTimeout`](../../src/shared/resilience/timeout.ts), variável `REDIS_COMMAND_TIMEOUT_MS` |
| Verificações do readiness | 1,5 s cada | [`saude.routes.ts`](../../src/modules/saude/saude.routes.ts) |

## Retry com backoff exponencial

Implementação: [`src/shared/resilience/retry.ts`](../../src/shared/resilience/retry.ts).

| Onde | Política |
|---|---|
| API esperando o PostgreSQL na subida | Até 8 tentativas, atraso de 0,5 s dobrando até 8 s |
| Reconexão ao Redis (API e worker) | Sem limite de tentativas, atraso de 100 ms dobrando até 5 s, com jitter |
| Envio de notificação no worker | 3 tentativas, atraso de 200 ms dobrando |
| Nginx para a API | Com mais de uma instância, tenta a próxima em erro de conexão ou timeout, no máximo 2 tentativas. `POST` e `PATCH` não são repetidos |
| Cliente da API | Respostas `503` e `429` trazem `Retry-After` |

Repetir a criação de um agendamento não duplica o registro: a segunda tentativa para o mesmo
horário recebe `409`.

## Circuit breaker

Implementação: [`src/shared/resilience/circuit-breaker.ts`](../../src/shared/resilience/circuit-breaker.ts),
aplicada pelo [`CacheService`](../../src/shared/cache/cache.service.ts).

| Estado | Comportamento |
|---|---|
| Fechado | Os comandos vão ao Redis. Falhas consecutivas são contadas |
| Aberto | Depois de **5 falhas seguidas**. Durante **10 s** nenhum comando é enviado: a leitura vai direto ao banco, sem pagar timeout |
| Meio aberto | Passados os 10 s, um único comando de teste é enviado. Sucesso fecha o circuito; falha abre de novo |

Cada mudança de estado é registrada em log e na métrica `circuit_breaker_estado`
(0 fechado, 1 meio aberto, 2 aberto).

Sem o circuit breaker, com o Redis fora, cada requisição esperaria o timeout antes de ir ao
banco. Com ele, só as cinco primeiras pagam esse custo.

## Fallback e degradação

| Falha | O que o sistema faz |
|---|---|
| Leitura do cache falha | Carrega do PostgreSQL e responde com `X-Cache: BYPASS` |
| Gravação no cache falha | Registra e responde normalmente. A próxima leitura tenta de novo |
| Invalidação falha | Registra. O dado antigo vive no máximo até o TTL (60 s ou 300 s) |
| Publicação de evento falha | Registra em nível `error` e conclui a requisição: o agendamento já está gravado |
| Redis fora | Readiness responde `200` com status `degradado`; a API continua recebendo tráfego |
| API fora | O Nginx responde `503` em JSON, no formato de erro da API, com `Retry-After: 5` |

## Fail fast

- A configuração de ambiente é validada na subida ([`env.ts`](../../src/config/env.ts)). Com
  variável obrigatória ausente ou inválida, o processo termina na hora com a lista do que está
  errado.
- O cliente Redis da API não enfileira comandos enquanto está desconectado: o comando falha
  imediatamente e o cache vira `BYPASS`.
- O PostgreSQL é obrigatório: sem ele a API não sobe e o readiness responde `503`.

## Isolamento

- O pool do PostgreSQL tem no máximo 10 conexões: um pico na API não esgota o banco.
- O worker é um processo separado. Um defeito no envio de notificações não afeta a API, e uma
  queda da API não derruba o worker.
- PostgreSQL e Redis ficam em rede interna, sem porta publicada.
- O corpo das requisições é limitado a 100 kB, no Nginx e na API.

## Limite de requisições

No Nginx, por IP: 30 req/s na API (rajada de 60) e 20 req/min no login (rajada de 10). O
excedente recebe `429` com `Retry-After`.

## Health check e reinício automático

Todos os serviços do [`docker-compose.yml`](../../docker-compose.yml) têm health check e
`restart: unless-stopped`. A ordem de subida respeita a saúde das dependências: a API espera
PostgreSQL e Redis; o Nginx espera a API.

| Rota | Tipo | Critério |
|---|---|---|
| `GET /health` | Liveness | O processo responde |
| `GET /health/ready` | Readiness | O PostgreSQL responde. Redis fora resulta em `degradado`, ainda `200` |
| `GET /health` no worker | Liveness | A conexão com o Redis está pronta |
| `GET /healthz` no Nginx | Liveness | O proxy responde |

## Encerramento gracioso

Ao receber `SIGTERM` ou `SIGINT`, a API para de aceitar conexões, termina as requisições em
andamento e fecha o pool do banco e a conexão com o Redis. Se isso levar mais de 10 s, o
processo sai à força. O `init: true` do Compose entrega o sinal corretamente ao processo.

## Controle de concorrência

- **Mesmo horário, pedidos simultâneos:** a restrição `EXCLUDE` do PostgreSQL aceita um e
  recusa o outro ([ADR 0002](adr/0002-banco-de-dados-postgresql.md)).
- **Mesma agenda, alterações simultâneas:** a coluna `versao` implementa concorrência
  otimista. Quem grava com a versão antiga recebe `409` e precisa ler de novo.
- **Migrações simultâneas:** um advisory lock impede duas instâncias de migrarem juntas.

## O que acontece quando cada componente falha

| Componente fora | Efeito para o usuário | Recuperação |
|---|---|---|
| Redis | Nenhum erro. Respostas mais lentas, sem cache. Notificações não são enviadas | Automática: o cliente reconecta e o circuito fecha |
| Worker | Nenhum erro na API. Notificações do período se perdem | Automática: o Docker reinicia e o worker assina de novo |
| PostgreSQL | API indisponível: readiness `503`, requisições com erro | Automática depois que o banco volta |
| API | `503` em JSON pelo Nginx | Automática: o Docker reinicia o container |
| Nginx | Sistema inacessível | Automática: o Docker reinicia o container |

## O que não está implementado

- **Entrega garantida de eventos.** O Pub/Sub entrega no máximo uma vez. A evolução prevista é
  outbox com Redis Streams ([ADR 0004](adr/0004-eventos-com-redis-pubsub.md)).
- **Redundância.** Há uma instância de cada componente. Nginx, PostgreSQL e Redis são pontos
  únicos de falha.
- **Proteção contra estouro de cache.** Várias leituras simultâneas em MISS recalculam o mesmo
  valor ([ADR 0003](adr/0003-cache-aside-com-redis.md)).
- **Backup automatizado do banco.** O procedimento manual está no
  [runbook](../entrega-continua/runbook-incidentes.md).
