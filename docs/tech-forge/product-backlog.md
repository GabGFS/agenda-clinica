# Product Backlog

Lista priorizada de tudo o que o produto precisa. É a fonte dos itens do board
([Jira](jira/README.md)) e do [plano de versões](versionamento.md#plano-de-versões).

## Como ler

| Campo | Convenção |
|---|---|
| **Id** | `US` user story, `TS` tarefa técnica, `BUG` defeito. O id aparece como etiqueta no Jira |
| **User story** | "Como *papel*, quero *necessidade*, para *benefício*" |
| **Critérios de aceite** | Condições verificáveis. A história só é concluída quando todas são atendidas |
| **Prioridade** | MoSCoW: **Must** (sem isso a versão não sai), **Should** (importante, não bloqueia), **Could** (desejável), **Won't** (fora desta versão) |
| **Pontos** | Tamanho relativo, na sequência de Fibonacci (1, 2, 3, 5, 8, 13) |
| **Status** | Backlog, A fazer, Em andamento, Em revisão, Concluído |

A ordem das tabelas é a ordem de prioridade dentro de cada versão.

## Épicos

| Épico | Objetivo | Contexto do domínio |
|---|---|---|
| **E1 Identidade e acesso** | Saber quem é o usuário e o que ele pode fazer | Identidade e Acesso |
| **E2 Cadastro de profissionais** | Manter quem atende, quando e por quanto tempo | Cadastro |
| **E3 Agendamento** | Mostrar horários livres e controlar o ciclo de vida do agendamento | Agendamento |
| **E4 Cache e mensageria** | Responder rápido às consultas frequentes e avisar o paciente | Agendamento e Notificações |
| **E5 Plataforma e entrega** | Executar, observar e entregar o sistema com segurança | Transversal |
| **E6 Arquitetura e gestão** | Registrar as decisões e conduzir o projeto | Transversal |
| **E7 Evolução do produto** | O que vem depois do MVP | Vários |

## Visão geral

### Versão 0.1.0: MVP

| Id | Tipo | Título | Épico | Prioridade | Pontos | Status |
|---|---|---|---|---|---|---|
| TS-01 | Tarefa | Estrutura do projeto em módulos, com TypeScript e lint | E5 | Must | 3 | Concluído |
| TS-02 | Tarefa | Esquema do banco e migrações | E5 | Must | 3 | Concluído |
| US-01 | História | Cadastro de paciente | E1 | Must | 3 | Concluído |
| US-02 | História | Login | E1 | Must | 3 | Concluído |
| US-03 | História | Consulta do próprio perfil | E1 | Should | 1 | Concluído |
| TS-03 | Tarefa | Administrador inicial e carga de demonstração | E1 | Should | 2 | Concluído |
| US-04 | História | Cadastro de profissional com grade de atendimento | E2 | Must | 5 | Concluído |
| US-05 | História | Lista e consulta de profissionais | E2 | Must | 2 | Concluído |
| US-06 | História | Alteração, nova grade e desativação de profissional | E2 | Should | 3 | Concluído |
| US-07 | História | Consulta de disponibilidade | E3 | Must | 5 | Concluído |
| US-08 | História | Agendamento de um horário livre | E3 | Must | 8 | Concluído |
| US-09 | História | Agendamento feito pela recepção em nome do paciente | E3 | Should | 2 | Concluído |
| US-10 | História | Consulta e listagem de agendamentos | E3 | Must | 3 | Concluído |
| US-11 | História | Confirmação e conclusão pela clínica | E3 | Must | 3 | Concluído |
| US-12 | História | Cancelamento | E3 | Must | 3 | Concluído |
| US-13 | História | Remarcação | E3 | Should | 5 | Concluído |
| US-14 | História | Respostas rápidas nas consultas frequentes (cache) | E4 | Must | 8 | Concluído |
| US-15 | História | Aviso ao paciente a cada mudança do agendamento | E4 | Must | 8 | Concluído |
| TS-04 | Tarefa | Docker Compose e imagem da aplicação | E5 | Must | 5 | Concluído |
| TS-05 | Tarefa | Nginx como proxy reverso | E5 | Must | 3 | Concluído |
| TS-06 | Tarefa | Logs estruturados com correlação por id | E5 | Must | 3 | Concluído |
| TS-07 | Tarefa | Métricas e health checks | E5 | Should | 3 | Concluído |
| TS-08 | Tarefa | Timeouts, novas tentativas e circuit breaker | E5 | Should | 5 | Concluído |
| TS-09 | Tarefa | Tratamento centralizado de erros | E5 | Must | 2 | Concluído |
| TS-10 | Tarefa | Testes de integração e roteiro de demonstração | E5 | Must | 5 | Concluído |
| TS-11 | Tarefa | Pipeline de CI/CD e script de deploy com rollback | E5 | Must | 5 | Concluído |
| TS-12 | Tarefa | Diagramas C4, ADRs e Quality Scenarios | E6 | Must | 5 | Concluído |
| TS-13 | Tarefa | DDD: context map, bounded contexts e modelo tático | E6 | Must | 5 | Concluído |
| TS-14 | Tarefa | Arquivo OpenAPI e documentação interativa | E6 | Must | 3 | Concluído |
| TS-15 | Tarefa | SLOs, resiliência, observabilidade, deploy e runbook | E6 | Must | 5 | Concluído |
| TS-16 | Tarefa | Cynefin, PM Canvas, backlog e versionamento | E6 | Must | 5 | Concluído |
| BUG-01 | Bug | Log de acesso registra a URL incompleta | E5 | Should | 1 | Concluído |
| BUG-02 | Bug | Checagem de tipos falha no cliente Redis | E5 | Must | 1 | Concluído |
| BUG-03 | Bug | Lint falha no roteiro de demonstração | E5 | Should | 1 | Concluído |

Total da versão: 34 itens, 127 pontos.

### Versões seguintes

| Id | Tipo | Título | Épico | Versão | Prioridade | Pontos | Status |
|---|---|---|---|---|---|---|---|
| US-16 | História | Notificação por e-mail de verdade | E7 | 0.2.0 | Must | 5 | Backlog |
| TS-17 | Tarefa | Entrega garantida de eventos (outbox e Redis Streams) | E7 | 0.2.0 | Must | 8 | Backlog |
| US-17 | História | Lembrete na véspera da consulta | E7 | 0.2.0 | Should | 5 | Backlog |
| US-18 | História | Pagamento da consulta | E7 | 0.3.0 | Must | 13 | Backlog |
| US-19 | História | Agenda do dia para o profissional | E7 | 0.3.0 | Should | 5 | Backlog |
| TS-18 | Tarefa | HTTPS e deploy em produção habilitado | E7 | 1.0.0 | Must | 5 | Backlog |
| TS-19 | Tarefa | Coleta de métricas, painéis e alertas | E7 | 1.0.0 | Must | 8 | Backlog |
| TS-20 | Tarefa | Backup automatizado do banco | E7 | 1.0.0 | Must | 3 | Backlog |
| US-20 | História | Interface web para paciente e recepção | E7 | 1.0.0 | Should | 13 | Backlog |

## User stories da versão 0.1.0

### E1 Identidade e acesso

#### US-01 Cadastro de paciente

**Como** paciente, **quero** criar minha conta com nome, e-mail e senha, **para** poder agendar consultas.

Critérios de aceite:

1. Com dados válidos, a conta é criada com o papel `PACIENTE` e a resposta é `201`, sem a senha.
2. E-mail já cadastrado, com qualquer combinação de maiúsculas e minúsculas, é recusado com `409`.
3. Nome com menos de 3 caracteres, e-mail inválido ou senha com menos de 8 caracteres são recusados com `400`, indicando cada campo com problema.
4. A senha é guardada apenas como hash.

#### US-02 Login

**Como** usuário, **quero** entrar com e-mail e senha, **para** acessar o que o meu papel permite.

Critérios de aceite:

1. Com credenciais corretas, a resposta traz um token com validade de 2 horas e os dados do usuário.
2. Senha errada e e-mail inexistente recebem a mesma resposta `401`.
3. Rota protegida sem token, com token inválido ou expirado responde `401`.
4. Tentativas de login em excesso do mesmo endereço recebem `429`: o limite é de 20 por minuto, com rajada de 10.

#### US-03 Consulta do próprio perfil

**Como** usuário autenticado, **quero** consultar meus dados, **para** conferir com que conta estou usando o sistema.

Critérios de aceite:

1. A resposta traz id, nome, e-mail, papel e telefone do usuário do token.
2. O hash da senha nunca aparece.

### E2 Cadastro de profissionais

#### US-04 Cadastro de profissional com grade de atendimento

**Como** recepção da clínica, **quero** cadastrar um profissional com especialidade, duração da consulta e grade semanal, **para** que os pacientes possam agendar com ele.

Critérios de aceite:

1. Só o papel `ADMIN` cadastra: paciente recebe `403` e requisição sem token recebe `401`.
2. Registro profissional repetido é recusado com `409`.
3. A duração da consulta é múltiplo de 5, entre 10 e 240 minutos.
4. Cada faixa da grade tem dia da semana, hora de início e hora de fim; o fim vem depois do início.
5. Duas faixas do mesmo dia não podem se sobrepor.

#### US-05 Lista e consulta de profissionais

**Como** paciente, **quero** ver os profissionais e filtrar por especialidade, **para** escolher com quem agendar.

Critérios de aceite:

1. A lista é pública e traz só os profissionais ativos, em ordem alfabética, cada um com a grade.
2. O filtro por especialidade não diferencia maiúsculas de minúsculas.
3. Id inexistente responde `404`; id fora do formato responde `400`.

#### US-06 Alteração, nova grade e desativação de profissional

**Como** recepção da clínica, **quero** alterar os dados, redefinir a grade e desativar um profissional, **para** manter a agenda fiel à realidade.

Critérios de aceite:

1. A alteração aceita qualquer combinação de nome, especialidade, duração e situação, e exige ao menos um campo.
2. Redefinir a grade substitui todas as faixas anteriores.
3. Profissional desativado some da lista e deixa de aceitar agendamentos; os agendamentos existentes são mantidos.
4. A leitura seguinte a qualquer alteração já mostra o dado novo.

### E3 Agendamento

#### US-07 Consulta de disponibilidade

**Como** paciente, **quero** ver os horários livres de um profissional em um dia, **para** escolher quando agendar.

Critérios de aceite:

1. A resposta traz os horários da grade daquele dia da semana, no tamanho da consulta do profissional.
2. Horário com agendamento pendente ou confirmado não aparece.
3. Horário que já passou não aparece.
4. Dia sem atendimento devolve lista vazia.
5. Data no passado ou além de 90 dias é recusada com `422`.
6. Profissional inexistente ou desativado responde `404`.

#### US-08 Agendamento de um horário livre

**Como** paciente, **quero** agendar um horário livre, **para** garantir meu atendimento.

Critérios de aceite:

1. O agendamento é criado com status `PENDENTE` e a resposta é `201`.
2. O início precisa ser um horário da grade do profissional; fora dela a resposta é `422`.
3. Horário já ocupado é recusado com `409`.
4. Dois pedidos simultâneos para o mesmo horário resultam em um agendamento e um `409`.
5. Depois de agendar, o horário deixa de aparecer na disponibilidade.
6. O paciente só agenda para si mesmo.

#### US-09 Agendamento feito pela recepção em nome do paciente

**Como** recepção da clínica, **quero** agendar para um paciente que ligou, **para** atender quem não usa o sistema sozinho.

Critérios de aceite:

1. Com o papel `ADMIN`, o agendamento exige o id do paciente; sem ele a resposta é `400`.
2. Id que não pertence a um paciente responde `404`.
3. As demais regras da US-08 valem igualmente.

#### US-10 Consulta e listagem de agendamentos

**Como** paciente, **quero** ver meus agendamentos, e **como** recepção, **quero** ver todos, **para** acompanhar a agenda.

Critérios de aceite:

1. O paciente recebe só os próprios agendamentos; a recepção recebe todos.
2. A lista aceita filtro por status, por profissional e por dia, e vem ordenada pelo início.
3. A lista é paginada, com 20 itens por padrão e no máximo 100.
4. Agendamento de outro paciente responde `404`, como se não existisse.

#### US-11 Confirmação e conclusão pela clínica

**Como** recepção da clínica, **quero** confirmar os pedidos e registrar as consultas realizadas, **para** controlar a agenda do dia.

Critérios de aceite:

1. Só o papel `ADMIN` confirma e conclui; paciente recebe `403`.
2. Só agendamento `PENDENTE` é confirmado.
3. Só agendamento `CONFIRMADO`, e depois do horário de início, é concluído.
4. Fora dessas condições a resposta é `422`, e o status não muda.

#### US-12 Cancelamento

**Como** paciente, **quero** cancelar um agendamento, **para** liberar o horário quando não puder ir.

Critérios de aceite:

1. O paciente cancela os próprios agendamentos ativos com pelo menos 120 minutos de antecedência; com menos, a resposta é `422`.
2. A recepção cancela qualquer agendamento ativo, a qualquer momento.
3. O motivo é opcional e fica registrado.
4. O horário cancelado volta a aparecer na disponibilidade.
5. Agendamento cancelado ou concluído não pode mais ser alterado.

#### US-13 Remarcação

**Como** paciente, **quero** trocar o horário de um agendamento, **para** não precisar cancelar e agendar de novo.

Critérios de aceite:

1. O novo horário precisa ser um horário livre da grade do mesmo profissional.
2. O paciente remarca com pelo menos 120 minutos de antecedência do horário atual; a recepção não tem esse limite.
3. Depois de remarcar, o status volta a `PENDENTE`.
4. O horário antigo fica livre e o novo fica ocupado.
5. Novo horário ocupado responde `409`, e o agendamento permanece no horário atual.

### E4 Cache e mensageria

#### US-14 Respostas rápidas nas consultas frequentes

**Como** paciente, **quero** que a lista de profissionais e a disponibilidade respondam rápido, **para** comparar dias e horários sem esperar.

Critérios de aceite:

1. A primeira leitura busca no banco e grava no Redis; a segunda vem do Redis. O cabeçalho `X-Cache` mostra `MISS` e depois `HIT`.
2. Toda chave tem tempo de vida: 300 segundos para profissionais e 60 segundos para disponibilidade.
3. Alterar um profissional invalida o cache dele, da lista e da disponibilidade dele.
4. Criar, cancelar ou remarcar um agendamento invalida a disponibilidade dos dias afetados.
5. Com o Redis fora do ar, as consultas continuam respondendo, direto do banco (`X-Cache: BYPASS`).

#### US-15 Aviso ao paciente a cada mudança do agendamento

**Como** paciente, **quero** ser avisado quando meu agendamento for registrado, confirmado, remarcado ou cancelado, **para** saber sempre a situação da minha consulta.

Critérios de aceite:

1. Cada mudança publica um evento no Redis Pub/Sub, depois de gravada no banco.
2. Um processo separado recebe o evento e monta a mensagem com o profissional e com a data e a hora no fuso da clínica.
3. O cancelamento informa o motivo; a remarcação informa o horário anterior.
4. O envio é tentado até 3 vezes.
5. A resposta da API não espera o envio.
6. Os logs permitem acompanhar o evento da publicação ao consumo, pelo id da requisição.

Limite desta versão: o envio é simulado e registrado em log. O envio por um provedor é a US-16.

## Tarefas técnicas da versão 0.1.0

| Id | Resultado esperado |
|---|---|
| TS-01 | Projeto Express com TypeScript, organizado em módulos com controller, service, repositório e DTOs. O lint recusa import direto entre módulos |
| TS-02 | Migrações em SQL aplicadas na subida. Restrição no banco impede agendamentos ativos sobrepostos para o mesmo profissional |
| TS-03 | Administrador criado na primeira subida, a partir de variáveis de ambiente. Carga opcional com dois profissionais fictícios |
| TS-04 | `docker compose up` sobe Nginx, API, worker, PostgreSQL e Redis, com health checks, ordem de subida e rede interna para os dados |
| TS-05 | Só o Nginx é exposto. Encaminha `/api/`, aplica limite de requisições e timeouts e responde em JSON quando a API está fora |
| TS-06 | Logs em JSON no Nginx, na API e no worker, com o mesmo id de requisição do proxy ao consumo do evento. Sem senha, token ou e-mail completo |
| TS-07 | Métricas no formato Prometheus na API e no worker. Liveness e readiness, com o Redis tratado como dependência opcional |
| TS-08 | Timeout em toda chamada externa. Novas tentativas com backoff. Circuit breaker em volta do Redis |
| TS-09 | Todo erro sai no mesmo formato, com código estável e id da requisição. Erro interno não vaza detalhe |
| TS-10 | Testes de integração contra PostgreSQL e Redis reais. Roteiro que demonstra cache, invalidação, eventos e erros |
| TS-11 | Pipeline com build, testes, imagem e deploy. Script de deploy que volta sozinho à versão anterior se a nova não subir |
| TS-12 | Diagramas C4 de contexto e de containers, seis ADRs e oito Quality Scenarios |
| TS-13 | Subdomínios classificados, context map, bounded contexts e modelo tático do Agendamento |
| TS-14 | Arquivo OpenAPI com as 19 operações, validado no pipeline e conferido contra as rotas por teste |
| TS-15 | SLIs e SLOs, estratégias de resiliência, plano de observabilidade, estratégia de deploy e runbook de incidentes |
| TS-16 | Análise com Cynefin, PM Canvas, fases e papéis, backlog e padrão de versões |

## Bugs da versão 0.1.0

| Id | Defeito | Causa | Correção |
|---|---|---|---|
| BUG-01 | O log de acesso da API mostrava `POST / 201` em vez da rota completa nas rotas de agendamento | Dentro de um router o Express encurta `req.url`, e a mensagem do log usava esse valor | A mensagem passou a usar a URL original da requisição |
| BUG-02 | A checagem de tipos falhava no tipo do cliente Redis | O cliente criado usa o protocolo RESP3, e o tipo genérico que havia sido declarado não era compatível com ele | O tipo passou a ser derivado da própria função que cria o cliente |
| BUG-03 | O lint falhava no roteiro de demonstração, com `console` e `process` não definidos | O arquivo `.mjs` roda direto no Node e não tinha os globais declarados na configuração do lint | Bloco de configuração específico para os scripts de linha de comando |

## Itens das versões seguintes

#### US-16 Notificação por e-mail de verdade (0.2.0)

**Como** paciente, **quero** receber os avisos no meu e-mail, **para** não depender de entrar no sistema.

Critérios de aceite:

1. O worker envia por um provedor de e-mail, configurado por variável de ambiente.
2. A troca do envio simulado pelo real não altera nenhum outro módulo.
3. Falha no provedor gera novas tentativas e fica registrada com o id do evento.

#### TS-17 Entrega garantida de eventos (0.2.0)

Os eventos passam a ser gravados no banco na mesma transação do agendamento (outbox) e
publicados em Redis Streams, com confirmação de consumo. Um evento não se perde quando o worker
está fora, e o consumidor trata repetição sem enviar duas vezes.

#### US-17 Lembrete na véspera da consulta (0.2.0)

**Como** paciente, **quero** receber um lembrete um dia antes da consulta, **para** não esquecer.

Critérios de aceite:

1. Agendamentos confirmados recebem um lembrete entre 24 e 25 horas antes do início.
2. Agendamento cancelado ou remarcado não recebe o lembrete do horário antigo.
3. Cada agendamento recebe no máximo um lembrete por horário.

Esta história carrega uma hipótese a medir: o lembrete reduz as faltas. A medida é a proporção
de agendamentos confirmados que terminam concluídos, antes e depois.

#### US-18 Pagamento da consulta (0.3.0)

**Como** paciente, **quero** pagar a consulta ao agendar, **para** garantir o horário.

Critérios de aceite:

1. A confirmação do agendamento gera uma cobrança em um gateway de pagamento.
2. O resultado do pagamento chega de forma assíncrona e é registrado.
3. O cancelamento dentro do prazo gera estorno.
4. Nenhum dado de cartão passa pelo sistema ou é guardado nele.

#### US-19 Agenda do dia para o profissional (0.3.0)

**Como** profissional, **quero** ver meus agendamentos do dia, **para** me preparar para os atendimentos.

Critérios de aceite:

1. Existe o papel de profissional, ligado a um cadastro de profissional.
2. O profissional vê só os próprios agendamentos.

#### TS-18 HTTPS e deploy em produção habilitado (1.0.0)

Certificado no Nginx, redirecionamento de HTTP para HTTPS, servidor preparado e o estágio de
deploy do pipeline ligado.

#### TS-19 Coleta de métricas, painéis e alertas (1.0.0)

Prometheus lendo as métricas da API e do worker, painéis dos SLOs e os alertas do
[plano de observabilidade](../arquitetura/observabilidade.md).

#### TS-20 Backup automatizado do banco (1.0.0)

Rotina diária de backup com retenção definida e restauração testada.

#### US-20 Interface web para paciente e recepção (1.0.0)

**Como** paciente, **quero** agendar pelo navegador, **para** não depender de ferramenta técnica.

Critérios de aceite:

1. O paciente se cadastra, entra, consulta a disponibilidade, agenda, remarca e cancela.
2. A recepção gerencia profissionais e agendamentos.
3. A interface usa só a API pública descrita no OpenAPI.
