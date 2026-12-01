# Análise do contexto com Cynefin e escolha da abordagem

## O framework

O Cynefin classifica uma situação pela relação entre causa e efeito e indica como agir em cada caso.

| Domínio | Causa e efeito | Como agir | Tipo de prática | Abordagem de gestão que combina |
|---|---|---|---|---|
| **Simples** (também chamado Claro) | Evidente para qualquer pessoa | Perceber, categorizar, responder | Melhor prática | Preditiva, com processo padronizado |
| **Complicado** | Existe, mas exige análise ou especialista. Pode haver mais de uma resposta certa | Perceber, analisar, responder | Boa prática | Preditiva ou híbrida, com planejamento feito por quem conhece |
| **Complexo** | Só fica clara depois que acontece | Sondar, perceber, responder | Prática emergente | Ágil: ciclos curtos, experimento e adaptação |
| **Caótico** | Não há relação perceptível | Agir, perceber, responder | Prática inédita | Ação imediata para estabilizar; a gestão vem depois |

## O projeto

**Agenda Clínica:** API de agendamento de consultas, com cadastro de profissionais e grades,
consulta de disponibilidade, ciclo de vida do agendamento e notificação ao paciente.

Condições em que o projeto acontece:

- **Escopo e critérios de avaliação fixos**, definidos pela rubrica de três disciplinas.
- **Tecnologias de base definidas:** Redis para cache e mensageria, Nginx como proxy reverso e
  Docker Compose.
- **Prazo fixo**, o da entrega do trabalho.
- **Equipe reduzida.**
- **Sem usuários reais nesta versão:** os requisitos vêm do conhecimento do domínio de
  agendamento de clínicas, não de validação em campo.

## Análise por aspecto

| Aspecto | O que se observa no projeto | Domínio |
|---|---|---|
| Requisitos funcionais | Agendar, remarcar, cancelar e confirmar são operações conhecidas, com produtos de mercado como referência. As regras (grade, antecedência, conflito) são poucas e estáveis | Complicado |
| Escopo e prazo | Fixados de fora, pela rubrica e pelo calendário | Simples |
| Arquitetura | Cada decisão tem mais de uma resposta válida e pede análise de quem conhece: monólito modular ou microsserviços, PostgreSQL ou MySQL, cache-aside ou write-through, Pub/Sub ou Streams. As decisões foram resolvidas por análise e registradas em [ADRs](../arquitetura/adr/README.md) | Complicado |
| Concorrência e consistência | Dois pacientes no mesmo horário; cache divergente do banco. As causas são conhecidas e as soluções são projetáveis: restrição no banco, invalidação e TTL | Complicado |
| Tecnologias | Node.js, PostgreSQL, Redis, Nginx e Docker são maduras e documentadas. A incerteza é de configuração, não de viabilidade | Complicado |
| Comportamento do paciente | Quanto de antecedência é razoável exigir, qual aviso reduz faltas, se o paciente prefere agendar sozinho. Só se descobre observando o uso | Complexo |
| Integrações futuras | Provedor de e-mail e gateway de pagamento têm comportamento próprio, mas documentado e analisável | Complicado |
| Incidente em produção | Durante uma queda a prioridade é estabilizar, antes de entender a causa | Caótico, de forma passageira |

## Classificação

**O projeto está no domínio Complicado, com um bolsão Complexo no comportamento do usuário.**

Por que **Complicado**:

- Causa e efeito existem e são descobertos por análise. A maior parte do trabalho foi escolher
  entre alternativas válidas, e cada escolha tem justificativa escrita e consequências previstas.
- Há boas práticas aplicáveis: cache-aside, publicação de eventos, proxy reverso, DDD, C4, SLOs.
  Nenhuma delas precisou ser inventada.
- O resultado é previsível. Os comportamentos esperados foram escritos como testes
  automatizados antes de qualquer uso real, o que não seria possível em um problema complexo.

Por que não os outros domínios:

| Domínio | Por que não é o dominante |
|---|---|
| Simples | Não existe uma única melhor prática a aplicar sem pensar. A escolha do banco, da estratégia de cache e do tipo de mensageria dependeu de análise de consequências |
| Complexo | O problema e a forma da solução são conhecidos desde o início. Não foi preciso experimentar para descobrir que sistema construir. A parte complexa existe, mas é uma parcela: o comportamento do paciente |
| Caótico | Não há crise nem urgência que impeça planejar. O caos aparece só em incidentes, e para isso existe o [runbook](../entrega-continua/runbook-incidentes.md), cuja primeira regra é agir para estabilizar |

## Abordagem escolhida: híbrida

Um contexto complicado favorece planejar com análise antes de executar. O bolsão complexo e a
entrega em partes pedem ciclos curtos. A abordagem **híbrida** usa cada uma onde ela serve.

| Decisão de gestão | Tratamento | Por quê |
|---|---|---|
| Objetivo, escopo, restrições e riscos | **Preditivo:** definidos no início, no [PM Canvas](ciclo-de-vida.md#pm-canvas) | São conhecidos e fixos. Replanejar a cada ciclo seria desperdício |
| Arquitetura | **Preditivo:** C4, DDD e ADRs antes da implementação de cada parte | Decisão de arquitetura é cara de desfazer e pode ser analisada de antemão |
| Marcos de entrega | **Preditivo:** [plano de versões](versionamento.md#plano-de-versões) | Dá previsibilidade para quem avalia e para quem usa |
| Execução do trabalho | **Ágil:** backlog priorizado e fluxo Kanban, com limite de trabalho em andamento | Permite reordenar o trabalho sem refazer o plano, e mostra o progresso |
| Requisitos | **Ágil:** [user stories com critérios de aceite](product-backlog.md) | O critério de aceite vira teste e fecha a história de forma verificável |
| Entregas | **Ágil:** incrementos pequenos, cada versão é um software que funciona | Reduz o risco de integrar tudo no fim |
| Comportamento do paciente | **Ágil, por experimento:** cada hipótese entra no backlog como uma entrega pequena e mensurável | É a parte complexa: só o uso responde. Exemplo: medir as faltas com e sem lembrete antes de investir em um canal de notificação |

O que essa escolha produz:

- Do lado preditivo: [PM Canvas, fases do ciclo de vida e papéis](ciclo-de-vida.md).
- Do lado ágil: [Product Backlog](product-backlog.md), fluxo Kanban no
  [Jira](jira/README.md) e [versões parciais](versionamento.md).

## Quando reavaliar

A classificação vale para as condições descritas acima. Ela deve ser refeita se:

- o sistema passar a ter usuários reais e uma clínica como cliente. Os requisitos passam a
  mudar com o uso, o domínio dominante vira **Complexo** e a gestão deve se tornar
  predominantemente ágil, com revisão a cada entrega junto do cliente;
- entrar uma integração sem documentação confiável ou uma exigência regulatória ainda sem
  interpretação clara.
