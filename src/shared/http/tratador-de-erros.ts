import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { AppError, NaoEncontrado } from '../errors/app-error';

interface CorpoDeErro {
  status: number;
  codigo: string;
  mensagem: string;
  detalhes?: unknown;
}

/** Converte qualquer erro em um formato único de resposta. */
function classificar(erro: unknown): CorpoDeErro {
  if (erro instanceof ZodError) {
    return {
      status: 400,
      codigo: 'VALIDACAO',
      mensagem: 'Dados inválidos.',
      detalhes: erro.issues.map((problema) => ({ campo: problema.path.join('.'), mensagem: problema.message })),
    };
  }
  if (erro instanceof AppError) {
    return { status: erro.status, codigo: erro.codigo, mensagem: erro.message, detalhes: erro.detalhes };
  }
  // Erros do express.json(): corpo malformado ou grande demais.
  const tipo = (erro as { type?: string } | null)?.type;
  if (tipo === 'entity.parse.failed') {
    return { status: 400, codigo: 'JSON_INVALIDO', mensagem: 'O corpo da requisição não é um JSON válido.' };
  }
  if (tipo === 'entity.too.large') {
    return { status: 413, codigo: 'CORPO_MUITO_GRANDE', mensagem: 'O corpo da requisição excede o limite permitido.' };
  }
  return { status: 500, codigo: 'ERRO_INTERNO', mensagem: 'Erro interno. Tente novamente em instantes.' };
}

/**
 * Tratamento centralizado de erros: nenhum controller monta resposta de erro por conta própria.
 * Erros esperados (4xx) saem em nível warn; erros inesperados (5xx) saem em nível error com
 * stack trace. O cliente nunca recebe detalhes internos, só o requestId para rastrear.
 */
export const tratadorDeErros: ErrorRequestHandler = (erro, req, res, next) => {
  if (res.headersSent) {
    next(erro);
    return;
  }
  const corpo = classificar(erro);
  const registro = { codigo: corpo.codigo, status: corpo.status };
  if (corpo.status >= 500) {
    req.log.error({ ...registro, err: erro }, 'erro inesperado ao atender a requisição');
  } else {
    req.log.warn({ ...registro, motivo: corpo.mensagem }, 'requisição recusada');
  }
  res.status(corpo.status).json({
    erro: { codigo: corpo.codigo, mensagem: corpo.mensagem, detalhes: corpo.detalhes, requestId: String(req.id) },
  });
};

export const rotaNaoEncontrada: RequestHandler = (req) => {
  throw new NaoEncontrado(`Rota ${req.method} ${req.path} não existe.`);
};
