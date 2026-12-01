# Planejamento e condução do ciclo de vida do projeto

A [análise com Cynefin](cynefin.md) levou a uma abordagem **híbrida**. Este documento cobre as
duas metades:

| Metade | O que contém | Onde |
|---|---|---|
| Preditiva | PM Canvas, fases do ciclo de vida e papéis | Este documento |
| Ágil | Fluxo Kanban e definições de pronto | [Condução ágil](#condução-ágil-kanban), neste documento |
| Ágil | Product Backlog com user stories e critérios de aceite | [product-backlog.md](product-backlog.md) |
| Ágil | Versões parciais | [versionamento.md](versionamento.md) |

## PM Canvas

O Project Model Canvas resume o plano do projeto em uma página, respondendo a cinco perguntas.

### Por quê?

| Bloco | Conteúdo |
|---|---|
| **Justificativas** (o passado: problemas e demandas) | Agendar por telefone ou mensagem depende de alguém disponível e do horário comercial. Agenda em papel ou planilha permite marcar dois pacientes no mesmo horário. O paciente não enxerga os horários livres e não consegue remarcar sozinho. Mudanças na agenda não chegam ao paciente. No plano acadêmico: o projeto integra as disciplinas Arquitetura de Software, Back-end Avançado e Tech Forge |
| **Objetivo SMART** | Entregar, até a data de entrega do trabalho integrado, a versão 0.1.0 de uma API de agendamento de clínica que sobe com um comando (`docker compose up`), usa cache distribuído, eventos assíncronos e proxy reverso, tem testes automatizados e a documentação pedida pela rubrica das três disciplinas |
| **Benefícios** (o futuro) | O paciente agenda, remarca e cancela a qualquer hora. Nenhum horário é marcado duas vezes. A clínica tem uma agenda única e confiável. A base fica pronta para lembretes e pagamento |

### O quê?

| Bloco | Conteúdo |
|---|---|
| **Produto** | Agenda Clínica: API REST, worker de notificações, infraestrutura em containers (Nginx, PostgreSQL, Redis) e documentação de arquitetura, de operação e de gestão |
| **Requisitos** | **Funcionais:** cadastro e login; cadastro de profissionais e grades; consulta de disponibilidade; agendar, confirmar, remarcar, cancelar e concluir; notificar o paciente. Detalhados como user stories no [Product Backlog](product-backlog.md). **Não funcionais:** desempenho, disponibilidade, integridade, segurança, modificabilidade e observabilidade, detalhados nos [Quality Scenarios](../arquitetura/quality-scenarios.md) e nos [SLOs](../arquitetura/slo-sli.md) |

### Quem?

| Bloco | Conteúdo |
|---|---|
| **Stakeholders externos e fatores externos** | **Stakeholders:** pacientes e recepção de clínicas, como usuários do produto; professores das três disciplinas, que avaliam a entrega. **Fatores externos:** rubrica e calendário da faculdade; LGPD, porque o sistema guarda nome, e-mail e telefone de pacientes; disponibilidade dos serviços usados (GitHub, registro de imagens) |
| **Equipe** | Gabrielle Gobira Felsky Soratto. Papéis em [Papéis e responsabilidades](#papéis-e-responsabilidades) |

### Como?

| Bloco | Conteúdo |
|---|---|
| **Premissas** | Quem avalia tem Docker para executar o projeto. As ferramentas gratuitas bastam para o escopo. Os requisitos partem do conhecimento do domínio; não há validação com usuários nesta versão. O envio de notificações pode ser simulado no MVP |
| **Grupos de entregas** | 1. API: módulos de identidade, profissionais e agendamentos. 2. Cache e mensageria com Redis. 3. Plataforma: Docker Compose, Nginx, pipeline, logs e métricas. 4. Documentação de arquitetura e de operação. 5. Gestão: backlog, board e versões |
| **Restrições** | Tecnologias exigidas: Redis, Nginx e Docker Compose. Prazo da disciplina. Custo zero com ferramentas e infraestrutura. Equipe reduzida |

### Quando e quanto?

| Bloco | Conteúdo |
|---|---|
| **Riscos** | Ver [Riscos](#riscos) |
| **Linha do tempo** | Por versão: 0.1.0 (MVP, entregue), 0.2.0 (notificações reais), 0.3.0 (pagamentos e agenda do profissional), 1.0.0 (produção). Detalhe no [plano de versões](versionamento.md#plano-de-versões) |
| **Custos** | Sem custo de licença: todas as ferramentas são de código aberto ou têm plano gratuito. O custo do projeto são as horas da equipe. Em produção, o custo é o de um servidor |

### Riscos

| Risco | Probabilidade | Impacto | Resposta |
|---|---|---|---|
| Perda de notificações, porque o Pub/Sub não guarda mensagens | Média | Médio | **Aceitar e mitigar:** nenhuma regra depende do evento; o log avisa quando não há assinante; evolução para entrega garantida prevista na versão 0.2.0 |
| Cache desatualizado mostrar horário ocupado como livre | Média | Baixo | **Mitigar:** invalidação a cada alteração, TTL curto e recusa pelo banco no momento de agendar |
| Dois agendamentos no mesmo horário | Baixa | Alto | **Evitar:** restrição de exclusão no banco, coberta por teste com requisições simultâneas |
| Quem avalia não conseguir executar o projeto | Média | Alto | **Mitigar:** um comando para subir, `.env.example` funcional, roteiro de demonstração e evidências já capturadas |
| Crescimento do escopo (pagamentos, interface web) | Alta | Médio | **Evitar:** itens fora do MVP ficam no backlog, em versões futuras |
| Exposição de dados pessoais | Baixa | Alto | **Mitigar:** senha com hash, e-mail mascarado nos logs, resposta sem dados desnecessários, banco em rede interna |
| Queda do servidor único | Média | Alto | **Aceitar e mitigar:** reinício automático, runbook e procedimento de backup |

## Fases do ciclo de vida

A metade preditiva segue as cinco fases. A execução, dentro delas, é conduzida pelo fluxo ágil.

| Fase | O que se faz neste projeto | Artefatos | Critério de saída |
|---|---|---|---|
| **Iniciação** | Definir o problema, o objetivo e quem é afetado. Classificar o contexto e escolher a abordagem | Blocos "Por quê" e "Quem" do PM Canvas; [análise com Cynefin](cynefin.md) | Objetivo SMART escrito e abordagem definida |
| **Planejamento** | Detalhar o escopo em épicos e user stories e priorizar. Decidir a arquitetura. Definir os atributos de qualidade. Planejar as versões e os riscos | [Product Backlog](product-backlog.md); [C4](../arquitetura/c4.md), [ADRs](../arquitetura/adr/README.md) e [DDD](../arquitetura/ddd/context-map.md); [Quality Scenarios](../arquitetura/quality-scenarios.md) e [SLOs](../arquitetura/slo-sli.md); [plano de versões](versionamento.md#plano-de-versões); riscos do canvas | Backlog da versão priorizado, com critérios de aceite; decisões de arquitetura registradas |
| **Execução** | Implementar os itens do backlog em fluxo Kanban, um incremento por vez, cada item até a definição de pronto | Código, testes, documentação e os itens movidos no board | Todos os itens da versão em "Concluído" |
| **Monitoramento e controle** | Acompanhar o board; usar o pipeline como controle de qualidade; tratar mudanças | Board do [Jira](jira/README.md); [pipeline](../../.github/workflows/ci-cd.yml); controle de mudanças descrito abaixo | Pipeline verde; nenhum item bloqueado sem tratamento |
| **Encerramento** | Fechar a versão, conferir as entregas contra a rubrica e registrar o que foi aprendido | [CHANGELOG](../../CHANGELOG.md); tag da versão; [mapa da rubrica](../../README.md#mapa-da-rubrica) | Versão publicada e entregas conferidas |

### Monitoramento e controle

| O que se controla | Como |
|---|---|
| Progresso | Itens por coluna no board e itens concluídos por versão |
| Qualidade | O pipeline recusa código com lint, tipos ou testes falhando. Um item só é concluído com os critérios de aceite verificados |
| Escopo | Mudança de escopo é um item novo no backlog, priorizado junto com os demais. Nada entra na versão em andamento sem sair outro item de tamanho parecido |
| Arquitetura | Mudança em decisão registrada exige um ADR novo, que substitui o anterior |
| Riscos | A tabela de riscos é revista ao fechar cada versão |
| Operação | Depois da entrada em produção: SLOs e orçamento de erro |

## Papéis e responsabilidades

| Papel | Responsabilidades | Responsável |
|---|---|---|
| **Gerente de projeto** | Manter o PM Canvas, o plano de versões e a tabela de riscos. Acompanhar prazo e escopo. Conduzir o encerramento de cada versão | Gabrielle Gobira Felsky Soratto |
| **Product Owner** | Escrever e priorizar as user stories. Definir os critérios de aceite. Aceitar ou recusar cada entrega | Gabrielle Gobira Felsky Soratto |
| **Analista de requisitos** | Levantar as regras do domínio e manter a linguagem ubíqua e os bounded contexts | Gabrielle Gobira Felsky Soratto |
| **Arquiteta de software** | Decidir e registrar a arquitetura (C4, ADRs). Definir atributos de qualidade e SLOs | Gabrielle Gobira Felsky Soratto |
| **Desenvolvedora** | Implementar, testar e documentar os itens. Manter o pipeline verde | Gabrielle Gobira Felsky Soratto |
| **Responsável por qualidade** | Verificar os critérios de aceite. Manter os testes automatizados e o roteiro de demonstração | Gabrielle Gobira Felsky Soratto |
| **Responsável por operação** | Deploy, monitoramento, runbook e resposta a incidentes | Gabrielle Gobira Felsky Soratto |

Separar os papéis, mesmo quando a mesma pessoa os acumula, deixa claro qual decisão está sendo
tomada em cada momento: priorizar (Product Owner) é diferente de estimar (Desenvolvedora) e de
aceitar a entrega (Product Owner, contra os critérios de aceite).

## Condução ágil: Kanban

O trabalho é puxado de um backlog priorizado e flui por um quadro com limite de trabalho em
andamento. Foi escolhido Kanban em vez de Scrum porque, com equipe reduzida, as cerimônias de
sprint acrescentam pouco, e o que importa é terminar um item antes de começar outro.

### Quadro

| Coluna | Significado | Limite |
|---|---|---|
| Backlog | Itens identificados e priorizados; os do topo são os selecionados para a versão atual | Sem limite |
| Em desenvolvimento | Item sendo implementado | 2 |
| Em revisão | Implementado; aguardando a verificação dos critérios de aceite e o pipeline | 2 |
| Concluído | Atende à definição de pronto | Sem limite |

### Políticas do fluxo

**Pronto para começar** (um item só sai do Backlog para "Em desenvolvimento" quando):

- está escrito como user story, com papel, necessidade e benefício, ou como tarefa técnica com resultado esperado;
- tem critérios de aceite verificáveis;
- está estimado e sem dependência em aberto.

**Definição de pronto** (um item só entra em "Concluído" quando):

- os critérios de aceite foram verificados, de preferência por teste automatizado;
- lint, checagem de tipos, testes unitários e de integração passam no pipeline;
- o OpenAPI e a documentação afetada estão atualizados;
- o CHANGELOG tem a entrada correspondente.

**Demais regras:**

- o limite de "Em desenvolvimento" é respeitado: para começar um item, outro precisa sair;
- item bloqueado recebe a marca de bloqueio e o motivo, e é tratado antes de puxar trabalho novo;
- bug encontrado em item concluído vira um item do tipo Bug, com prioridade sobre histórias novas.

### Cadências

| Cadência | Quando | O que acontece |
|---|---|---|
| Reposição | Ao abrir uma versão | Os itens da versão são priorizados e levados para o topo do Backlog |
| Acompanhamento | A cada sessão de trabalho | Atualização do status dos itens no board |
| Revisão da versão | Ao fechar uma versão | Demonstração com o [roteiro](../../scripts/demo.mjs), conferência dos critérios de aceite, tag e CHANGELOG |
| Retrospectiva | Ao fechar uma versão | O que manter e o que mudar no processo; revisão dos riscos |

### Métricas do fluxo

| Métrica | O que mostra | Onde obter |
|---|---|---|
| Itens concluídos por versão | Capacidade de entrega | Relatório de versões do Jira |
| Tempo de ciclo | Quanto um item leva de "Em desenvolvimento" até "Concluído" | Gráfico de controle do Jira |
| Itens em andamento | Se o limite está sendo respeitado | Board |
