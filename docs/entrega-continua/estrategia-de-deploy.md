# Estratégia de deploy

**Estratégia definida: deploy simples (recriação dos containers) com imagem versionada e
rollback automático.** A justificativa e as alternativas avaliadas (blue/green, rolling e
canary) estão no [ADR 0006](../arquitetura/adr/0006-estrategia-de-deploy.md).

| Arquivo | Papel |
|---|---|
| [`.github/workflows/ci-cd.yml`](../../.github/workflows/ci-cd.yml) | Pipeline: build, test e deploy |
| [`Dockerfile`](../../Dockerfile) | Imagem da aplicação (API e worker) |
| [`docker-compose.yml`](../../docker-compose.yml) | Orquestração no servidor |
| [`scripts/deploy.sh`](../../scripts/deploy.sh) | Troca de versão com verificação e rollback |

## Pipeline

| Estágio | Job | O que faz | Quando roda |
|---|---|---|---|
| Build e test | `qualidade` | `npm ci`, lint, checagem de tipos, build, testes unitários e validação do OpenAPI | Todo push em `main`, todo pull request para `main` e toda tag `vX.Y.Z` |
| Test | `integracao` | Testes de integração com PostgreSQL 16 e Redis 7 como service containers | Depois de `qualidade` |
| Build | `imagem` | Constrói a imagem Docker e publica no GitHub Container Registry | Depois dos testes. Em pull request a imagem é construída, mas não publicada |
| Deploy | `deploy` | Envia os arquivos de orquestração ao servidor e executa `scripts/deploy.sh` | Só em tag `vX.Y.Z`, e só com o deploy habilitado |

Um estágio só começa se o anterior passou. Código com teste falhando não vira imagem, e imagem
não testada não vai para produção.

**Situação do estágio de deploy:** é um esqueleto. Ele depende de um servidor e de segredos
que não fazem parte do repositório e fica desligado até a variável `DEPLOY_HABILITADO` ser
criada. Os estágios de build e teste não precisam de configuração adicional.

## Versão e imagem

- Uma versão é uma tag Git `vX.Y.Z`
  ([versionamento](../tech-forge/versionamento.md)).
- O pipeline publica a imagem como `ghcr.io/<usuario>/<repositorio>:X.Y.Z`. A tag de versão
  nunca é reaproveitada: o que foi testado é exatamente o que roda.
- O servidor sabe qual versão executar por duas variáveis do `.env`: `APP_IMAGE` e
  `APP_VERSION`.

## Como uma versão vai ao ar

```bash
git tag v0.2.0
git push origin v0.2.0        # dispara o pipeline completo
```

No servidor, o job `deploy` executa `bash scripts/deploy.sh 0.2.0`, que faz:

1. Lê a versão atual (`APP_VERSION`) e a guarda para um possível rollback.
2. Grava a versão nova no `.env`.
3. `docker compose pull api worker`: baixa a imagem da versão.
4. `docker compose up -d --no-build --wait api worker`: recria os dois containers e espera os
   health checks. A API aplica as migrações pendentes ao subir.
5. `docker compose exec nginx nginx -s reload`: o proxy passa a apontar para o container novo.
6. Confere `GET /api/v1/health/ready` pela porta do Nginx, com até cinco tentativas.

PostgreSQL, Redis e Nginx não são recriados no deploy.

## Rollback

**Automático.** Se o passo 3, 4, 5 ou 6 falhar, o script regrava a versão anterior no `.env`,
repete os passos 3 a 6 e termina com erro, para o pipeline ficar vermelho. A versão nova não
fica no ar.

**Manual.** Para voltar a uma versão depois de um deploy que passou nas verificações:

```bash
cd /opt/agenda-clinica
bash scripts/deploy.sh 0.1.0        # qualquer versão já publicada
```

A lógica de troca e de rollback do script foi exercitada com dublês de `docker` e `curl` em
três situações: sucesso, falha com volta à versão anterior e falha sem versão anterior.

## Migrações de banco

O rollback troca o código, não o banco. Por isso toda mudança de esquema segue **expandir e
contrair**, em versões separadas:

| Versão | Passo | Exemplo: renomear a coluna `telefone` para `celular` |
|---|---|---|
| N | Expandir | Cria `celular`, copia os dados e passa a gravar nas duas colunas. A versão N-1 continua funcionando |
| N+1 | Migrar | O código passa a ler só `celular` |
| N+2 | Contrair | Remove `telefone` |

Regra: a migração da versão N nunca remove nem renomeia algo que a versão N-1 usa. Assim o
rollback de N para N-1 não exige desfazer nada no banco.

## Indisponibilidade esperada

A cada deploy a API fica fora pelo tempo de recriar o container e passar no health check.
Nesse intervalo:

- o Nginx responde `503` em JSON, com `Retry-After: 5`;
- eventos publicados enquanto o worker é recriado se perdem
  ([ADR 0004](../arquitetura/adr/0004-eventos-com-redis-pubsub.md)).

Esse tempo é descontado do orçamento de erro do SLO de disponibilidade
([SLOs](../arquitetura/slo-sli.md)). Os deploys devem acontecer fora do horário de atendimento
da clínica.

## Para habilitar o deploy

No servidor:

1. Docker e Docker Compose instalados.
2. Pasta `/opt/agenda-clinica` com um `.env` criado a partir do
   [`.env.example`](../../.env.example), com segredos próprios e
   `APP_IMAGE=ghcr.io/<usuario>/<repositorio>` em minúsculas.
3. `docker login ghcr.io`, se a imagem for privada.
4. Primeira subida manual: `docker compose up -d`.
5. HTTPS: certificado no Nginx (bloco `listen 443 ssl`) ou em um balanceador à frente. A
   configuração entregue atende em HTTP e serve para o ambiente local.

No repositório do GitHub:

| Tipo | Nome | Conteúdo |
|---|---|---|
| Variável | `DEPLOY_HABILITADO` | `true` |
| Segredo | `DEPLOY_HOST` | Endereço do servidor |
| Segredo | `DEPLOY_USUARIO` | Usuário SSH |
| Segredo | `DEPLOY_CHAVE_SSH` | Chave privada usada só pelo pipeline |
| Segredo | `DEPLOY_KNOWN_HOSTS` | Saída de `ssh-keyscan <servidor>` |
| Ambiente | `producao` | Opcionalmente com aprovação manual antes do deploy |

## Ambientes

| Ambiente | Como sobe | Imagem |
|---|---|---|
| Local | `docker compose up -d --build` | Construída na máquina (`agenda-clinica:local`) |
| Produção | Pipeline, por tag de versão | Publicada no registro, com a versão como tag |

## Evolução prevista

Quando a indisponibilidade do deploy pesar no orçamento de erro: **blue/green** no mesmo
servidor, com dois serviços da API no Compose (`api_azul` e `api_verde`), a versão nova subindo
ao lado da atual e a troca feita no `upstream` do Nginx, com `reload` sem derrubar conexões.
