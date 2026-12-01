# Bounded Contexts

Um bounded context é o limite dentro do qual um modelo e o seu vocabulário valem sem
ambiguidade. O projeto tem cinco: quatro implementados e um previsto.

| Contexto | Subdomínio | Módulo | Situação |
|---|---|---|---|
| [Agendamento](#agendamento) | Principal | [`src/modules/agendamentos/`](../../../src/modules/agendamentos/) | Implementado |
| [Cadastro](#cadastro) | Suporte | [`src/modules/profissionais/`](../../../src/modules/profissionais/) | Implementado |
| [Notificações](#notificações) | Suporte | [`src/modules/notificacoes/`](../../../src/modules/notificacoes/) | Implementado, com envio simulado |
| [Identidade e Acesso](#identidade-e-acesso) | Genérico | [`src/modules/identidade/`](../../../src/modules/identidade/) | Implementado |
| [Pagamentos](#pagamentos) | Genérico | | Previsto, fora do MVP |

As relações entre eles estão no [context map](context-map.md).

## Agendamento

**Propósito:** informar os horários livres de um profissional e controlar o ciclo de vida de
cada agendamento, sem permitir dois agendamentos ativos no mesmo período.

**Linguagem ubíqua**

| Termo | Significado neste contexto |
|---|---|
| Agendamento | Reserva de um período de um profissional para um paciente |
| Período | Intervalo com início e fim de uma consulta |
| Grade | Faixas semanais em que o profissional atende |
| Horário livre | Período da grade que nenhum agendamento ativo ocupa |
| Disponibilidade | Lista dos horários livres de um profissional em um dia |
| Agendamento ativo | Agendamento `PENDENTE` ou `CONFIRMADO`: ocupa o horário |
| Confirmar | A clínica aceita o pedido do paciente |
| Remarcar | Trocar o período de um agendamento ativo; exige nova confirmação |
| Cancelar | Encerrar o agendamento e liberar o horário |
| Concluir | Registrar que a consulta aconteceu |
| Antecedência mínima | Prazo de 120 minutos antes do início para o paciente cancelar ou remarcar |
| Janela de agendamento | Os próximos 90 dias, período em que a agenda está aberta |

**Responsabilidades**

- Calcular a disponibilidade a partir da grade e dos agendamentos ativos.
- Criar, confirmar, remarcar, cancelar e concluir agendamentos, aplicando as regras.
- Publicar um evento a cada mudança de estado.

**O que não faz:** não cadastra profissionais, não autentica usuários e não envia notificações.

**Dados que possui:** tabela `agendamentos`.

**Interface pública**

- API: `GET /profissionais/{id}/disponibilidade`, `POST /agendamentos`, `GET /agendamentos`,
  `GET /agendamentos/{id}` e `PATCH /agendamentos/{id}/confirmar`, `/concluir`, `/cancelar`,
  `/remarcar`.
- Eventos: `agendamento.criado`, `agendamento.confirmado`, `agendamento.remarcado`,
  `agendamento.cancelado`, `agendamento.concluido`.

O modelo tático deste contexto está em
[modelo-tatico-agendamento.md](modelo-tatico-agendamento.md).

## Cadastro

**Propósito:** manter os profissionais da clínica e a grade de atendimento de cada um.

**Linguagem ubíqua**

| Termo | Significado neste contexto |
|---|---|
| Profissional | Quem atende: nome, especialidade, registro no conselho e duração da consulta |
| Registro profissional | Número no conselho (CRM, CRP). Único |
| Faixa de atendimento | Dia da semana com hora de início e hora de fim, no fuso da clínica |
| Grade de atendimento | Conjunto das faixas de um profissional |
| Desativar | Tirar o profissional das listagens, preservando o histórico |

**Responsabilidades**

- Criar, alterar e desativar profissionais.
- Substituir a grade de atendimento, sem faixas sobrepostas no mesmo dia.
- Servir a lista e o detalhe de profissionais com cache.

**O que não faz:** não sabe quais horários estão ocupados.

**Dados que possui:** tabelas `profissionais` e `horarios_atendimento`.

**Interface pública**

- API: `GET`, `POST` em `/profissionais`; `GET`, `PATCH`, `DELETE` em `/profissionais/{id}`;
  `PUT /profissionais/{id}/horarios`.
- Para o Agendamento: leitura do profissional com a grade, pela porta `ConsultaDeProfissionais`.

## Notificações

**Propósito:** avisar o paciente sobre o que aconteceu com o agendamento dele.

**Linguagem ubíqua**

| Termo | Significado neste contexto |
|---|---|
| Notificação | Mensagem com destinatário, assunto e texto |
| Destinatário | E-mail do paciente, recebido no evento |
| Notificador | Meio de envio. Hoje é simulado: registra em log o que seria enviado |
| Tentativa | Cada envio de uma mesma notificação; são até 3, com espera crescente |

**Responsabilidades**

- Assinar os eventos de agendamento.
- Montar a mensagem de cada tipo de evento.
- Enviar, com novas tentativas em caso de falha.

**O que não faz:** não altera agendamentos e não acessa o banco. Roda em processo próprio
(worker).

**Dados que possui:** nenhum. Tudo o que usa vem no evento.

**Interface pública:** nenhuma. É apenas consumidor.

## Identidade e Acesso

**Propósito:** saber quem é o usuário e o que ele pode fazer.

**Linguagem ubíqua**

| Termo | Significado neste contexto |
|---|---|
| Usuário | Pessoa com e-mail e senha |
| Papel | `PACIENTE` ou `ADMIN` (a clínica) |
| Credenciais | E-mail e senha; a senha é guardada apenas como hash |
| Token | JWT assinado, com o id e o papel do usuário e prazo de validade |

**Responsabilidades**

- Cadastrar pacientes e criar o administrador inicial.
- Autenticar e emitir o token.
- Informar o perfil do usuário autenticado.

**O que não faz:** não conhece agendamentos nem profissionais.

**Dados que possui:** tabela `usuarios`.

**Interface pública**

- API: `POST /auth/registrar`, `POST /auth/login`, `GET /auth/perfil`.
- Para os outros contextos: o id e o papel dentro do token.

## Pagamentos

**Previsto, fora do MVP.** Não há código para este contexto.

**Propósito previsto:** cobrar a consulta e acompanhar o pagamento, integrando com um gateway
externo por uma camada anticorrupção. Assinaria `agendamento.confirmado` para gerar a cobrança
e `agendamento.cancelado` para o estorno.

## O mesmo nome, modelos diferentes

Os contextos existem para que um mesmo termo possa ter significados diferentes sem conflito.

| Termo | Identidade e Acesso | Cadastro | Agendamento | Notificações |
|---|---|---|---|---|
| **Paciente** | Usuário com papel `PACIENTE`, e-mail e hash de senha | Não existe | Um identificador: quem ocupa o horário | Destinatário: nome e e-mail |
| **Profissional** | Não existe | Cadastro completo, com registro no conselho e grade | Agenda: id, se está ativo, duração da consulta e faixas | Um nome para o texto da mensagem |
| **Horário** | Não existe | Faixa semanal em que o profissional atende | Período concreto, com data, livre ou ocupado | Data e hora formatadas no fuso da clínica |
