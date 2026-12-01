# ADR 0005: Nginx como proxy reverso e ponto único de entrada

- **Status:** Aceita
- **Data:** 2026-11-30

## Contexto

A API é um processo Node.js. Exposta direto, ela teria de cuidar também de limite de
requisições, tamanho de corpo, timeouts de cliente lento, TLS e, com mais de uma instância,
balanceamento. São preocupações de borda, iguais para qualquer rota, que não pertencem ao
código de negócio.

Também é preciso reduzir a superfície exposta: banco, cache, métricas e health checks internos
não devem ser alcançáveis de fora.

## Decisão

Colocar o **Nginx** como proxy reverso na frente da API. No Docker Compose ele é o **único**
container com porta publicada. A configuração está em
[`nginx/default.conf`](../../../nginx/default.conf).

| Responsabilidade | Como |
|---|---|
| Roteamento | Só `/api/` vai para a API. `/health` e `/metrics` da API não são encaminhados. A raiz redireciona para a documentação (`/api/docs/`). |
| Rastreamento | Gera `$request_id` e envia como `X-Request-Id`. A API reutiliza o id nos logs e nos eventos. |
| Limite de requisições | 30 req/s por IP na API (rajada de 60) e 20 req/min no login (rajada de 10). Excedente recebe `429`. |
| Timeouts | 3 s para conectar na API e 15 s para enviar e para ler. |
| Tamanho de corpo | Máximo de 100 kB. |
| Falha da API | `502`, `503` e `504` viram uma resposta `503` em JSON, no formato de erro da API, com `Retry-After`. |
| Conexões | Keepalive entre o Nginx e a API. |
| Balanceamento | Bloco `upstream` com `max_fails` e `fail_timeout`; com mais instâncias, tenta a próxima em erro de conexão ou timeout, sem repetir requisições não idempotentes. |
| Logs | Acesso em JSON, com `requestId`, status, tempo total, tempo da API e o `X-Cache` devolvido. |

A API confia em um salto de proxy (`trust proxy`) para ler o IP real do cliente.

## Alternativas consideradas

| Alternativa | Por que não |
|---|---|
| **Expor a API direto** | Leva as preocupações de borda para o código da aplicação e publica a porta do processo Node. |
| **Traefik ou Caddy** | Atendem bem, com descoberta automática de containers e TLS automático. O Nginx foi escolhido por ser o proxy pedido pela disciplina e por ter configuração explícita em um arquivo só. |
| **Balanceador gerenciado de nuvem** | Adequado em produção na nuvem, mas não existe no ambiente local e prende o projeto a um provedor. |

## Consequências

**Positivas**

- Uma única porta exposta e um único lugar para as regras de borda.
- A API pode ser reiniciada ou trocada sem o cliente perceber mais do que um `503` com
  `Retry-After`.
- O mesmo arquivo de configuração serve para uma ou várias instâncias da API.

**Negativas e riscos aceitos**

- **Ponto único de falha.** Se o Nginx cair, o sistema fica inacessível. Mitigado por health
  check e `restart: unless-stopped`.
- **Endereço da API resolvido na carga da configuração.** Depois de recriar o container da
  API, é preciso `nginx -s reload`. O script de deploy faz isso
  ([`scripts/deploy.sh`](../../../scripts/deploy.sh)).
- **Sem TLS na configuração entregue.** O ambiente local usa HTTP na porta 8080. Em produção o
  certificado entra no próprio Nginx ou em um balanceador à frente dele
  (ver [estratégia de deploy](../../entrega-continua/estrategia-de-deploy.md)).
- **Limite por IP.** Clientes atrás do mesmo NAT dividem o limite.
