# SLIs e SLOs

**SLI** (indicador de nível de serviço) é uma medida do comportamento do serviço, na forma
"eventos bons sobre eventos válidos". **SLO** (objetivo de nível de serviço) é a meta para esse
indicador em uma janela de tempo. O que falta para 100% é o **orçamento de erro**.

Todos os objetivos usam janela móvel de 30 dias.

## Objetivos

| # | SLI | Eventos bons / eventos válidos | SLO |
|---|---|---|---|
| 1 | **Disponibilidade da API** | Requisições a `/api/v1/*` sem resposta `5xx` / total de requisições | 99,5% |
| 2 | **Latência de leitura** | Consultas de profissionais e de disponibilidade respondidas em até 300 ms / total dessas consultas | 95% |
| 3 | **Latência de escrita** | Criações e alterações de agendamento respondidas em até 800 ms / total dessas requisições | 95% |
| 4 | **Integridade da agenda** | Agendamentos ativos sem sobreposição / agendamentos ativos | 100% |
| 5 | **Entrega de eventos** | Eventos consumidos com sucesso / eventos publicados | 99% |

Indicador interno, sem compromisso com o usuário:

| # | Indicador | Cálculo | Meta |
|---|---|---|---|
| 6 | **Taxa de acerto do cache de disponibilidade** | `hit` / (`hit` + `miss`) | 70% ou mais |

### Por que esses valores

- **99,5% de disponibilidade** equivale a no máximo 3 h 36 min de indisponibilidade em 30 dias.
  É compatível com uma instância única e deploy com parada curta
  ([ADR 0006](adr/0006-estrategia-de-deploy.md)). Um alvo de 99,9% exigiria redundância de API,
  banco e proxy.
- **300 ms na leitura:** a disponibilidade é consultada várias vezes seguidas; o cache existe
  para isso.
- **800 ms na escrita:** inclui validação, gravação transacional, invalidação e publicação.
- **100% de integridade:** é uma invariante, garantida pelo banco. Qualquer violação é defeito.
- **99% de entrega de eventos:** o Pub/Sub entrega no máximo uma vez e perde eventos quando o
  worker está fora ([ADR 0004](adr/0004-eventos-com-redis-pubsub.md)). O objetivo reflete esse
  limite.

## Como medir

A API e o worker expõem métricas no formato Prometheus em `/metrics`
([`src/shared/metrics/metricas.ts`](../../src/shared/metrics/metricas.ts)). O Nginx registra
cada requisição em JSON, com status e tempos.

O repositório entrega as métricas e os logs, mas **não inclui o Prometheus nem painéis**: a
coleta faz parte do [plano de observabilidade](observabilidade.md). As consultas abaixo são as
que calculam cada SLI quando as métricas estiverem sendo coletadas.

**1. Disponibilidade**

A fonte principal é o log de acesso do Nginx, que também enxerga as falhas em que a API nem
chegou a responder (`503` gerado pelo proxy). Pela métrica da API:

```promql
1 - (
  sum(rate(http_requisicao_duracao_segundos_count{servico="api", status=~"5.."}[30d]))
  /
  sum(rate(http_requisicao_duracao_segundos_count{servico="api"}[30d]))
)
```

**2. Latência de leitura** (exemplo para a disponibilidade)

```promql
sum(rate(http_requisicao_duracao_segundos_bucket{rota="/api/v1/profissionais/:id/disponibilidade", le="0.3"}[30d]))
/
sum(rate(http_requisicao_duracao_segundos_count{rota="/api/v1/profissionais/:id/disponibilidade"}[30d]))
```

**3. Latência de escrita**

```promql
sum(rate(http_requisicao_duracao_segundos_bucket{rota=~"/api/v1/agendamentos.*", metodo=~"POST|PATCH", le="0.8"}[30d]))
/
sum(rate(http_requisicao_duracao_segundos_count{rota=~"/api/v1/agendamentos.*", metodo=~"POST|PATCH"}[30d]))
```

**4. Integridade da agenda**

Consulta de auditoria no PostgreSQL. O resultado esperado é sempre zero:

```sql
SELECT count(*)
  FROM agendamentos a
  JOIN agendamentos b
    ON a.profissional_id = b.profissional_id
   AND a.id < b.id
   AND tstzrange(a.inicio, a.fim, '[)') && tstzrange(b.inicio, b.fim, '[)')
 WHERE a.status IN ('PENDENTE', 'CONFIRMADO')
   AND b.status IN ('PENDENTE', 'CONFIRMADO');
```

**5. Entrega de eventos**

```promql
sum(rate(eventos_consumidos_total{resultado="ok"}[30d]))
/
sum(rate(eventos_publicados_total{resultado="ok"}[30d]))
```

O tempo entre publicar e receber fica no histograma `evento_latencia_entrega_segundos`.

**6. Taxa de acerto do cache**

```promql
sum(rate(cache_operacoes_total{recurso="disponibilidade", resultado="hit"}[1h]))
/
sum(rate(cache_operacoes_total{recurso="disponibilidade", resultado=~"hit|miss"}[1h]))
```

## Orçamento de erro

| SLO | Orçamento em 30 dias |
|---|---|
| Disponibilidade 99,5% | 0,5% das requisições, ou 3 h 36 min de indisponibilidade total |
| Latência de leitura 95% | 5% das consultas acima de 300 ms |
| Latência de escrita 95% | 5% das requisições acima de 800 ms |
| Entrega de eventos 99% | 1% dos eventos sem consumo |

Política de uso:

1. **Orçamento sobrando:** as entregas seguem o ritmo normal.
2. **Mais de 50% consumido antes da metade da janela:** a causa vira item prioritário do backlog.
3. **Orçamento esgotado:** só entram em produção correções e melhorias de confiabilidade, até a
   janela voltar a ter saldo.
4. **Violação do SLO 4 (integridade):** tratada como incidente, independentemente de orçamento
   ([runbook](../entrega-continua/runbook-incidentes.md)).
