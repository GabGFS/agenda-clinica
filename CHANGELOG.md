# Changelog

Todas as mudanças relevantes do projeto são registradas aqui.

O formato segue o [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e o projeto usa
[versionamento semântico](docs/tech-forge/versionamento.md).

## [Não lançado]

Nada ainda.

## [0.1.0] - 2026-11-30

Primeira versão: MVP da Agenda Clínica.

### Adicionado

**Identidade e acesso**

- Cadastro de paciente, login com JWT e consulta do próprio perfil.
- Papéis `PACIENTE` e `ADMIN`, com administrador criado na primeira subida.

**Cadastro de profissionais**

- Cadastro, alteração e desativação de profissional.
- Grade semanal de atendimento, sem faixas sobrepostas no mesmo dia.

**Agendamento**

- Consulta de disponibilidade de um profissional em um dia.
- Criar, confirmar, remarcar, cancelar e concluir agendamento, com as regras de antecedência
  e de janela de agendamento.
- Restrição no PostgreSQL que impede agendamentos ativos sobrepostos para o mesmo profissional.
- Controle de concorrência otimista nas alterações.

**Cache e mensageria**

- Cache distribuído no Redis com cache-aside, TTL e invalidação em updates, na lista e no
  detalhe de profissionais e na disponibilidade.
- Eventos de agendamento publicados no Redis Pub/Sub e consumidos por um worker de notificações.
- Envio de notificação simulado, com novas tentativas.

**Plataforma**

- Docker Compose com Nginx, API, worker, PostgreSQL e Redis.
- Nginx como proxy reverso: roteamento, limite de requisições, timeouts e erros em JSON.
- Logs estruturados com o mesmo id de requisição no Nginx, na API e no worker.
- Métricas no formato Prometheus, liveness e readiness.
- Timeouts, novas tentativas com backoff e circuit breaker em volta do Redis.
- Tratamento centralizado de erros, com código estável.
- Pipeline de CI/CD e script de deploy com rollback automático.
- Testes unitários, de integração e de contrato com o OpenAPI. Roteiro de demonstração.

**Documentação**

- Diagramas C4, ADRs, Quality Scenarios, context map, bounded contexts e modelo tático.
- OpenAPI com documentação interativa em `/api/docs`.
- SLOs e SLIs, estratégias de resiliência, plano de observabilidade, estratégia de deploy e
  runbook de incidentes.
- Análise com Cynefin, PM Canvas, Product Backlog e padrão de versões.

### Corrigido

- Log de acesso da API mostrava a URL incompleta nas rotas dentro de routers (BUG-01).
- Checagem de tipos falhava no tipo do cliente Redis (BUG-02).
- Lint falhava no roteiro de demonstração (BUG-03).

### Limites conhecidos

- O envio de notificações é simulado e registrado em log.
- Eventos são entregues no máximo uma vez: um evento publicado com o worker fora se perde.
- Não há HTTPS na configuração entregue, nem coleta de métricas, nem backup automatizado.
- O contexto de Pagamentos está mapeado, mas não implementado.
