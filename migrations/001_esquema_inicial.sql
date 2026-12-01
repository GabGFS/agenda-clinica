-- Agenda Clínica: esquema inicial.
-- Cada arquivo desta pasta é aplicado uma única vez, em ordem, dentro de uma transação
-- (ver src/shared/database/migracoes.ts).

-- btree_gist permite combinar igualdade (profissional_id) e sobreposição de intervalo
-- (tstzrange) na mesma restrição EXCLUDE.
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Contexto Identidade e Acesso -------------------------------------------------
CREATE TABLE usuarios (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  nome       text        NOT NULL,
  email      text        NOT NULL,
  senha_hash text        NOT NULL,
  papel      text        NOT NULL CHECK (papel IN ('ADMIN', 'PACIENTE')),
  telefone   text,
  criado_em  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT usuarios_email_unico UNIQUE (email)
);

-- Contexto Cadastro ------------------------------------------------------------
CREATE TABLE profissionais (
  id                    uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  nome                  text        NOT NULL,
  especialidade         text        NOT NULL,
  registro_profissional text        NOT NULL,
  duracao_consulta_min  integer     NOT NULL CHECK (duracao_consulta_min BETWEEN 10 AND 240),
  ativo                 boolean     NOT NULL DEFAULT true,
  criado_em             timestamptz NOT NULL DEFAULT now(),
  atualizado_em         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT profissionais_registro_unico UNIQUE (registro_profissional)
);

-- Grade semanal de atendimento. dia_semana segue a ISO 8601: 1 = segunda, 7 = domingo.
CREATE TABLE horarios_atendimento (
  id              uuid     PRIMARY KEY DEFAULT gen_random_uuid(),
  profissional_id uuid     NOT NULL REFERENCES profissionais (id) ON DELETE CASCADE,
  dia_semana      smallint NOT NULL CHECK (dia_semana BETWEEN 1 AND 7),
  hora_inicio     time     NOT NULL,
  hora_fim        time     NOT NULL,
  CONSTRAINT horarios_faixa_valida CHECK (hora_fim > hora_inicio)
);

CREATE INDEX horarios_atendimento_profissional_idx
  ON horarios_atendimento (profissional_id, dia_semana);

-- Contexto Agendamento (core) --------------------------------------------------
CREATE TABLE agendamentos (
  id                  uuid        PRIMARY KEY,
  profissional_id     uuid        NOT NULL REFERENCES profissionais (id),
  paciente_id         uuid        NOT NULL REFERENCES usuarios (id),
  inicio              timestamptz NOT NULL,
  fim                 timestamptz NOT NULL,
  status              text        NOT NULL CHECK (status IN ('PENDENTE', 'CONFIRMADO', 'CANCELADO', 'CONCLUIDO')),
  observacao          text,
  motivo_cancelamento text,
  versao              integer     NOT NULL DEFAULT 1,
  criado_em           timestamptz NOT NULL DEFAULT now(),
  atualizado_em       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT agendamentos_periodo_valido CHECK (fim > inicio),
  -- Invariante do agregado garantida também no banco: um profissional não pode ter dois
  -- agendamentos ativos com períodos sobrepostos, mesmo sob requisições concorrentes.
  CONSTRAINT agendamentos_sem_sobreposicao EXCLUDE USING gist (
    profissional_id WITH =,
    tstzrange(inicio, fim, '[)') WITH &&
  ) WHERE (status IN ('PENDENTE', 'CONFIRMADO'))
);

CREATE INDEX agendamentos_paciente_idx ON agendamentos (paciente_id, inicio DESC);
CREATE INDEX agendamentos_profissional_inicio_idx ON agendamentos (profissional_id, inicio);
