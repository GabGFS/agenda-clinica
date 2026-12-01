import type { Pool } from 'pg';
import { Conflito } from '../../shared/errors/app-error';
import { Agendamento } from './domain/agendamento';
import { Periodo } from './domain/periodo';
import { STATUS_ATIVOS, type StatusAgendamento } from './domain/status-agendamento';

/** Modelo de leitura: o agendamento com os nomes de profissional e paciente já resolvidos. */
export interface AgendamentoDetalhe {
  id: string;
  profissional: { id: string; nome: string; especialidade: string };
  paciente: { id: string; nome: string; email: string };
  inicio: Date;
  fim: Date;
  status: StatusAgendamento;
  observacao: string | null;
  motivoCancelamento: string | null;
  criadoEm: Date;
  atualizadoEm: Date;
}

export interface FiltroDeAgendamentos {
  pacienteId?: string;
  profissionalId?: string;
  status?: StatusAgendamento;
  /** Intervalo [de, ate) aplicado ao início do agendamento. */
  de?: Date;
  ate?: Date;
  pagina: number;
  limite: number;
}

/** Repositório do agregado Agendamento: um por agregado, sempre pela raiz. */
export interface AgendamentosRepository {
  inserir(agendamento: Agendamento): Promise<void>;
  atualizar(agendamento: Agendamento): Promise<void>;
  buscarPorId(id: string): Promise<Agendamento | null>;
  buscarDetalhe(id: string): Promise<AgendamentoDetalhe | null>;
  listar(filtro: FiltroDeAgendamentos): Promise<{ itens: AgendamentoDetalhe[]; total: number }>;
  /** Períodos ocupados por agendamentos ativos do profissional que tocam o intervalo [de, ate). */
  periodosOcupados(profissionalId: string, de: Date, ate: Date): Promise<Periodo[]>;
}

interface LinhaAgendamento {
  id: string;
  profissional_id: string;
  paciente_id: string;
  inicio: Date;
  fim: Date;
  status: StatusAgendamento;
  observacao: string | null;
  motivo_cancelamento: string | null;
  versao: number;
}

interface LinhaDetalhe extends LinhaAgendamento {
  profissional_nome: string;
  profissional_especialidade: string;
  paciente_nome: string;
  paciente_email: string;
  criado_em: Date;
  atualizado_em: Date;
}

const VIOLACAO_DE_EXCLUSAO = '23P01';
const HORARIO_OCUPADO = 'Horário indisponível: o profissional já tem um agendamento ativo neste período.';

const SELECT_DETALHE = `
  SELECT a.id, a.profissional_id, a.paciente_id, a.inicio, a.fim, a.status, a.observacao,
         a.motivo_cancelamento, a.versao, a.criado_em, a.atualizado_em,
         p.nome AS profissional_nome, p.especialidade AS profissional_especialidade,
         u.nome AS paciente_nome, u.email AS paciente_email
    FROM agendamentos a
    JOIN profissionais p ON p.id = a.profissional_id
    JOIN usuarios u ON u.id = a.paciente_id`;

function paraDetalhe(linha: LinhaDetalhe): AgendamentoDetalhe {
  return {
    id: linha.id,
    profissional: { id: linha.profissional_id, nome: linha.profissional_nome, especialidade: linha.profissional_especialidade },
    paciente: { id: linha.paciente_id, nome: linha.paciente_nome, email: linha.paciente_email },
    inicio: linha.inicio,
    fim: linha.fim,
    status: linha.status,
    observacao: linha.observacao,
    motivoCancelamento: linha.motivo_cancelamento,
    criadoEm: linha.criado_em,
    atualizadoEm: linha.atualizado_em,
  };
}

/** A restrição EXCLUDE do banco é a última barreira contra dois agendamentos no mesmo período. */
function traduzirErro(erro: unknown): unknown {
  return (erro as { code?: string }).code === VIOLACAO_DE_EXCLUSAO ? new Conflito(HORARIO_OCUPADO) : erro;
}

export class PgAgendamentosRepository implements AgendamentosRepository {
  constructor(private readonly pool: Pool) {}

  async inserir(agendamento: Agendamento): Promise<void> {
    try {
      await this.pool.query(
        `INSERT INTO agendamentos
           (id, profissional_id, paciente_id, inicio, fim, status, observacao, motivo_cancelamento, versao)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          agendamento.id,
          agendamento.profissionalId,
          agendamento.pacienteId,
          agendamento.periodo.inicio,
          agendamento.periodo.fim,
          agendamento.status,
          agendamento.observacao,
          agendamento.motivoCancelamento,
          agendamento.versao,
        ],
      );
    } catch (erro) {
      throw traduzirErro(erro);
    }
  }

  /** Só grava se a versão no banco ainda for a que foi lida (concorrência otimista). */
  async atualizar(agendamento: Agendamento): Promise<void> {
    let linhasAfetadas: number | null;
    try {
      ({ rowCount: linhasAfetadas } = await this.pool.query(
        `UPDATE agendamentos
            SET inicio = $2, fim = $3, status = $4, observacao = $5, motivo_cancelamento = $6,
                versao = versao + 1, atualizado_em = now()
          WHERE id = $1 AND versao = $7`,
        [
          agendamento.id,
          agendamento.periodo.inicio,
          agendamento.periodo.fim,
          agendamento.status,
          agendamento.observacao,
          agendamento.motivoCancelamento,
          agendamento.versao,
        ],
      ));
    } catch (erro) {
      throw traduzirErro(erro);
    }
    if (!linhasAfetadas) {
      throw new Conflito('O agendamento foi alterado por outra operação. Consulte novamente e repita a ação.');
    }
  }

  async buscarPorId(id: string): Promise<Agendamento | null> {
    const { rows } = await this.pool.query<LinhaAgendamento>(
      `SELECT id, profissional_id, paciente_id, inicio, fim, status, observacao, motivo_cancelamento, versao
         FROM agendamentos WHERE id = $1`,
      [id],
    );
    const linha = rows[0];
    if (!linha) return null;
    return Agendamento.reconstituir({
      id: linha.id,
      profissionalId: linha.profissional_id,
      pacienteId: linha.paciente_id,
      periodo: Periodo.criar(linha.inicio, linha.fim),
      status: linha.status,
      observacao: linha.observacao,
      motivoCancelamento: linha.motivo_cancelamento,
      versao: linha.versao,
    });
  }

  async buscarDetalhe(id: string): Promise<AgendamentoDetalhe | null> {
    const { rows } = await this.pool.query<LinhaDetalhe>(`${SELECT_DETALHE} WHERE a.id = $1`, [id]);
    return rows[0] ? paraDetalhe(rows[0]) : null;
  }

  async listar(filtro: FiltroDeAgendamentos): Promise<{ itens: AgendamentoDetalhe[]; total: number }> {
    const condicoes: string[] = [];
    const valores: unknown[] = [];
    const adicionar = (condicao: string, valor: unknown): void => {
      valores.push(valor);
      condicoes.push(condicao.replace('?', `$${valores.length}`));
    };
    if (filtro.pacienteId) adicionar('a.paciente_id = ?', filtro.pacienteId);
    if (filtro.profissionalId) adicionar('a.profissional_id = ?', filtro.profissionalId);
    if (filtro.status) adicionar('a.status = ?', filtro.status);
    if (filtro.de) adicionar('a.inicio >= ?', filtro.de);
    if (filtro.ate) adicionar('a.inicio < ?', filtro.ate);
    const onde = condicoes.length > 0 ? `WHERE ${condicoes.join(' AND ')}` : '';

    const total = await this.pool.query<{ total: number }>(
      `SELECT count(*)::int AS total FROM agendamentos a ${onde}`,
      valores,
    );
    const itens = await this.pool.query<LinhaDetalhe>(
      `${SELECT_DETALHE} ${onde}
        ORDER BY a.inicio, a.id
        LIMIT $${valores.length + 1} OFFSET $${valores.length + 2}`,
      [...valores, filtro.limite, (filtro.pagina - 1) * filtro.limite],
    );
    return { itens: itens.rows.map(paraDetalhe), total: total.rows[0].total };
  }

  async periodosOcupados(profissionalId: string, de: Date, ate: Date): Promise<Periodo[]> {
    const { rows } = await this.pool.query<{ inicio: Date; fim: Date }>(
      `SELECT inicio, fim
         FROM agendamentos
        WHERE profissional_id = $1 AND status = ANY($2::text[]) AND inicio < $4 AND fim > $3
        ORDER BY inicio`,
      [profissionalId, [...STATUS_ATIVOS], de, ate],
    );
    return rows.map((linha) => Periodo.criar(linha.inicio, linha.fim));
  }
}
