import type { Pool, PoolClient } from 'pg';
import { Conflito } from '../../shared/errors/app-error';
import type { AtualizarProfissionalDto, CriarProfissionalDto, HorarioDto } from './dto/profissional.dto';

export interface Profissional {
  id: string;
  nome: string;
  especialidade: string;
  registroProfissional: string;
  duracaoConsultaMin: number;
  ativo: boolean;
  horarios: HorarioDto[];
}

export interface ProfissionaisRepository {
  listarAtivos(): Promise<Profissional[]>;
  buscarPorId(id: string): Promise<Profissional | null>;
  buscarPorRegistro(registroProfissional: string): Promise<Profissional | null>;
  criar(dados: CriarProfissionalDto): Promise<Profissional>;
  atualizar(id: string, campos: AtualizarProfissionalDto): Promise<Profissional | null>;
  substituirHorarios(id: string, horarios: HorarioDto[]): Promise<Profissional | null>;
}

interface LinhaProfissional {
  id: string;
  nome: string;
  especialidade: string;
  registro_profissional: string;
  duracao_consulta_min: number;
  ativo: boolean;
  horarios: HorarioDto[];
}

const VIOLACAO_DE_UNICIDADE = '23505';

/** Traz o profissional com a grade agregada em JSON, já ordenada por dia e hora. */
const SELECT_PROFISSIONAL = `
  SELECT p.id, p.nome, p.especialidade, p.registro_profissional, p.duracao_consulta_min, p.ativo,
         COALESCE(
           json_agg(
             json_build_object(
               'diaSemana', h.dia_semana,
               'horaInicio', to_char(h.hora_inicio, 'HH24:MI'),
               'horaFim', to_char(h.hora_fim, 'HH24:MI')
             ) ORDER BY h.dia_semana, h.hora_inicio
           ) FILTER (WHERE h.id IS NOT NULL),
           '[]'
         ) AS horarios
    FROM profissionais p
    LEFT JOIN horarios_atendimento h ON h.profissional_id = p.id`;

function paraProfissional(linha: LinhaProfissional): Profissional {
  return {
    id: linha.id,
    nome: linha.nome,
    especialidade: linha.especialidade,
    registroProfissional: linha.registro_profissional,
    duracaoConsultaMin: linha.duracao_consulta_min,
    ativo: linha.ativo,
    horarios: linha.horarios,
  };
}

export class PgProfissionaisRepository implements ProfissionaisRepository {
  constructor(private readonly pool: Pool) {}

  async listarAtivos(): Promise<Profissional[]> {
    const { rows } = await this.pool.query<LinhaProfissional>(
      `${SELECT_PROFISSIONAL} WHERE p.ativo GROUP BY p.id ORDER BY p.nome`,
    );
    return rows.map(paraProfissional);
  }

  async buscarPorId(id: string): Promise<Profissional | null> {
    const { rows } = await this.pool.query<LinhaProfissional>(`${SELECT_PROFISSIONAL} WHERE p.id = $1 GROUP BY p.id`, [id]);
    return rows[0] ? paraProfissional(rows[0]) : null;
  }

  async buscarPorRegistro(registroProfissional: string): Promise<Profissional | null> {
    const { rows } = await this.pool.query<LinhaProfissional>(
      `${SELECT_PROFISSIONAL} WHERE p.registro_profissional = $1 GROUP BY p.id`,
      [registroProfissional],
    );
    return rows[0] ? paraProfissional(rows[0]) : null;
  }

  async criar(dados: CriarProfissionalDto): Promise<Profissional> {
    const id = await this.emTransacao(async (cliente) => {
      const { rows } = await cliente.query<{ id: string }>(
        `INSERT INTO profissionais (nome, especialidade, registro_profissional, duracao_consulta_min)
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        [dados.nome, dados.especialidade, dados.registroProfissional, dados.duracaoConsultaMin],
      );
      await this.inserirHorarios(cliente, rows[0].id, dados.horarios);
      return rows[0].id;
    });
    return (await this.buscarPorId(id)) as Profissional;
  }

  async atualizar(id: string, campos: AtualizarProfissionalDto): Promise<Profissional | null> {
    const colunas: Record<string, unknown> = {
      nome: campos.nome,
      especialidade: campos.especialidade,
      duracao_consulta_min: campos.duracaoConsultaMin,
      ativo: campos.ativo,
    };
    const definidas = Object.entries(colunas).filter(([, valor]) => valor !== undefined);
    const atribuicoes = definidas.map(([coluna], indice) => `${coluna} = $${indice + 2}`);
    const { rowCount } = await this.pool.query(
      `UPDATE profissionais SET ${[...atribuicoes, 'atualizado_em = now()'].join(', ')} WHERE id = $1`,
      [id, ...definidas.map(([, valor]) => valor)],
    );
    return rowCount ? this.buscarPorId(id) : null;
  }

  async substituirHorarios(id: string, horarios: HorarioDto[]): Promise<Profissional | null> {
    const existe = await this.emTransacao(async (cliente) => {
      const { rowCount } = await cliente.query('UPDATE profissionais SET atualizado_em = now() WHERE id = $1', [id]);
      if (!rowCount) return false;
      await cliente.query('DELETE FROM horarios_atendimento WHERE profissional_id = $1', [id]);
      await this.inserirHorarios(cliente, id, horarios);
      return true;
    });
    return existe ? this.buscarPorId(id) : null;
  }

  private async inserirHorarios(cliente: PoolClient, profissionalId: string, horarios: HorarioDto[]): Promise<void> {
    for (const faixa of horarios) {
      await cliente.query(
        `INSERT INTO horarios_atendimento (profissional_id, dia_semana, hora_inicio, hora_fim)
         VALUES ($1, $2, $3, $4)`,
        [profissionalId, faixa.diaSemana, faixa.horaInicio, faixa.horaFim],
      );
    }
  }

  private async emTransacao<T>(funcao: (cliente: PoolClient) => Promise<T>): Promise<T> {
    const cliente = await this.pool.connect();
    try {
      await cliente.query('BEGIN');
      const resultado = await funcao(cliente);
      await cliente.query('COMMIT');
      return resultado;
    } catch (erro) {
      await cliente.query('ROLLBACK');
      if ((erro as { code?: string }).code === VIOLACAO_DE_UNICIDADE) {
        throw new Conflito('Já existe um profissional com este registro profissional.');
      }
      throw erro;
    } finally {
      cliente.release();
    }
  }
}
