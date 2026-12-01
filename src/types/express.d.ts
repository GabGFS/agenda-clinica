import type { UsuarioAutenticado } from '../shared/security/token';

declare global {
  namespace Express {
    interface Request {
      /** Preenchido pelo middleware `autenticar`. */
      usuario?: UsuarioAutenticado;
    }
  }
}

export {};
