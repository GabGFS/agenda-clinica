import type { Papel } from '../../../shared/security/token';
import type { Usuario } from '../usuarios.repository';

/** Saída pública de um usuário. O hash da senha nunca sai do módulo. */
export interface UsuarioResponseDto {
  id: string;
  nome: string;
  email: string;
  papel: Papel;
  telefone: string | null;
  criadoEm: string;
}

export interface LoginResponseDto {
  token: string;
  tipo: 'Bearer';
  expiraEmSegundos: number;
  usuario: UsuarioResponseDto;
}

export function paraUsuarioResponse(usuario: Usuario): UsuarioResponseDto {
  return {
    id: usuario.id,
    nome: usuario.nome,
    email: usuario.email,
    papel: usuario.papel,
    telefone: usuario.telefone,
    criadoEm: usuario.criadoEm.toISOString(),
  };
}
