# Context Map: domínio, subdomínios e relação entre os contextos

## Domínio

**Gestão da agenda de uma clínica:** oferecer aos pacientes os horários de atendimento dos
profissionais e controlar cada agendamento, do pedido até a consulta realizada ou cancelada.

## Subdomínios

| Subdomínio | Tipo | Por que essa classificação | Bounded context |
|---|---|---|---|
| **Agendamento** | Principal (core) | É a razão de existir do sistema e onde estão as regras que o diferenciam: disponibilidade, conflito de horário, antecedência, ciclo de vida. Recebe o maior investimento de modelagem. | Agendamento |
| **Cadastro de profissionais** | Suporte | Necessário para o núcleo funcionar (quem atende, quando e por quanto tempo), mas sem regra complexa: é essencialmente manutenção de cadastro. | Cadastro |
| **Notificações** | Suporte | Avisa o paciente sobre o que aconteceu com o agendamento. Apoia o núcleo e depende dele, sem decidir nada. | Notificações |
| **Identidade e acesso** | Genérico | Cadastro de usuário, login e papéis são um problema comum a qualquer sistema, com solução conhecida. Pode ser trocado por um provedor de identidade pronto. | Identidade e Acesso |
| **Pagamentos** | Genérico | A cobrança é resolvida por gateways de mercado. **Previsto, fora do MVP:** o contexto está mapeado, mas não implementado. | Pagamentos |

Cada subdomínio corresponde a um bounded context, descrito em
[bounded-contexts.md](bounded-contexts.md).

## Mapa

![Context map da Agenda Clínica](../diagramas/context-map.png)

Fonte: [`../diagramas/context-map.mmd`](../diagramas/context-map.mmd)

No mapa, **U** é o contexto a montante (upstream, quem fornece) e **D** é o contexto a jusante
(downstream, quem consome). A seta aponta de U para D. Linhas tracejadas são relações previstas.

## Relações

| A montante (U) | A jusante (D) | Padrão | Como aparece no código |
|---|---|---|---|
| Cadastro | Agendamento | **Cliente e fornecedor**, com **camada anticorrupção** no Agendamento | O Agendamento declara o que precisa em [`portas.ts`](../../../src/modules/agendamentos/portas.ts) (`ConsultaDeProfissionais`, `AgendaDoProfissional`). Um adaptador em [`src/app.ts`](../../../src/app.ts) traduz o profissional do Cadastro para esse formato. O Agendamento não importa nada do módulo de Cadastro. |
| Identidade e Acesso | Agendamento | **Conformista** | O Agendamento aceita o modelo da Identidade como ele é: o id e o papel que vêm no token JWT. A porta `ConsultaDePacientes` só confirma que um id pertence a um paciente. |
| Identidade e Acesso | Cadastro | **Conformista** | O Cadastro usa o papel `ADMIN` do token para autorizar as alterações. |
| Agendamento | Notificações | **Linguagem publicada** | O Agendamento publica eventos com contrato versionado ([`eventos.ts`](../../../src/modules/agendamentos/eventos.ts)) no Redis Pub/Sub. Notificações assina e se adapta ao contrato. É a única dependência de código permitida entre módulos. |
| Agendamento | Pagamentos | **Linguagem publicada** (previsto) | Pagamentos assinaria `agendamento.confirmado` para gerar a cobrança. |
| Gateway de pagamento (externo) | Pagamentos | **Camada anticorrupção** (previsto) | O modelo do gateway ficaria isolado dentro do contexto de Pagamentos. |

### Por que esses padrões

- **Camada anticorrupção entre Cadastro e Agendamento.** O núcleo não deve mudar porque o
  cadastro ganhou um campo. O Agendamento enxerga só `id`, `nome`, `ativo`, `duracaoConsultaMin`
  e `horarios`.
- **Conformista com a Identidade.** O modelo de identidade é pequeno e estável (id e papel).
  Traduzir não traria ganho.
- **Linguagem publicada para Notificações.** O Agendamento não sabe quem reage às suas
  mudanças. Um consumidor novo assina os canais sem que o núcleo seja alterado.

## Núcleo técnico compartilhado

`src/shared/` reúne código sem conceito de negócio, usado por todos os módulos: erros, logger,
cache, publicação e assinatura de eventos, resiliência e segurança. Não é um contexto do
domínio. O lint impede que ele dependa de `src/modules/`.

## Integração entre os contextos em tempo de execução

| Integração | Mecanismo | Sincronia |
|---|---|---|
| Agendamento consulta Cadastro e Identidade | Chamada em processo, pela porta | Síncrona |
| Agendamento avisa Notificações | Evento no Redis Pub/Sub, entre processos | Assíncrona |

A decisão de manter os contextos no mesmo processo está no
[ADR 0001](../adr/0001-monolito-modular.md).
