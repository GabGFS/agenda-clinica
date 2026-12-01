# Modelo tático: Entities, Value Objects e Aggregates

O detalhamento completo é o do contexto de **Agendamento**, o núcleo do domínio. Ao final há
um resumo dos agregados dos outros contextos implementados.

Código do modelo: [`src/modules/agendamentos/domain/`](../../../src/modules/agendamentos/domain/).

## Contexto de Agendamento

### Visão geral

| Bloco tático | Elemento | Arquivo |
|---|---|---|
| Aggregate | **Agendamento** | [`domain/agendamento.ts`](../../../src/modules/agendamentos/domain/agendamento.ts) |
| Entity (raiz do agregado) | `Agendamento` | idem |
| Value Object | `Periodo` | [`domain/periodo.ts`](../../../src/modules/agendamentos/domain/periodo.ts) |
| Value Object | `StatusAgendamento` | [`domain/status-agendamento.ts`](../../../src/modules/agendamentos/domain/status-agendamento.ts) |
| Value Object | `FaixaDeAtendimento` | [`domain/grade.ts`](../../../src/modules/agendamentos/domain/grade.ts) |
| Value Object | Identificadores: do agendamento, do profissional e do paciente | UUID em texto |
| Serviço de domínio | `gerarPeriodosDoDia`, `exigirDataNaJanela` | [`domain/grade.ts`](../../../src/modules/agendamentos/domain/grade.ts) |
| Políticas | Antecedência mínima e janela de agendamento | [`domain/politicas.ts`](../../../src/modules/agendamentos/domain/politicas.ts) |
| Eventos de domínio | `agendamento.criado` e outros quatro | [`eventos.ts`](../../../src/modules/agendamentos/eventos.ts) |
| Repositório | `AgendamentosRepository` | [`agendamentos.repository.ts`](../../../src/modules/agendamentos/agendamentos.repository.ts) |
| Serviços de aplicação | `AgendamentosService`, `DisponibilidadeService` | [`agendamentos.service.ts`](../../../src/modules/agendamentos/agendamentos.service.ts), [`disponibilidade.service.ts`](../../../src/modules/agendamentos/disponibilidade.service.ts) |

### Aggregate: Agendamento

O agregado é a unidade de consistência: tudo dentro dele é alterado junto, em uma transação, e
sempre pela raiz.

| Aspecto | Definição |
|---|---|
| Raiz | Entity `Agendamento` |
| Conteúdo | A raiz e os Value Objects `Periodo` e `StatusAgendamento` |
| Limite | Um agendamento. Profissional e paciente ficam fora: são agregados de outros contextos, referenciados só pelo id |
| Tamanho | Pequeno de propósito: uma linha da tabela `agendamentos`. Alterar um agendamento nunca bloqueia outro |
| Persistência | Um repositório para o agregado, que grava e lê a raiz inteira |
| Concorrência | Versão otimista: a gravação só acontece se a versão lida ainda for a atual |

A regra "um profissional não tem dois agendamentos ativos sobrepostos" envolve **vários**
agregados. Ela não cabe dentro de um agendamento e, por isso, é garantida pelo banco, com uma
restrição de exclusão ([ADR 0002](../adr/0002-banco-de-dados-postgresql.md)).

### Entity: Agendamento

Tem identidade própria (`id`), que não muda enquanto os atributos mudam ao longo do tempo.
Dois agendamentos com os mesmos dados e ids diferentes são agendamentos diferentes.

| Atributo | Tipo | Observação |
|---|---|---|
| `id` | UUID | Identidade, gerada na criação |
| `profissionalId` | UUID | Referência ao agregado Profissional (contexto de Cadastro) |
| `pacienteId` | UUID | Referência ao agregado Usuário (contexto de Identidade e Acesso) |
| `periodo` | `Periodo` | Value Object |
| `status` | `StatusAgendamento` | Value Object |
| `observacao` | texto ou nulo | Informada pelo paciente |
| `motivoCancelamento` | texto ou nulo | Preenchido no cancelamento |
| `versao` | inteiro | Controle de concorrência otimista |

O estado só muda pelos métodos da entidade. Não existem setters.

| Comportamento | Pré-condições (invariantes verificadas) | Efeito | Evento registrado |
|---|---|---|---|
| `Agendamento.agendar(...)` | O início é futuro | Cria com status `PENDENTE` | `agendamento.criado` |
| `confirmar()` | Status `PENDENTE` | Status `CONFIRMADO` | `agendamento.confirmado` |
| `cancelar(...)` | Agendamento ativo. Se for o paciente: 120 minutos de antecedência | Status `CANCELADO`, grava o motivo | `agendamento.cancelado` |
| `remarcar(...)` | Agendamento ativo; novo início futuro; período diferente do atual. Se for o paciente: 120 minutos de antecedência | Troca o período; status volta a `PENDENTE` | `agendamento.remarcado`, com o início anterior |
| `concluir(...)` | Status `CONFIRMADO`; o horário de início já passou | Status `CONCLUIDO` | `agendamento.concluido` |

Quando uma pré-condição falha, o método lança `RegraDeNegocio` (HTTP 422) e o estado não muda.

### Value Objects

Não têm identidade, são imutáveis e são comparados pelo valor.

**`Periodo`**

| Aspecto | Definição |
|---|---|
| Atributos | `inicio` e `fim` (instantes) |
| Invariante | `fim` depois de `inicio`; datas válidas. É impossível construir um período inválido: o construtor é privado e a fábrica `Periodo.criar` valida |
| Imutabilidade | Objeto congelado. Remarcar troca o `Periodo` inteiro por outro |
| Comportamento | `sobrepoe(outro)`, `igualA(outro)`, `duracaoEmMinutos`, `minutosAte(instante)` |
| Convenção | Fechado no início e aberto no fim: 09:00 a 09:50 e 09:50 a 10:40 não se sobrepõem |

**`StatusAgendamento`**

| Aspecto | Definição |
|---|---|
| Valores | `PENDENTE`, `CONFIRMADO`, `CANCELADO`, `CONCLUIDO` |
| Ativos | `PENDENTE` e `CONFIRMADO` ocupam o horário |
| Finais | `CANCELADO` e `CONCLUIDO` não têm transição de saída |

![Estados do agendamento](../diagramas/estados-agendamento.png)

Fonte: [`../diagramas/estados-agendamento.mmd`](../diagramas/estados-agendamento.mmd)

**`FaixaDeAtendimento`**

| Aspecto | Definição |
|---|---|
| Atributos | `diaSemana` (1 = segunda, 7 = domingo), `horaInicio` e `horaFim` (HH:mm no fuso da clínica) |
| Origem | Vem do contexto de Cadastro, pela camada anticorrupção. O Agendamento só lê |

**Identificadores**

O id do agendamento, do profissional e do paciente são UUIDs representados como texto, sem
classe própria. O formato é validado na entrada, pelos DTOs.

### Serviços de domínio

Lógica do domínio que não pertence a uma única entidade.

| Serviço | O que faz |
|---|---|
| `gerarPeriodosDoDia(data, faixas, duracao, fuso)` | Função pura. Transforma a grade semanal nos períodos de consulta de um dia. Uma faixa das 08:00 às 10:00 com consultas de 50 minutos gera 08:00 e 08:50; 09:40 não entra porque passaria do fim da faixa |
| `exigirDataNaJanela(data, agora, fuso)` | Recusa datas passadas e datas além de 90 dias |

### Políticas

| Política | Valor | Aplicada em |
|---|---|---|
| Antecedência mínima do paciente | 120 minutos | `cancelar` e `remarcar`, quando quem age é o paciente. A clínica não tem o limite |
| Janela de agendamento | 90 dias | Consulta de disponibilidade, `agendar` e `remarcar` |

### Eventos de domínio

A entidade registra o evento ao mudar de estado. O serviço de aplicação publica depois que o
repositório gravou ([ADR 0004](../adr/0004-eventos-com-redis-pubsub.md)).

| Evento | Quando | Dados além do agendamento |
|---|---|---|
| `agendamento.criado` | Paciente ou clínica cria o agendamento | |
| `agendamento.confirmado` | A clínica confirma | |
| `agendamento.remarcado` | O período é trocado | `inicioAnterior` |
| `agendamento.cancelado` | Paciente ou clínica cancela | `motivoCancelamento` |
| `agendamento.concluido` | A clínica registra a consulta realizada | |

Todo evento leva: id do agendamento, status, início, fim, profissional (id e nome) e paciente
(id, nome e e-mail).

### Repositório

`AgendamentosRepository` é a interface do domínio para persistência. A implementação
`PgAgendamentosRepository` usa PostgreSQL; os testes unitários usam uma implementação em
memória.

| Operação | Uso |
|---|---|
| `inserir(agendamento)`, `atualizar(agendamento)` | Gravam a raiz inteira. `atualizar` confere a versão |
| `buscarPorId(id)` | Reconstitui o agregado |
| `periodosOcupados(profissionalId, de, ate)` | Base do cálculo de disponibilidade |
| `buscarDetalhe(id)`, `listar(filtro)` | Modelo de leitura, com os nomes de profissional e paciente |

### Serviços de aplicação

Orquestram os casos de uso, sem regra de negócio própria: carregam o agregado, chamam o método
da entidade, gravam, invalidam o cache e publicam os eventos.

| Serviço | Casos de uso |
|---|---|
| `AgendamentosService` | Agendar, listar, buscar, confirmar, concluir, cancelar e remarcar |
| `DisponibilidadeService` | Consultar os horários livres de um profissional em um dia |

### Onde cada invariante é garantida

| Invariante | Garantida por | Teste |
|---|---|---|
| Período com fim depois do início | `Periodo.criar` e `CHECK` no banco | [`dominio.test.ts`](../../../tests/unit/agendamentos/dominio.test.ts) |
| Só se agenda no futuro | `Agendamento.agendar` | idem |
| O horário pertence à grade do profissional | `AgendamentosService` com `gerarPeriodosDoDia` | [`agendamentos.service.test.ts`](../../../tests/unit/agendamentos/agendamentos.service.test.ts) |
| Sem agendamentos ativos sobrepostos para o mesmo profissional | Restrição `EXCLUDE` no banco | [`api.test.ts`](../../../tests/integration/api.test.ts), requisições simultâneas |
| Transições de status válidas | Métodos da entidade | [`dominio.test.ts`](../../../tests/unit/agendamentos/dominio.test.ts) |
| Antecedência mínima do paciente | `cancelar` e `remarcar` | idem |
| Paciente só alcança os próprios agendamentos | `AgendamentosService` | [`agendamentos.service.test.ts`](../../../tests/unit/agendamentos/agendamentos.service.test.ts) |
| Alterações concorrentes no mesmo agendamento não se sobrescrevem | Coluna `versao`, conferida em `atualizar` | [`api.test.ts`](../../../tests/integration/api.test.ts), concorrência otimista |

## Agregados dos outros contextos

| Contexto | Aggregate (raiz) | Entities | Value Objects |
|---|---|---|---|
| Cadastro | **Profissional** | `Profissional` | `HorarioAtendimento` (faixa da grade: dia da semana, hora de início e hora de fim). A grade é substituída inteira, nunca editada faixa a faixa |
| Identidade e Acesso | **Usuário** | `Usuario` | `Papel` (`ADMIN` ou `PACIENTE`); e-mail normalizado em minúsculas |
| Notificações | Não tem agregado persistido | | `Notificacao` (destinatário, assunto e mensagem) |

Nesses contextos o modelo é simples, com pouca regra, e a implementação usa repositório e
service diretamente, sem classes de domínio ricas. O investimento em modelagem tática foi
concentrado no núcleo.
