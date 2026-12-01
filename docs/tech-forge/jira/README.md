# Gestão do trabalho no Jira

Como o trabalho do projeto é organizado no Jira e como carregar nele o
[Product Backlog](../product-backlog.md).

**Situação:** o board existe no Jira (espaço Agenda Clínica, chave `AC`, quadro Kanban) com os 50
itens do backlog importados do CSV, cada um ligado ao seu épico, com etiquetas, prioridade e
responsável. As versões ainda não foram cadastradas no Jira: a coluna `Fix Version` ficou fora da
importação, e a versão de cada item está no [Product Backlog](../product-backlog.md) e no CSV.

O arquivo [`backlog-jira.csv`](backlog-jira.csv) contém os 50 itens do backlog, prontos para
importação: 7 épicos, 20 histórias, 20 tarefas e 3 bugs, com descrição, critérios de aceite,
prioridade, pontos, versão, status e ligação com o épico.

## Organização do projeto no Jira

| Configuração | Valor |
|---|---|
| Tipo de projeto | Software, modelo Kanban |
| Nome e chave | Agenda Clínica, chave `AC` |
| Colunas do quadro | Backlog, Em desenvolvimento, Em revisão, Concluído |
| Limites de trabalho em andamento | Em desenvolvimento: 2. Em revisão: 2 |
| Tipos de item | Epic, História, Tarefa e Bug |
| Versões | `0.1.0`, `0.2.0`, `0.3.0` e `1.0.0`, conforme o [plano de versões](../versionamento.md#plano-de-versões) |

O significado de cada coluna, a definição de pronto e as demais políticas do fluxo estão em
[Condução ágil: Kanban](../ciclo-de-vida.md#condução-ágil-kanban).

### Campos usados em cada item

| Campo | Uso |
|---|---|
| Resumo | Título curto do item |
| Descrição | História: "Como, quero, para" e os critérios de aceite. Tarefa: o resultado esperado. Bug: defeito, causa e correção |
| Tipo | História para valor ao usuário; Tarefa para trabalho técnico; Bug para defeito |
| Pai | O épico a que o item pertence |
| Prioridade | High para Must, Medium para Should, Low para Could |
| Etiquetas | O id do item no backlog (`US-08`, `TS-04`, `BUG-01`) e a classe MoSCoW (`must`, `should`) |
| Pontos | Estimativa de tamanho |
| Versão de correção | A versão parcial em que o item é entregue |
| Responsável | Quem está com o item |
| Status | A coluna em que o item está |

## Como carregar o backlog

1. Criar um site Jira e um projeto com a organização da tabela acima. O plano gratuito do Jira
   atende até 10 usuários.
2. No quadro, criar a coluna "Em revisão" e ajustar os nomes das demais.
3. Abrir a importação de CSV. Ela fica nas configurações do Jira, em sistema, importação de
   sistema externo, e também no menu da lista de itens do projeto. Os nomes dos menus variam
   entre versões do Jira.
4. Selecionar o arquivo `backlog-jira.csv`, com codificação UTF-8 e vírgula como delimitador.
5. Mapear as colunas:

   | Coluna do CSV | Campo do Jira |
   |---|---|
   | `Work item ID` | Work item ID (identificador usado só para ligar pai e filho) |
   | `Work type` | Tipo do item |
   | `Summary` | Resumo |
   | `Description` | Descrição |
   | `Priority` | Prioridade |
   | `Labels` (duas colunas) | Etiquetas |
   | `Fix Version` | Versões de correção |
   | `Status` | Status |
   | `Parent` | Pai |
   | `Story Points` | Pontos (em alguns projetos o campo se chama estimativa em story points) |

6. Mapear os valores: `Epic`, `Story`, `Task` e `Bug` para os tipos do projeto; `Concluído` e
   `Backlog` para os status do quadro.
7. Conferir a prévia e concluir.

Regras do importador que o arquivo já respeita:

- a primeira linha é o cabeçalho, e `Summary` é a única coluna obrigatória;
- cada item tem um número único em `Work item ID`, e a coluna `Parent` aponta para o número do épico;
- todo épico aparece antes dos itens que pertencem a ele;
- mais de um valor no mesmo campo usa colunas repetidas, como as duas colunas `Labels`;
- o status de cada linha precisa existir no fluxo do projeto antes da importação.

Depois de importar:

1. Atribuir os itens ao responsável, com a edição em massa.
2. Conferir a página de versões: as quatro versões devem existir, com os itens ligados.
3. Marcar a versão `0.1.0` como lançada quando a tag `v0.1.0` for criada.

## Uso no dia a dia

| Momento | O que fazer no Jira |
|---|---|
| Surgiu uma necessidade | Criar o item no Backlog, com tipo, descrição e épico |
| Abrir uma versão | Priorizar o Backlog, deixando no topo os itens que cabem na versão |
| Começar um item | Assumir como responsável e mover para "Em desenvolvimento", respeitando o limite da coluna |
| Durante o trabalho | Citar a chave do item nos commits e no pull request (`AC-21`) |
| Implementação pronta | Mover para "Em revisão" e verificar os critérios de aceite |
| Critérios atendidos e pipeline verde | Mover para "Concluído" |
| Item bloqueado | Marcar o bloqueio e comentar o motivo |
| Defeito encontrado | Criar um item do tipo Bug, ligado ao item de origem |
| Fechar uma versão | Conferir que todos os itens estão concluídos e marcar a versão como lançada |

## O que o board deve mostrar

| Evidência | Onde aparece no Jira |
|---|---|
| Itens criados e organizados por tipo (histórias, tarefas e bugs) e por épico | Lista de itens e Backlog |
| Fluxo de trabalho e status atual de cada item | Quadro Kanban |
| Atribuição | Campo "Responsável" de cada item |
| Atualizações de status ao longo do tempo | Histórico de cada item e diagrama de fluxo cumulativo |
| Critérios de aceite | Descrição de cada história |
| Versões parciais | Página de versões, com os itens de cada uma (ainda não cadastrada; hoje a versão de cada item está no Product Backlog) |
