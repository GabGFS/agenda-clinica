# Runbook de incidentes

O que fazer quando o sistema cai ou se comporta mal. Os comandos rodam no servidor, na pasta do
`docker-compose.yml` (`/opt/agenda-clinica` em produção; a raiz do repositório no ambiente
local). No ambiente local a porta é a 8080.

## 1. Primeiros cinco minutos

1. **Confirme.** O problema é real e atual?

   ```bash
   curl -i http://localhost:8080/healthz                 # o proxy responde?
   curl -s http://localhost:8080/api/v1/health/ready     # a API e as dependências respondem?
   docker compose ps                                     # algum serviço parado ou "unhealthy"?
   ```

2. **Classifique.**

   | Severidade | Situação | Ação |
   |---|---|---|
   | Crítica | Ninguém consegue agendar: proxy, API ou banco fora | Agir já e avisar a clínica |
   | Alta | Funciona com perda: Redis ou worker fora, erro em parte das requisições | Agir no mesmo dia |
   | Média | Lentidão, falha isolada | Registrar e tratar como item do backlog |

3. **Houve deploy há pouco?** Se sim, volte a versão antes de investigar: [seção 4](#4-rollback).

4. **Registre o horário de início** e o que foi observado. Vai para o relato do
   [pós-incidente](#6-depois-do-incidente).

## 2. Diagnóstico pelo sintoma

| Sintoma | Causa provável | Vá para |
|---|---|---|
| `curl` no `/healthz` não conecta | Nginx parado ou porta ocupada | [3.1](#31-nginx-fora) |
| Resposta `503` com `SERVICO_INDISPONIVEL` | API parada ou reiniciando | [3.2](#32-api-fora) |
| Readiness com `"postgres":"indisponivel"` | Banco parado, sem disco ou sem conexões | [3.3](#33-postgresql-fora) |
| Readiness com `"status":"degradado"` | Redis fora: a API funciona, sem cache e sem eventos | [3.4](#34-redis-fora) |
| Agendamentos funcionam, notificações não saem | Worker fora ou sem assinatura | [3.5](#35-worker-fora-ou-notificações-paradas) |
| Respostas `500` com `ERRO_INTERNO` | Defeito de software | [3.6](#36-erros-500) |
| Muitas respostas `429` | Limite de requisições do Nginx | [3.7](#37-muitas-respostas-429) |
| Respostas lentas | Banco lento ou cache ineficaz | [3.8](#38-lentidão) |
| Horário livre aparece como ocupado, ou o contrário | Cache desatualizado | [3.9](#39-dado-desatualizado-no-cache) |

Comandos úteis em qualquer caso:

```bash
docker compose logs --since 15m api | grep '"level":"error"'     # erros recentes da API
docker compose logs --since 15m api worker | grep <requestId>     # tudo sobre uma requisição
docker compose logs --since 15m nginx | grep '"status":5'         # respostas 5xx no proxy
```

## 3. Procedimentos

### 3.1 Nginx fora

```bash
docker compose ps nginx
docker compose logs --tail 50 nginx
docker compose exec nginx nginx -t        # a configuração está válida?
docker compose up -d nginx
```

- Erro `host not found in upstream "api"`: a API não está de pé. Resolva a API primeiro
  ([3.2](#32-api-fora)) e depois suba o Nginx.
- Erro de porta em uso: outro processo ocupa a porta de `HTTP_PORT`. Libere a porta ou troque
  o valor no `.env`.

### 3.2 API fora

```bash
docker compose ps api
docker compose logs --tail 100 api
```

| O que o log mostra | Ação |
|---|---|
| `Configuração de ambiente inválida` | Corrija a variável indicada no `.env` e rode `docker compose up -d api` |
| `PostgreSQL indisponível, nova tentativa agendada` | O problema é o banco: [3.3](#33-postgresql-fora) |
| Erro em `migração` | Volte para a versão anterior ([seção 4](#4-rollback)). Não edite o banco à mão |
| Container reiniciando em sequência, sem mensagem clara | `docker inspect <container> --format '{{.State.OOMKilled}}'`. Se `true`, faltou memória |
| Nada de errado e o container está "healthy" | O Nginx pode estar com o endereço antigo: `docker compose exec nginx nginx -s reload` |

Para forçar a recriação:

```bash
docker compose up -d --force-recreate api
docker compose exec nginx nginx -s reload
```

### 3.3 PostgreSQL fora

```bash
docker compose ps postgres
docker compose logs --tail 50 postgres
docker compose exec postgres sh -c 'pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
df -h                                      # disco do servidor
```

| Situação | Ação |
|---|---|
| Container parado | `docker compose up -d postgres`. A API reconecta sozinha |
| Disco cheio | Libere espaço (`docker system prune` remove imagens e containers sem uso) e suba o banco |
| `too many connections` | `docker compose restart api` devolve as conexões. Se repetir, investigue consultas presas |
| Dados corrompidos ou apagados | Restaure o último backup: [seção 5](#5-backup-e-restauração) |

Consultas presas:

```bash
docker compose exec postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "
  SELECT pid, now() - query_start AS duracao, state, left(query, 80) AS consulta
    FROM pg_stat_activity
   WHERE state <> '\''idle'\'' ORDER BY duracao DESC LIMIT 10;"'
```

### 3.4 Redis fora

O sistema continua atendendo: as respostas saem do banco (`X-Cache: BYPASS`). O que se perde
enquanto o Redis está fora são as notificações.

```bash
docker compose ps redis
docker compose logs --tail 50 redis
docker compose exec redis redis-cli ping
docker compose up -d redis
```

Depois que o Redis volta, nada precisa ser reiniciado: a API reconecta, o circuit breaker
fecha em até 10 s e o worker refaz a assinatura. Confirme:

```bash
curl -s http://localhost:8080/api/v1/health/ready      # "status":"ok"
docker compose exec redis redis-cli pubsub numpat      # 1 = worker assinando
```

Os agendamentos feitos durante a queda estão gravados, mas sem notificação. Liste-os para a
clínica avisar os pacientes:

```bash
docker compose logs --since 2h api | grep 'falha ao publicar evento'
```

### 3.5 Worker fora ou notificações paradas

```bash
docker compose ps worker
docker compose logs --tail 50 worker
docker compose exec redis redis-cli pubsub numpat      # 0 = ninguém assinando
docker compose up -d worker
```

- `evento publicado sem nenhum assinante conectado` nos logs da API confirma que o worker
  estava fora naquele momento. Esses eventos não são reentregues.
- `falha no envio da notificação` nos logs do worker indica problema no meio de envio.

### 3.6 Erros 500

```bash
docker compose logs --since 30m api | grep '"codigo":"ERRO_INTERNO"'
```

A linha traz o `requestId`, a rota e o stack trace. Se os erros começaram depois de um deploy,
faça o rollback ([seção 4](#4-rollback)) e abra um bug com o stack trace.

### 3.7 Muitas respostas 429

O Nginx limita a 30 requisições por segundo por IP na API e a 20 por minuto no login.

```bash
docker compose logs --since 15m nginx | grep '"status":429' | grep -o '"ip":"[^"]*"' | sort | uniq -c | sort -rn | head
```

- Um único IP concentrando as requisições: é abuso ou cliente com defeito. O limite está
  cumprindo o papel.
- Muitos usuários legítimos atrás do mesmo IP: aumente `rate` e `burst` em
  `nginx/default.conf` e recarregue com `docker compose exec nginx nginx -s reload`.

### 3.8 Lentidão

```bash
# as dez requisições mais lentas dos últimos 15 minutos, com a rota
docker compose logs --since 15m nginx | grep -o '"url":"[^"]*","status":[0-9]*,"duracaoS":[0-9.]*' | sort -t: -k4 -rn | head
# contadores do cache e estado do circuit breaker
docker compose exec api node -e "fetch('http://127.0.0.1:3000/metrics').then(r=>r.text()).then(t=>console.log(t.split('\n').filter(l=>l.startsWith('cache_operacoes_total')||l.startsWith('circuit_breaker_estado')).join('\n')))"
docker stats --no-stream
```

| Achado | Ação |
|---|---|
| `circuit_breaker_estado` igual a 2 | O Redis está sendo evitado: [3.4](#34-redis-fora) |
| Muitos `miss` e poucos `hit` | O cache não está ajudando. Verifique se algo invalida demais e o valor dos TTLs |
| CPU ou memória no limite | Identifique o container em `docker stats` |
| Banco lento | Consultas presas: [3.3](#33-postgresql-fora) |

### 3.9 Dado desatualizado no cache

O cache se corrige sozinho quando o TTL expira (60 s para disponibilidade, 300 s para
profissionais). Para corrigir na hora, apague as chaves. É seguro: o Redis só guarda cache.

```bash
docker compose exec redis redis-cli flushdb
```

Se o problema se repetir, alguma alteração não está invalidando a chave: abra um bug.

## 4. Rollback

```bash
grep APP_VERSION .env                 # versão no ar
bash scripts/deploy.sh <versao>       # versão anterior, ex.: 0.1.0
```

O script baixa a imagem, recria `api` e `worker`, recarrega o Nginx e confere o readiness.
Detalhes e a regra das migrações:
[estratégia de deploy](estrategia-de-deploy.md).

## 5. Backup e restauração

Backup (não há rotina automatizada; execute antes de cada deploy e em intervalos regulares):

```bash
docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom' > backup-$(date +%F-%H%M).dump
```

Restauração (**substitui os dados atuais**):

```bash
docker compose stop api worker
docker compose exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists' < backup-AAAA-MM-DD-HHMM.dump
docker compose up -d api worker
docker compose exec redis redis-cli flushdb       # o cache pode conter dados anteriores à restauração
```

## 6. Depois do incidente

Em até dois dias úteis, registre:

| Item | Conteúdo |
|---|---|
| Linha do tempo | Início, detecção, cada ação tomada e fim |
| Impacto | Quem foi afetado, por quanto tempo e quanto do orçamento de erro foi consumido |
| Causa | O que falhou e por quê, sem apontar culpados |
| O que funcionou e o que atrapalhou | Alertas, este runbook, ferramentas |
| Ações | Cada correção vira um item no backlog, com responsável e prazo |

Se um passo deste runbook estava errado ou faltando, corrija o runbook na mesma entrega.
