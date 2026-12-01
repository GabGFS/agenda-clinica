# ADR 0001: Monólito modular hexagonal

- **Status:** Aceita
- **Data:** 2026-11-30

## Contexto

A Agenda Clínica tem quatro áreas de negócio com vocabulário e regras próprias: Identidade e
Acesso, Cadastro de profissionais, Agendamento e Notificações (ver o
[mapa de contextos](../ddd/context-map.md)).

O sistema é pequeno, tem um único time e uma carga modesta: a agenda de uma clínica. Ao mesmo
tempo, o núcleo (Agendamento) concentra regras que não podem vazar para o resto do código, e a
disciplina exige dois processos conversando por mensageria.

A decisão é como dividir o código e os processos, e como isolar o núcleo de cada módulo das
tecnologias (banco, cache e web).

## Decisão

Adotar um **monólito modular hexagonal**: um monólito modular no deploy, com cada módulo
organizado em portas e adaptadores (ports and adapters) por dentro.

**Monólito modular: como o código e os processos se dividem**

1. Um único código-fonte e uma única imagem Docker.
2. O código é dividido em módulos que espelham os bounded contexts, em `src/modules/`:
   `identidade`, `profissionais`, `agendamentos` e `notificacoes`. Cada módulo tem seus
   controllers, services, repositórios e DTOs.
3. Um módulo só fala com outro por uma interface explícita. O módulo `agendamentos` declara em
   [`portas.ts`](../../../src/modules/agendamentos/portas.ts) o que precisa dos outros, e a ligação
   é feita em um único lugar, a raiz de composição [`src/app.ts`](../../../src/app.ts).
4. A fronteira é verificada pelo lint: a regra `no-restricted-imports` em
   [`eslint.config.mjs`](../../../eslint.config.mjs) recusa `import` direto entre módulos. A única
   exceção é o contrato de eventos do Agendamento, que o módulo de Notificações consome.
5. Todos os módulos da API compartilham o mesmo banco PostgreSQL, mas cada tabela pertence a um
   módulo e só o repositório dele a altera.
6. A mesma imagem roda em dois processos: a **API** (`dist/server.js`) e o **worker** de
   notificações (`dist/worker.js`), que se comunicam por eventos no Redis Pub/Sub.

**Hexagonal: como cada módulo se organiza por dentro**

7. O núcleo de cada módulo (o domínio e o caso de uso no service) não conhece Express, PostgreSQL
   nem Redis. Ele conversa com o mundo por **portas** (interfaces), e os **adaptadores**
   implementam essas portas.
8. Portas que já estão no código: os repositórios (`AgendamentosRepository`,
   `ProfissionaisRepository`, `UsuariosRepository`), o `CacheStore`, o `PublicadorDeEventos`, o
   `Notificador` e as portas entre contextos em `portas.ts`.
9. Adaptadores: os controllers Express na entrada; na saída, os `Pg*` (PostgreSQL), o
   `RedisCacheStore` e o publicador/assinante de eventos (Redis), o `ServicoDeToken` (JWT) e o
   `NotificadorSimulado`.
10. Regra de dependência: os adaptadores dependem do núcleo, nunca o contrário. Trocar o
    PostgreSQL, o Redis ou a forma de notificar é trocar o adaptador, sem tocar no domínio.

## Alternativas consideradas

| Alternativa | Por que não |
|---|---|
| **Microsserviços** (um serviço e um banco por contexto) | Multiplica a operação (deploy, observabilidade, rede e consistência entre bancos) para resolver um problema de escala de time e de carga que o projeto não tem. Agendar exigiria transação distribuída ou saga entre Cadastro e Agendamento. |
| **Monólito em camadas** (pastas `controllers/`, `services/`, `repositories/` globais) | É o mais rápido de começar, mas mistura as regras dos contextos: qualquer service alcança qualquer tabela. Extrair um contexto depois vira reescrita. |

## Consequências

**Positivas**

- Um deploy, um pipeline e uma transação local para cada caso de uso.
- As fronteiras do domínio ficam visíveis na estrutura de pastas e protegidas por interfaces.
- O caminho para extrair um serviço já existe: o módulo `notificacoes` roda em processo separado
  e só depende do contrato de eventos. Extrair outro contexto é trocar o adaptador da porta em
  `src/app.ts` por uma chamada de rede.

**Negativas e riscos aceitos**

- Os módulos escalam juntos: não dá para escalar só o Agendamento.
- O isolamento de código é verificado pelo lint, mas o de dados não: o banco é um só. O modelo
  de leitura do agendamento faz `JOIN` com as tabelas de profissionais e de usuários para trazer
  os nomes. É um atalho de leitura consciente, que precisa virar chamada à porta se um contexto
  for extraído.
- Um defeito grave em um módulo derruba a API inteira. O worker fica isolado disso.

**Rever quando**

- houver mais de um time trabalhando em contextos diferentes; ou
- um contexto precisar de escala ou de ciclo de deploy próprios.
