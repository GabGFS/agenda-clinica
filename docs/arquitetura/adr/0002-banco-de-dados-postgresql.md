# ADR 0002: PostgreSQL como banco de dados

- **Status:** Aceita
- **Data:** 2026-11-30

## Contexto

Os dados do sistema são relacionais: um agendamento liga um paciente a um profissional em um
período, e a grade de atendimento pertence ao profissional.

O requisito que mais pesa na escolha é a **invariante central do domínio**: um profissional
não pode ter dois agendamentos ativos com períodos sobrepostos, mesmo quando duas pessoas
tentam o mesmo horário no mesmo instante. Verificar isso só na aplicação (consultar e depois
inserir) deixa uma janela de corrida entre as duas operações.

Outros requisitos: transações ACID, datas com fuso horário, custo zero de licença e execução
simples em container.

## Decisão

Usar **PostgreSQL 16** como único banco de dados e fonte de verdade.

A invariante é garantida no próprio banco por uma restrição de exclusão
([`migrations/001_esquema_inicial.sql`](../../../migrations/001_esquema_inicial.sql)):

```sql
CONSTRAINT agendamentos_sem_sobreposicao EXCLUDE USING gist (
  profissional_id WITH =,
  tstzrange(inicio, fim, '[)') WITH &&
) WHERE (status IN ('PENDENTE', 'CONFIRMADO'))
```

O banco recusa qualquer `INSERT` ou `UPDATE` que crie sobreposição para o mesmo profissional
entre agendamentos ativos. O repositório traduz o erro `23P01` em `409 Conflito`. Um teste de
integração dispara duas requisições simultâneas para o mesmo horário e confere que exatamente
uma é aceita
([`tests/integration/api.test.ts`](../../../tests/integration/api.test.ts)).

O acesso usa o driver `pg` com SQL escrito à mão e consultas parametrizadas, sem ORM. As
migrações são arquivos `.sql` versionados, aplicados na subida da API sob um advisory lock.

## Alternativas consideradas

| Alternativa | Por que não |
|---|---|
| **MySQL 8** | Atende ao modelo relacional e às transações, mas não tem restrição de exclusão por intervalo. A invariante teria de ser garantida com bloqueio explícito (`SELECT ... FOR UPDATE`) ou com uma tabela de slots, o que move a regra para a aplicação. |
| **MongoDB** | O modelo de documentos não traz ganho para dados relacionais e fortemente consistentes. A unicidade por intervalo também ficaria por conta da aplicação. |
| **SQLite** | Simples de operar, mas é um arquivo local: não serve a mais de uma instância da API e não tem tipo de intervalo nem restrição de exclusão. |
| **ORM (Prisma, TypeORM)** | Acelera o CRUD, mas esconde o SQL justamente onde ele importa aqui (restrição `EXCLUDE`, índices parciais, `json_agg`). Com poucas tabelas, SQL direto é menos código e menos dependência. |

## Consequências

**Positivas**

- A regra mais crítica do negócio não depende de a aplicação acertar a concorrência.
- `timestamptz` guarda instantes sem ambiguidade de fuso; a conversão para o fuso da clínica
  acontece na aplicação.
- Controle de concorrência otimista simples (coluna `versao`) para alterações no mesmo agendamento.

**Negativas e riscos aceitos**

- A restrição depende da extensão `btree_gist`. Ela vem na imagem oficial do PostgreSQL e é
  criada pela migração, mas precisa existir no ambiente de destino.
- SQL escrito à mão não é verificado em tempo de compilação. A cobertura vem dos testes de
  integração, que rodam contra um PostgreSQL real.
- Migração na subida da API é adequada a um banco pequeno. Com várias instâncias e migrações
  longas, a migração deve virar um passo próprio do pipeline.

**Rever quando**

- o volume exigir réplicas de leitura ou particionamento; ou
- as migrações passarem a levar mais que alguns segundos.
