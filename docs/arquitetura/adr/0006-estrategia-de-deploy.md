# ADR 0006: Deploy simples com imagem versionada e rollback automático

- **Status:** Aceita
- **Data:** 2026-11-30

## Contexto

O sistema roda em um único servidor com Docker Compose. É preciso definir como uma versão nova
substitui a que está no ar e o que acontece quando a versão nova não sobe.

Há uma única instância da API e do worker, e o público (pacientes de uma clínica) tolera
alguns segundos de indisponibilidade fora do horário de pico.

## Decisão

Adotar **deploy simples (recriação dos containers) com imagem versionada e rollback automático**.

1. Cada versão é uma tag Git `vX.Y.Z`. O pipeline publica a imagem com a tag `X.Y.Z`, que
   nunca é sobrescrita.
2. O servidor guarda a versão em `APP_VERSION` no `.env`. O deploy troca esse valor e recria
   `api` e `worker`.
3. O script [`scripts/deploy.sh`](../../../scripts/deploy.sh) espera os health checks dos
   containers e confere o readiness pela porta do Nginx.
4. Se a versão nova não ficar saudável, o script regrava a versão anterior e sobe de novo.
5. Mudança de banco segue expandir e contrair: a migração de uma versão nunca quebra a versão
   anterior, para que o rollback de código não exija rollback de banco.

O detalhamento operacional está em
[estratégia de deploy](../../entrega-continua/estrategia-de-deploy.md).

## Alternativas consideradas

| Alternativa | Por que não agora |
|---|---|
| **Blue/green** | Exige duas cópias da aplicação lado a lado e troca de tráfego no Nginx. Elimina a indisponibilidade, mas dobra o consumo de recursos e a complexidade em um servidor único. |
| **Rolling update** | Precisa de mais de uma instância e de um orquestrador que controle a troca (Swarm, Kubernetes). O projeto tem uma instância. |
| **Canary** | Precisa de volume de tráfego e de métricas por versão para decidir a promoção. Não se aplica a essa escala. |

## Consequências

**Positivas**

- Processo curto, repetível e executado pelo pipeline.
- Rollback é o mesmo procedimento do deploy, com a versão anterior.
- Qualquer versão publicada pode ser reexecutada, porque as imagens são imutáveis.

**Negativas e riscos aceitos**

- **Indisponibilidade curta a cada deploy:** o tempo de recriar a API e passar no health
  check. Nesse intervalo o Nginx responde `503` com `Retry-After`.
- **Eventos publicados durante a troca do worker se perdem**, pelo limite do Pub/Sub
  ([ADR 0004](0004-eventos-com-redis-pubsub.md)).
- **O rollback não desfaz migrações.** Por isso a regra de expandir e contrair é obrigatória.

**Rever quando**

- a indisponibilidade do deploy passar a consumir o orçamento de erro
  (ver [SLOs](../slo-sli.md)); ou
- a API passar a rodar em mais de uma instância. Evolução prevista: blue/green com dois
  serviços no Compose e troca do `upstream` no Nginx.
