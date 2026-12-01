# ADR 0003: Cache distribuído no Redis com cache-aside, TTL e invalidação explícita

- **Status:** Aceita
- **Data:** 2026-11-30

## Contexto

Duas consultas concentram a leitura do sistema:

1. **Lista e detalhe de profissionais.** Toda navegação começa aqui e o dado muda raramente.
2. **Disponibilidade de um profissional em um dia.** O paciente consulta vários dias antes de
   escolher. É a consulta mais cara: cruza a grade semanal com os agendamentos ativos do dia.

As duas são públicas, muito mais lidas do que alteradas e toleram alguns segundos de atraso.
Um horário mostrado como livre que acabou de ser ocupado não vira agendamento duplicado: o
banco recusa (ver [ADR 0002](0002-banco-de-dados-postgresql.md)).

O cache precisa ser compartilhado entre instâncias da API. Um cache em memória de cada
processo ficaria inconsistente entre elas e não poderia ser invalidado em conjunto.

## Decisão

Usar o **Redis** como cache distribuído, com o padrão **cache-aside**, implementado em
[`src/shared/cache/cache.service.ts`](../../../src/shared/cache/cache.service.ts).

**Leitura**

1. A aplicação procura a chave no Redis.
2. Achou: devolve o valor (`X-Cache: HIT`).
3. Não achou: lê do PostgreSQL, grava no Redis com TTL e devolve (`X-Cache: MISS`).

**Escrita (invalidação em updates)**

Quem altera o dado grava primeiro no PostgreSQL e, depois da confirmação, apaga as chaves
afetadas. A leitura seguinte repopula o cache.

| Chave | TTL padrão | Invalidada quando |
|---|---|---|
| `agenda:v1:profissionais:lista` | 300 s | um profissional é criado, alterado ou desativado, ou a grade muda |
| `agenda:v1:profissionais:item:{id}` | 300 s | aquele profissional é alterado ou desativado, ou a grade muda |
| `agenda:v1:disponibilidade:{profissionalId}:{data}` | 60 s | um agendamento daquele profissional naquele dia é criado, cancelado ou remarcado; todas as datas do profissional quando a grade ou a duração mudam |

Regras adicionais:

- **Toda chave tem TTL.** A interface de armazenamento não oferece gravação sem expiração. O
  TTL limita o tempo de vida de um dado antigo caso uma invalidação falhe.
- **TTL proporcional à volatilidade:** 300 s para o que muda pouco, 60 s para o que muda a
  cada agendamento. Os dois são configuráveis por variável de ambiente.
- **O cache é opcional (fail open).** Erro, timeout de 500 ms ou circuito aberto viram
  `X-Cache: BYPASS` e a resposta sai do banco. Depois de 5 falhas seguidas o circuit breaker
  abre por 10 s e a API deixa de tentar o Redis (ver [resiliência](../resiliencia.md)).
- **Erro não é guardado.** Um "não encontrado" não vai para o cache.
- **Invalidação por padrão usa `SCAN`**, nunca `KEYS`, que bloqueia o Redis.
- **Chaves versionadas (`v1`).** Mudança no formato do valor troca o prefixo e as chaves
  antigas expiram sozinhas.

## Alternativas consideradas

| Alternativa | Por que não |
|---|---|
| **Sem cache** | Funciona na carga atual, mas a disponibilidade recalcula a grade a cada leitura e o banco vira o gargalo em pico. |
| **Cache em memória no processo** | Não é compartilhado entre instâncias e não pode ser invalidado de fora. |
| **Write-through** (atualizar o cache em toda escrita) | A disponibilidade é um valor derivado: seria preciso recalcular o dia inteiro a cada agendamento, mesmo sem ninguém consultando. Apagar a chave é mais simples e mais barato. |
| **Só TTL, sem invalidação** | Um horário recém-ocupado continuaria aparecendo como livre por até 60 s, e a recusa no momento de agendar seria frequente. |

## Consequências

**Positivas**

- As consultas frequentes saem do Redis na maior parte das vezes; o banco fica para as escritas.
- Consistência imediata no caminho normal: a invalidação acontece na mesma requisição da alteração.
- Uma queda do Redis reduz o desempenho, mas não a disponibilidade da API.

**Negativas e riscos aceitos**

- **Janela de inconsistência.** Se o Redis estiver fora no momento da invalidação, a chave
  antiga sobrevive até o TTL quando ele voltar: no máximo 60 s para disponibilidade e 300 s
  para profissionais.
- **Corrida entre leitura e escrita.** Uma leitura que carregou o valor antigo pode gravá-lo
  logo depois de uma invalidação. O efeito também é limitado pelo TTL.
- **Sem proteção contra estouro de cache (stampede).** Várias requisições simultâneas em MISS
  recalculam o mesmo valor. Aceitável na carga prevista.

**Rever quando**

- a taxa de acerto do cache de disponibilidade ficar abaixo do objetivo
  (ver [SLOs](../slo-sli.md)); ou
- o estouro de cache aparecer nas métricas em horários de pico.
