# Quality Scenarios

Cada cenário descreve um atributo de qualidade de forma verificável, em seis partes: quem ou o
que provoca (fonte), o que acontece (estímulo), em que condição (ambiente), em que parte do
sistema (artefato), o que o sistema faz (resposta) e como se mede (medida da resposta).

A coluna "Situação" separa o que já é **verificado por teste automatizado** do que é
**objetivo a medir em produção**, com as métricas descritas em [SLOs e SLIs](slo-sli.md).

## Resumo

| Id | Atributo | Cenário | Medida | Situação |
|---|---|---|---|---|
| QS-01 | Desempenho | Consulta de disponibilidade | 95% das respostas em até 300 ms | Objetivo a medir |
| QS-02 | Desempenho | Criação de agendamento | 95% das respostas em até 800 ms | Objetivo a medir |
| QS-03 | Disponibilidade | Redis fora do ar | Nenhuma requisição falha por causa do cache | Verificado por teste |
| QS-04 | Disponibilidade | Processo da API cai | Serviço volta em até 60 s, sem intervenção | Objetivo a medir |
| QS-05 | Confiabilidade | Dois pedidos simultâneos para o mesmo horário | Exatamente um agendamento gravado | Verificado por teste |
| QS-06 | Segurança | Acesso sem permissão | 100% das tentativas recusadas | Verificado por teste |
| QS-07 | Modificabilidade | Trocar o envio simulado por um provedor real | Mudança restrita a 2 arquivos | Verificável por inspeção |
| QS-08 | Observabilidade | Investigar uma requisição pelo id | 100% dos logs da requisição com o mesmo `requestId` | Verificado por execução |

## QS-01: Desempenho da consulta de disponibilidade

| Parte | Descrição |
|---|---|
| Fonte | Paciente |
| Estímulo | Consulta os horários livres de um profissional em um dia |
| Ambiente | Operação normal, até 30 requisições por segundo por IP |
| Artefato | API e Redis |
| Resposta | Devolve os horários livres; do cache quando a chave existe, do banco quando não existe |
| Medida | 95% das respostas em até 300 ms, medidas no Nginx. Taxa de acerto do cache de pelo menos 70% |

**Como a arquitetura atende:** cache-aside com TTL de 60 s e invalidação a cada agendamento
([ADR 0003](adr/0003-cache-aside-com-redis.md)); índice por profissional e início no banco;
conexões reaproveitadas entre Nginx e API.

**Como verificar:** histograma `http_requisicao_duracao_segundos` filtrado pela rota e contador
`cache_operacoes_total`.

## QS-02: Desempenho da criação de agendamento

| Parte | Descrição |
|---|---|
| Fonte | Paciente |
| Estímulo | Envia o pedido de agendamento |
| Ambiente | Operação normal |
| Artefato | API, PostgreSQL e Redis |
| Resposta | Valida as regras, grava, invalida o cache do dia, publica o evento e responde `201` |
| Medida | 95% das respostas em até 800 ms. A notificação não entra nesse tempo |

**Como a arquitetura atende:** a notificação é assíncrona
([ADR 0004](adr/0004-eventos-com-redis-pubsub.md)); as chamadas ao Redis têm timeout de 500 ms
e não bloqueiam a resposta além disso.

**Como verificar:** histograma `http_requisicao_duracao_segundos` com `rota="/api/v1/agendamentos/"`
e `metodo="POST"`.

## QS-03: Disponibilidade com o Redis fora do ar

| Parte | Descrição |
|---|---|
| Fonte | Falha de infraestrutura |
| Estímulo | O Redis para de responder |
| Ambiente | Operação normal |
| Artefato | API |
| Resposta | Leituras e escritas continuam, direto do PostgreSQL (`X-Cache: BYPASS`). O readiness passa a `degradado`. O circuit breaker abre depois de 5 falhas |
| Medida | Nenhuma requisição falha por causa do cache. Com o circuito aberto, a requisição não espera pelo Redis. O cache volta sozinho em até 10 s depois que o Redis retorna |

**Como a arquitetura atende:** cache opcional (fail open), timeout por comando, fila offline do
cliente Redis desligada e circuit breaker ([resiliência](resiliencia.md)).

**Como verificar:** [`tests/integration/resiliencia.test.ts`](../../tests/integration/resiliencia.test.ts)
sobe a API apontando para um Redis inexistente e confere leituras, escritas, readiness e a
abertura do circuito.

**Limite conhecido:** nesse período os eventos não são publicados e as notificações se perdem.

## QS-04: Disponibilidade quando a API cai

| Parte | Descrição |
|---|---|
| Fonte | Defeito de software ou falta de memória |
| Estímulo | O processo da API termina de forma inesperada |
| Ambiente | Produção, uma instância |
| Artefato | Container da API e Nginx |
| Resposta | O Docker reinicia o container. Enquanto isso o Nginx responde `503` em JSON com `Retry-After: 5` |
| Medida | Serviço restabelecido em até 60 s, sem intervenção manual |

**Como a arquitetura atende:** `restart: unless-stopped`, health check de readiness e
`error_page` no Nginx ([ADR 0005](adr/0005-nginx-como-proxy-reverso.md)).

**Como verificar:** `docker compose kill api` e acompanhar `docker compose ps` e as respostas
em `http://localhost:8080/api/v1/health`.

## QS-05: Dois pedidos simultâneos para o mesmo horário

| Parte | Descrição |
|---|---|
| Fonte | Dois pacientes |
| Estímulo | Pedem o mesmo horário do mesmo profissional no mesmo instante |
| Ambiente | Qualquer carga |
| Artefato | API e PostgreSQL |
| Resposta | Um pedido é gravado e recebe `201`. O outro recebe `409 Conflito` |
| Medida | Exatamente um agendamento ativo por profissional e período, sempre |

**Como a arquitetura atende:** restrição `EXCLUDE` no PostgreSQL
([ADR 0002](adr/0002-banco-de-dados-postgresql.md)).

**Como verificar:** o teste "duas requisições simultâneas para o mesmo horário" em
[`tests/integration/api.test.ts`](../../tests/integration/api.test.ts) dispara os dois pedidos
em paralelo e conta as linhas gravadas.

## QS-06: Acesso sem permissão

| Parte | Descrição |
|---|---|
| Fonte | Usuário não autenticado, paciente autenticado ou script automatizado |
| Estímulo | Chama rota protegida sem token; tenta ler ou alterar agendamento de outro paciente; tenta rota de administrador; repete tentativas de login |
| Ambiente | Operação normal |
| Artefato | Nginx e API |
| Resposta | `401` sem token válido; `404` para agendamento de outro paciente; `403` em rota de administrador; `429` acima de 20 logins por minuto por IP |
| Medida | 100% das tentativas recusadas, sem revelar se o recurso ou o e-mail existe |

**Como a arquitetura atende:** JWT com expiração, autorização por papel, verificação de dono no
service, mesma mensagem para e-mail inexistente e senha errada, senha com hash bcrypt, limite
de requisições no Nginx e validação de toda entrada por DTO.

**Como verificar:** testes de integração das seções "identidade e tratamento de erros" e
"paciente não confirma (403) nem alcança agendamento de outro paciente (404)".

## QS-07: Trocar o envio simulado por um provedor de e-mail real

| Parte | Descrição |
|---|---|
| Fonte | Desenvolvedora |
| Estímulo | Precisa enviar as notificações por um provedor de e-mail real |
| Ambiente | Tempo de desenvolvimento |
| Artefato | Módulo de notificações |
| Resposta | Cria uma classe que implementa a interface `Notificador` e a instancia no worker |
| Medida | Mudança restrita a 1 arquivo novo e 1 linha em `src/worker.ts`. Nenhum outro módulo é alterado e os testes existentes continuam passando |

**Como a arquitetura atende:** o envio está atrás de uma interface
([`notificador.ts`](../../src/modules/notificacoes/notificador.ts)) e o módulo só depende do
contrato de eventos ([ADR 0001](adr/0001-monolito-modular.md)).

## QS-08: Investigar uma requisição pelo id

| Parte | Descrição |
|---|---|
| Fonte | Quem opera o sistema |
| Estímulo | Um paciente relata um erro e informa o `requestId` que veio na resposta |
| Ambiente | Produção |
| Artefato | Logs do Nginx, da API e do worker |
| Resposta | Uma busca pelo id traz a requisição no proxy, o que a API fez (cache, banco, evento) e o que o worker fez com o evento |
| Medida | 100% das linhas de log de uma requisição levam o mesmo `requestId`, nos três componentes |

**Como a arquitetura atende:** o Nginx gera o id, a API o propaga por contexto assíncrono para
todo log e para o `correlationId` do evento, e o worker processa o evento com o mesmo id
([observabilidade](observabilidade.md)).

**Como verificar:** [evidências do back-end](../backend/evidencias.md), seção de logs.
