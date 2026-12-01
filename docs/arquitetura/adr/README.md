# Registro de decisões de arquitetura (ADRs)

Cada ADR registra uma decisão que é cara de mudar depois: o contexto em que ela foi tomada,
o que foi decidido, as alternativas avaliadas e as consequências aceitas.

| ADR | Decisão | Status |
|---|---|---|
| [0001](0001-monolito-modular.md) | Monólito modular hexagonal (ports and adapters) em vez de microsserviços ou monólito em camadas | Aceita |
| [0002](0002-banco-de-dados-postgresql.md) | PostgreSQL como banco de dados | Aceita |
| [0003](0003-cache-aside-com-redis.md) | Cache distribuído no Redis com cache-aside, TTL e invalidação explícita | Aceita |
| [0004](0004-eventos-com-redis-pubsub.md) | Eventos de domínio com Redis Pub/Sub | Aceita |
| [0005](0005-nginx-como-proxy-reverso.md) | Nginx como proxy reverso e ponto único de entrada | Aceita |
| [0006](0006-estrategia-de-deploy.md) | Deploy simples com imagem versionada e rollback automático | Aceita |

## Formato

Todo ADR tem as mesmas seções:

- **Status:** Proposta, Aceita, Substituída (com o número do ADR que a substitui) ou Rejeitada.
- **Contexto:** o problema e as forças em jogo.
- **Decisão:** o que foi decidido, em voz ativa.
- **Alternativas consideradas:** o que mais foi avaliado e por que não foi escolhido.
- **Consequências:** o que a decisão facilita, o que ela dificulta e quando deve ser revista.

## Regras

1. ADR aceito não é editado para mudar a decisão. Uma decisão nova vira um ADR novo, que marca o anterior como "Substituída".
2. A numeração é sequencial e o nome do arquivo descreve a decisão.
3. Uma mudança de código que contraria um ADR aceito só entra junto com o ADR que o substitui.
