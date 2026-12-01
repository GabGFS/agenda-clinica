import type { Pool } from 'pg';
import { Conflito } from '../../shared/errors/app-error';
import type { Papel } from '../../shared/security/token';

export interface Usuario {
  id: string;
  nome: string;
  email: string;
  senhaHash: string;
  papel: Papel;
  telefone: string | null;
  criadoEm: Date;
}

export interface NovoUsuario {
  nome: string;
  email: string;
  senhaHash: string;
  papel: Papel;
  telefone?: string | null;
}

export interface UsuariosRepository {
  criar(dados: NovoUsuario): Promise<Usuario>;
  buscarPorEmail(email: string): Promise<Usuario | null>;
  buscarPorId(id: string): Promise<Usuario | null>;
}

interface LinhaUsuario {
  id: string;
  nome: string;
  email: string;
  senha_hash: string;
  papel: Papel;
  telefone: string | null;
  criado_em: Date;
}

const COLUNAS = 'id, nome, email, senha_hash, papel, telefone, criado_em';
const VIOLACAO_DE_UNICIDADE = '23505';

function paraUsuario(linha: LinhaUsuario): Usuario {
  return {
    id: linha.id,
    nome: linha.nome,
    email: linha.email,
    senhaHash: linha.senha_hash,
    papel: linha.papel,
    telefone: linha.telefone,
    criadoEm: linha.criado_em,
  };
}

export class PgUsuariosRepository implements UsuariosRepository {
  constructor(private readonly pool: Pool) {}

  async criar(dados: NovoUsuario): Promise<Usuario> {
    try {
      const { rows } = await this.pool.query<LinhaUsuario>(
        `INSERT INTO usuarios (nome, email, senha_hash, papel, telefone)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING ${COLUNAS}`,
        [dados.nome, dados.email, dados.senhaHash, dados.papel, dados.telefone ?? null],
      );
      return paraUsuario(rows[0]);
    } catch (erro) {
      if ((erro as { code?: string }).code === VIOLACAO_DE_UNICIDADE) {
        throw new Conflito('Já existe um usuário com este e-mail.');
      }
      throw erro;
    }
  }

  async buscarPorEmail(email: string): Promise<Usuario | null> {
    const { rows } = await this.pool.query<LinhaUsuario>(`SELECT ${COLUNAS} FROM usuarios WHERE email = $1`, [email]);
    return rows[0] ? paraUsuario(rows[0]) : null;
  }

  async buscarPorId(id: string): Promise<Usuario | null> {
    const { rows } = await this.pool.query<LinhaUsuario>(`SELECT ${COLUNAS} FROM usuarios WHERE id = $1`, [id]);
    return rows[0] ? paraUsuario(rows[0]) : null;
  }
}
