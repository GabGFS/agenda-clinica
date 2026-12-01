/**
 * Erros de aplicação. Cada classe carrega o status HTTP e um código estável, que o
 * cliente pode tratar sem depender do texto da mensagem.
 */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly codigo: string,
    mensagem: string,
    public readonly detalhes?: unknown,
  ) {
    super(mensagem);
    this.name = new.target.name;
  }
}

export class ErroDeValidacao extends AppError {
  constructor(mensagem = 'Dados inválidos.', detalhes?: unknown) {
    super(400, 'VALIDACAO', mensagem, detalhes);
  }
}

export class NaoAutenticado extends AppError {
  constructor(mensagem = 'Autenticação necessária.') {
    super(401, 'NAO_AUTENTICADO', mensagem);
  }
}

export class AcessoNegado extends AppError {
  constructor(mensagem = 'Você não tem permissão para esta operação.') {
    super(403, 'ACESSO_NEGADO', mensagem);
  }
}

export class NaoEncontrado extends AppError {
  constructor(mensagem = 'Recurso não encontrado.') {
    super(404, 'NAO_ENCONTRADO', mensagem);
  }
}

export class Conflito extends AppError {
  constructor(mensagem: string) {
    super(409, 'CONFLITO', mensagem);
  }
}

/** Violação de regra do domínio: a requisição é válida, mas a operação não é permitida. */
export class RegraDeNegocio extends AppError {
  constructor(mensagem: string) {
    super(422, 'REGRA_DE_NEGOCIO', mensagem);
  }
}
