import type { Request, RequestHandler } from 'express';
import { AcessoNegado, NaoAutenticado } from '../errors/app-error';
import type { Papel, ServicoDeToken, UsuarioAutenticado } from './token';

/** Exige um JWT válido no cabeçalho `Authorization: Bearer <token>`. */
export function autenticar(tokens: ServicoDeToken): RequestHandler {
  return (req, _res, next) => {
    const cabecalho = req.headers.authorization;
    if (!cabecalho?.startsWith('Bearer ')) {
      throw new NaoAutenticado('Informe o token no cabeçalho Authorization (Bearer).');
    }
    req.usuario = tokens.verificar(cabecalho.slice('Bearer '.length).trim());
    next();
  };
}

/** Restringe a rota aos papéis informados. Deve vir depois de `autenticar`. */
export function exigirPapel(...papeis: Papel[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.usuario || !papeis.includes(req.usuario.papel)) {
      throw new AcessoNegado();
    }
    next();
  };
}

/** Devolve o usuário autenticado da requisição ou falha com 401. */
export function usuarioDa(req: Request): UsuarioAutenticado {
  if (!req.usuario) throw new NaoAutenticado();
  return req.usuario;
}
