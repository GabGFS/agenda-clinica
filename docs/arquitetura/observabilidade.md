# Plano de observabilidade

Define o que o sistema registra e mede, e como isso responde a três perguntas: o serviço está
saudável, onde está o problema e o que aconteceu com uma requisição específica.

| Pilar | Situação no repositório |
|---|---|
| Logs estruturados | Implementado: Nginx, API e worker escrevem JSON na saída padrão |
| Correlação por id | Implementado: o mesmo `requestId` do proxy ao worker |
| Métricas | Implementado: API e worker expõem `/metrics` no formato Prometheus |
| Health checks | Implementado: liveness e readiness |
| Coleta, painéis e alertas | **Plano:** Prometheus, Grafana e um agregador de logs não fazem parte do Docker Compose entregue |
| Tracing distribuído | **Plano:** OpenTelemetry, quando houver mais de um serviço síncrono |

## Logs a coletar

### Formato

Uma linha JSON por evento, na saída padrão do container (`docker compose logs`).
Implementação: [`src/shared/logger/logger.ts`](../../src/shared/logger/logger.ts).

| Campo | Significado |
|---|---|
| `time` | Instante em ISO 8601 (UTC) |
| `level` | `info`, `warn`, `error` ou `debug` |
| `servico` | `nginx`, `api` ou `worker` |
| `modulo` | Parte do código: `identidade`, `profissionais`, `agendamentos`, `cache`, `eventos`, `notificacoes` |
| `requestId` | Id da requisição. Presente em todo log emitido durante o atendimento e durante o consumo do evento que ela gerou |
| `msg` | Descrição curta e fixa do que aconteceu |
| demais campos | Dados do evento: `agendamentoId`, `chave`, `tipo`, `status`, `duracaoMs` |

### O que é registrado

| Evento | Nível | Componente | Campos principais |
|---|---|---|---|
| Requisição atendida | `info` (2xx, 3xx), `warn` (4xx), `error` (5xx) | API | método, URL, status, duração |
| Log de acesso do proxy | sem nível | Nginx | método, URL, status, tempo total, tempo da API, `X-Cache`, IP |
| Requisição recusada por regra ou validação | `warn` | API | `codigo`, `status`, `motivo` |
| Erro inesperado | `error` | API | `codigo`, stack trace |
| Fato de negócio: paciente registrado, login, profissional criado ou alterado, agendamento criado, confirmado, remarcado, cancelado, concluído | `info` | API | ids envolvidos |
| `cache hit`, `cache miss`, `cache gravado com TTL`, `cache invalidado` | `info` | API | `chave`, `recurso`, `ttlSegundos`, `motivo` |
| Falha no cache | `warn` | API | `operacao`, `motivo` |
| Mudança de estado do circuit breaker | `warn` | API | `de`, `para` |
| `evento publicado` | `info` | API | `canal`, `eventoId`, `tipo`, `correlationId`, `assinantes` |
| Evento publicado sem assinantes; falha ao publicar | `warn`; `error` | API | `canal`, `eventoId` |
| `evento recebido`, `evento processado` | `info` | Worker | `canal`, `eventoId`, `correlationId`, `latenciaMs` |
| Notificação enviada; falha e nova tentativa | `info`; `warn` | Worker | destinatário mascarado, `tentativa` |
| Subida e encerramento; migração aplicada; conexão com o Redis | `info` | API e worker | `versao`, `porta` |

### O que nunca é registrado

- Senhas e tokens: os campos `senha` e o cabeçalho `Authorization` são removidos pelo logger.
- E-mail completo do paciente: nos logs do worker ele aparece mascarado (`a***@dominio`).
- Corpo das requisições.

### Rastrear uma requisição

1. O Nginx gera o id (`$request_id`), registra no log de acesso e envia em `X-Request-Id`.
2. A API usa esse id em todos os logs da requisição, por contexto assíncrono
   ([`contexto-requisicao.ts`](../../src/shared/http/contexto-requisicao.ts)), e o devolve na
   resposta e no corpo dos erros.
3. O evento publicado leva o id em `correlationId`.
4. O worker processa o evento dentro de um contexto com o mesmo id.

```bash
docker compose logs nginx api worker | grep <requestId>
```

Um exemplo real está em [evidências do back-end](../backend/evidencias.md).

## Métricas a coletar

Implementação: [`src/shared/metrics/metricas.ts`](../../src/shared/metrics/metricas.ts).
Endereços: `api:3000/metrics` e `worker:3001/metrics`, acessíveis só pela rede interna.

| Métrica | Tipo | Rótulos | Responde a |
|---|---|---|---|
| `http_requisicao_duracao_segundos` | Histograma | `metodo`, `rota`, `status` | Quantas requisições, quantas com erro e quanto demoram. Base dos SLOs 1, 2 e 3 |
| `cache_operacoes_total` | Contador | `recurso`, `resultado` (`hit`, `miss`, `gravado`, `invalidado`, `bypass`, `erro`) | O cache está funcionando e ajudando? |
| `circuit_breaker_estado` | Medidor | `nome` | O Redis está sendo evitado? (0 fechado, 1 meio aberto, 2 aberto) |
| `eventos_publicados_total` | Contador | `tipo`, `resultado` | Os eventos estão saindo? |
| `eventos_consumidos_total` | Contador | `tipo`, `resultado` | Os eventos estão chegando e sendo processados? Base do SLO 5 |
| `evento_latencia_entrega_segundos` | Histograma | `tipo` | Quanto tempo entre publicar e receber |
| `process_*`, `nodejs_*` | Padrão | | CPU, memória, atraso do event loop, coletor de lixo |

O rótulo `rota` usa o padrão da rota (`/api/v1/agendamentos/:id`), não a URL, para o número de
séries não crescer com os ids.

Métricas de infraestrutura a coletar com exportadores próprios: conexões e consultas lentas do
PostgreSQL; memória usada, chaves expiradas e clientes conectados do Redis; uso de CPU, memória
e disco do servidor.

## Health checks

| Rota | Uso |
|---|---|
| `GET /health` e `GET /health/ready` na API | Health check do container e monitoramento externo (`/api/v1/health/ready` pelo Nginx) |
| `GET /health` no worker | Health check do container |
| `GET /healthz` no Nginx | Health check do container |

## Alertas

A acrescentar quando a coleta estiver montada. Cada alerta aponta para um passo do
[runbook de incidentes](../entrega-continua/runbook-incidentes.md).

| Alerta | Condição | Severidade |
|---|---|---|
| API indisponível | Readiness externo falhando por 2 minutos | Crítica |
| Taxa de erro alta | Mais de 5% de respostas `5xx` em 5 minutos | Crítica |
| Consumo acelerado do orçamento de erro | Projeção de esgotar o orçamento de 30 dias em menos de 3 dias | Alta |
| Latência de leitura alta | Menos de 95% das consultas em até 300 ms, por 15 minutos | Média |
| Redis sendo evitado | `circuit_breaker_estado` igual a 2 por mais de 5 minutos | Alta |
| Eventos sem consumidor | `evento publicado sem nenhum assinante conectado` nos logs, ou worker não saudável por 2 minutos | Alta |
| Falha de notificação | `eventos_consumidos_total{resultado="erro"}` crescendo por 10 minutos | Média |
| Disco do banco | Menos de 20% livre | Alta |

## Painéis

Um painel por pergunta:

1. **Saúde do serviço:** requisições por segundo, taxa de erro e latência (p50, p95, p99) por
   rota, saldo do orçamento de erro.
2. **Cache:** taxa de acerto por recurso, invalidações por minuto, erros e estado do circuit breaker.
3. **Eventos:** publicados e consumidos por tipo, falhas e latência de entrega.
4. **Recursos:** CPU, memória e event loop da API e do worker; conexões do PostgreSQL; memória do Redis.

## Ferramentas previstas

| Necessidade | Ferramenta | Como se liga ao que já existe |
|---|---|---|
| Coleta de métricas e alertas | Prometheus e Alertmanager | Lê `/metrics` da API e do worker na rede interna |
| Painéis | Grafana | Usa o Prometheus como fonte |
| Agregação de logs | Loki com Promtail, ou equivalente | Lê a saída padrão dos containers; os logs já estão em JSON |
| Monitoramento externo | Verificação periódica de `/api/v1/health/ready` | Rota já publicada pelo Nginx |
