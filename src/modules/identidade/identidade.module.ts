import { Router, type RequestHandler } from 'express';
import type { Pool } from 'pg';
import type { Logger } from '../../shared/logger/logger';
import type { ServicoDeToken } from '../../shared/security/token';
import { IdentidadeController } from './identidade.controller';
import { IdentidadeService, type OpcoesIdentidade } from './identidade.service';
import { PgUsuariosRepository, type UsuariosRepository } from './usuarios.repository';

export interface DependenciasIdentidade {
  pool: Pool;
  tokens: ServicoDeToken;
  autenticar: RequestHandler;
  opcoes: OpcoesIdentidade;
  logger: Logger;
}

export interface ModuloIdentidade {
  /** Montado em /api/v1/auth. */
  router: Router;
  service: IdentidadeService;
  usuarios: UsuariosRepository;
}

/** Módulo Identidade e Acesso: cadastro de paciente, login e perfil. */
export function criarModuloIdentidade(deps: DependenciasIdentidade): ModuloIdentidade {
  const usuarios = new PgUsuariosRepository(deps.pool);
  const service = new IdentidadeService(usuarios, deps.tokens, deps.opcoes, deps.logger.child({ modulo: 'identidade' }));
  const controller = new IdentidadeController(service);

  const router = Router();
  router.post('/registrar', controller.registrar);
  router.post('/login', controller.login);
  router.get('/perfil', deps.autenticar, controller.perfil);

  return { router, service, usuarios };
}
