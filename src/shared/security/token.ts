import jwt from 'jsonwebtoken';
import { NaoAutenticado } from '../errors/app-error';

export const PAPEIS = ['ADMIN', 'PACIENTE'] as const;
export type Papel = (typeof PAPEIS)[number];

export interface UsuarioAutenticado {
  id: string;
  papel: Papel;
}

export interface OpcoesToken {
  segredo: string;
  expiraEmSegundos: number;
}

export class ServicoDeToken {
  constructor(private readonly opcoes: OpcoesToken) {}

  assinar(usuario: UsuarioAutenticado): string {
    return jwt.sign({ papel: usuario.papel }, this.opcoes.segredo, {
      subject: usuario.id,
      expiresIn: this.opcoes.expiraEmSegundos,
      algorithm: 'HS256',
    });
  }

  verificar(token: string): UsuarioAutenticado {
    try {
      const conteudo = jwt.verify(token, this.opcoes.segredo, { algorithms: ['HS256'] });
      if (typeof conteudo === 'string' || !conteudo.sub || !PAPEIS.includes(conteudo.papel as Papel)) {
        throw new Error('conteúdo inesperado');
      }
      return { id: conteudo.sub, papel: conteudo.papel as Papel };
    } catch {
      throw new NaoAutenticado('Token inválido ou expirado.');
    }
  }
}
