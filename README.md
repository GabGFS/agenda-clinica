# Agenda Clínica

API de agendamento de consultas de uma clínica: cadastro de profissionais e grades de
atendimento, consulta de horários livres, ciclo de vida do agendamento e aviso ao paciente.

Projeto integrador das disciplinas **Arquitetura de Software**, **Back-end Avançado** e
**Tech Forge**.

| | |
|---|---|
| **Nome completo** | Gabrielle Gobira Felsky Soratto |
| **Link do GitHub** | https://github.com/GabGFS |
| **Link do site** | Não há site publicado. O sistema roda localmente com Docker Compose, em `http://localhost:8080` |
| **Versão** | 0.1.0 ([changelog](CHANGELOG.md)) |

## Sumário

- [Arquitetura](#arquitetura)
- [Como executar](#como-executar)
- [Demonstração](#demonstração)
- [Mapa da rubrica](#mapa-da-rubrica)
- [Testes](#testes)
- [Estrutura do repositório](#estrutura-do-repositório)
- [Limites conhecidos](#limites-conhecidos)

## Arquitetura

A API é um monólito modular hexagonal: um processo só, dividido em módulos por bounded context,
cada um com o domínio no centro e portas e adaptadores para o banco, o cache e a web.

![Diagrama de containers](docs/arquitetura/diagramas/c4-containers.png)

| Componente | Tecnologia | Papel |
|---|---|---|
| Proxy reverso | Nginx 1.28 | Único ponto de entrada: roteamento, limite de requisições, timeouts e id de rastreamento |
| API | Node.js 22, Express 5, TypeScript | Monólito modular hexagonal com os módulos de identidade, profissionais e agendamentos |
| Worker | Node.js 22, TypeScript | Assina os eventos de agendamento e notifica o paciente |
| Banco de dados | PostgreSQL 16 | Fonte de verdade; impede agendamentos sobrepostos |
| Cache e mensageria | Redis 7 | Cache-aside com TTL e canais Pub/Sub |

Decisões e justificativas: [diagramas C4](docs/arquitetura/c4.md) e
[ADRs](docs/arquitetura/adr/README.md).

## Como executar

Pré-requisitos: Docker com Docker Compose.

```bash
cp .env.example .env
docker compose up -d --build
docker compose ps          # aguarde os cinco serviços ficarem "healthy"
```

| Endereço | O que é |
|---|---|
| http://localhost:8080 | Entrada pelo Nginx. A raiz abre a documentação interativa |
| http://localhost:8080/api/docs/ | Swagger UI, gerado a partir de [`docs/api/openapi.yaml`](docs/api/openapi.yaml) |
| http://localhost:8080/api/v1/health/ready | Readiness da API |

Com os valores do `.env.example`, a subida cria:

- um administrador: `admin@agendaclinica.local`, senha `Admin@12345`;
- dois profissionais fictícios, com grade de atendimento.

Esses valores servem só para execução local. Em qualquer ambiente exposto, troque
`JWT_SECRET`, `POSTGRES_PASSWORD` e `ADMIN_PASSWORD`.

```bash
docker compose logs -f api worker     # acompanhar os logs
docker compose down                   # parar (acrescente -v para apagar os dados)
```

## Demonstração

Com o sistema no ar e Node.js 22 instalado:

```bash
node scripts/demo.mjs
```

O roteiro percorre 20 passos e confere cada resposta: cache `MISS` e `HIT`, invalidação depois
de um update, agendamento, horário duplicado recusado, confirmação, remarcação, cancelamento e
os erros `400`, `401` e `403`. Ao final, imprime os comandos para localizar cada evento nos
logs da API e do worker.

Saída de uma execução e demais evidências:
[docs/backend/evidencias.md](docs/backend/evidencias.md).

## Mapa da rubrica

Onde está cada item avaliado.

### Arquitetura de Software

| Critério | Entrega | Onde está |
|---|---|---|
| **Documentação arquitetural** | Diagramas C4 de contexto e de containers | [docs/arquitetura/c4.md](docs/arquitetura/c4.md) |
| | Registro de ADRs com as decisões principais | [docs/arquitetura/adr/](docs/arquitetura/adr/README.md), com o [ADR 0001: monólito modular hexagonal](docs/arquitetura/adr/0001-monolito-modular.md) |
| | Quality Scenarios | [docs/arquitetura/quality-scenarios.md](docs/arquitetura/quality-scenarios.md) |
| **Estilos arquiteturais e DDD** | Context map, com domínios e subdomínios | [docs/arquitetura/ddd/context-map.md](docs/arquitetura/ddd/context-map.md) |
| | Bounded contexts do projeto | [docs/arquitetura/ddd/bounded-contexts.md](docs/arquitetura/ddd/bounded-contexts.md) |
| | Entities, Value Objects e Aggregates | [docs/arquitetura/ddd/modelo-tatico-agendamento.md](docs/arquitetura/ddd/modelo-tatico-agendamento.md) e o código em [src/modules/agendamentos/domain/](src/modules/agendamentos/domain/) |
| **Integração, APIs e dados** | Arquivo OpenAPI com os endpoints | [docs/api/openapi.yaml](docs/api/openapi.yaml), servido em `/api/docs/` |
| | ADR da escolha do banco de dados | [ADR 0002: PostgreSQL](docs/arquitetura/adr/0002-banco-de-dados-postgresql.md) |
| **Atributos de qualidade, resiliência e observabilidade** | SLOs e SLIs | [docs/arquitetura/slo-sli.md](docs/arquitetura/slo-sli.md) |
| | Estratégias de resiliência aplicadas | [docs/arquitetura/resiliencia.md](docs/arquitetura/resiliencia.md) |
| | Plano de observabilidade | [docs/arquitetura/observabilidade.md](docs/arquitetura/observabilidade.md) |
| **Entrega contínua** | Pipeline de CI/CD | [.github/workflows/ci-cd.yml](.github/workflows/ci-cd.yml) |
| | Estratégia de deploy | [docs/entrega-continua/estrategia-de-deploy.md](docs/entrega-continua/estrategia-de-deploy.md), [ADR 0006](docs/arquitetura/adr/0006-estrategia-de-deploy.md) e [scripts/deploy.sh](scripts/deploy.sh) |
| | Runbook de incidentes | [docs/entrega-continua/runbook-incidentes.md](docs/entrega-continua/runbook-incidentes.md) |

### Back-end Avançado

| Critério | Onde está no código | Evidência |
|---|---|---|
| **Cache distribuído com Redis:** cache-aside, TTL e invalidação em updates | [src/shared/cache/](src/shared/cache/), usado em [profissionais.service.ts](src/modules/profissionais/profissionais.service.ts), [disponibilidade.service.ts](src/modules/agendamentos/disponibilidade.service.ts) e [agendamentos.service.ts](src/modules/agendamentos/agendamentos.service.ts) | [Evidências, item 1](docs/backend/evidencias.md#1-cache-distribuído-com-redis) |
| **Mensageria e assinatura de eventos:** Redis Pub/Sub e logs da circulação | [src/shared/events/](src/shared/events/), [src/worker.ts](src/worker.ts) e [src/modules/notificacoes/](src/modules/notificacoes/) | [Evidências, item 2](docs/backend/evidencias.md#2-mensageria-e-assinatura-de-eventos) |
| **Docker Compose e Nginx como proxy reverso** | [docker-compose.yml](docker-compose.yml), [nginx/default.conf](nginx/default.conf) e [Dockerfile](Dockerfile) | [Evidências, item 3](docs/backend/evidencias.md#3-docker-compose-e-nginx-como-proxy-reverso) |
| **Boas práticas e observabilidade:** módulos, DTOs, services e controllers; logs; tratamento de erros | [src/modules/](src/modules/), [src/shared/logger/](src/shared/logger/) e [src/shared/http/tratador-de-erros.ts](src/shared/http/tratador-de-erros.ts) | [Evidências, item 4](docs/backend/evidencias.md#4-boas-práticas-e-observabilidade) |

### Tech Forge

| Critério | Entrega | Onde está |
|---|---|---|
| **Gestão do trabalho e progresso via Jira** | Board Kanban no Jira com os 50 itens do backlog importados e ligados aos épicos. As versões ainda não foram cadastradas no Jira | [docs/tech-forge/jira/](docs/tech-forge/jira/README.md) |
| **Análise do contexto com Cynefin e escolha da abordagem** | Classificação, justificativa e abordagem híbrida | [docs/tech-forge/cynefin.md](docs/tech-forge/cynefin.md) |
| **Planejamento e condução do ciclo de vida** | PM Canvas, fases do ciclo de vida, papéis e fluxo Kanban | [docs/tech-forge/ciclo-de-vida.md](docs/tech-forge/ciclo-de-vida.md) |
| | Product Backlog com user stories e critérios de aceite | [docs/tech-forge/product-backlog.md](docs/tech-forge/product-backlog.md) |
| | Padrão e plano de versões parciais | [docs/tech-forge/versionamento.md](docs/tech-forge/versionamento.md) e [CHANGELOG.md](CHANGELOG.md) |

## Testes

```bash
npm ci
npm run lint
npm run typecheck
npm test                       # 75 testes unitários, sem banco nem Redis
```

Os testes de integração usam PostgreSQL e Redis reais. Eles apagam o banco em que rodam e, por
segurança, só aceitam um banco com nome terminado em `_teste`.

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres redis
docker compose exec postgres createdb -U agenda agenda_teste      # só na primeira vez
npm run test:integration       # 51 testes, incluindo o contrato com o OpenAPI
```

Para rodar a API fora do Docker, com o banco e o Redis da sobreposição de desenvolvimento:

```bash
export DATABASE_URL=postgres://agenda:agenda_dev@localhost:5432/agenda
export REDIS_URL=redis://localhost:6379
export JWT_SECRET=somente-desenvolvimento-troque-este-segredo-0123456789
export ADMIN_EMAIL=admin@agendaclinica.local ADMIN_PASSWORD=Admin@12345 SEED_DEMO=true
npm run dev                    # API em http://localhost:3000
npm run dev:worker             # em outro terminal
```

No GitHub, o [pipeline](.github/workflows/ci-cd.yml) roda lint, tipos, build, testes unitários,
validação do OpenAPI e testes de integração a cada push em `main` e a cada pull request.

## Estrutura do repositório

```text
docker-compose.yml            orquestração: nginx, api, worker, postgres, redis
docker-compose.dev.yml        sobreposição que publica banco e Redis para desenvolvimento
Dockerfile                    imagem da API e do worker
nginx/default.conf            proxy reverso
migrations/                   esquema do banco em SQL
src/
  server.ts                   processo da API
  worker.ts                   processo do worker de notificações
  app.ts                      raiz de composição dos módulos
  config/                     configuração validada na subida
  modules/
    identidade/               cadastro, login e perfil
    profissionais/            profissionais e grades
    agendamentos/             disponibilidade e agendamentos (núcleo do domínio)
    notificacoes/             consumidor dos eventos
    saude/                    health checks
  shared/                     cache, banco, erros, eventos, http, logger, métricas, resiliência, segurança
tests/
  unit/                       regras de domínio, services, cache, eventos e resiliência
  integration/                API completa, resiliência e contrato com o OpenAPI
scripts/
  demo.mjs                    roteiro de demonstração
  deploy.sh                   deploy com rollback automático
docs/
  arquitetura/                C4, ADRs, DDD, quality scenarios, SLOs, resiliência, observabilidade
  api/                        OpenAPI
  backend/                    evidências e logs capturados
  entrega-continua/           estratégia de deploy e runbook
  tech-forge/                 Cynefin, ciclo de vida, backlog, versões e Jira
.github/workflows/ci-cd.yml   pipeline
```

## Limites conhecidos

- O envio de notificações é simulado: o worker registra em log o que seria enviado.
- Os eventos são entregues no máximo uma vez. Um evento publicado com o worker fora se perde
  ([ADR 0004](docs/arquitetura/adr/0004-eventos-com-redis-pubsub.md)).
- A configuração entregue atende em HTTP. HTTPS, coleta de métricas e backup automatizado estão
  no backlog da versão 1.0.0.
- O contexto de Pagamentos está mapeado no domínio, mas não implementado.
- O estágio de deploy do pipeline é um esqueleto e depende de um servidor e de segredos
  ([estratégia de deploy](docs/entrega-continua/estrategia-de-deploy.md)).
