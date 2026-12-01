import { Router, type RequestHandler } from 'express';
import type { Pool } from 'pg';
import type { CacheService } from '../../shared/cache/cache.service';
import type { Logger } from '../../shared/logger/logger';
import { ProfissionaisController } from './profissionais.controller';
import { PgProfissionaisRepository } from './profissionais.repository';
import { ProfissionaisService } from './profissionais.service';

export interface DependenciasProfissionais {
  pool: Pool;
  cache: CacheService;
  cacheTtlSegundos: number;
  autenticar: RequestHandler;
  somenteAdmin: RequestHandler;
  logger: Logger;
}

export interface ModuloProfissionais {
  /** Montado em /api/v1/profissionais. */
  router: Router;
  service: ProfissionaisService;
}

/** Módulo Cadastro: profissionais e suas grades de atendimento. */
export function criarModuloProfissionais(deps: DependenciasProfissionais): ModuloProfissionais {
  const repositorio = new PgProfissionaisRepository(deps.pool);
  const service = new ProfissionaisService(
    repositorio,
    deps.cache,
    deps.cacheTtlSegundos,
    deps.logger.child({ modulo: 'profissionais' }),
  );
  const controller = new ProfissionaisController(service);
  const admin = [deps.autenticar, deps.somenteAdmin];

  const router = Router();
  // Leitura é pública: o paciente escolhe o profissional antes de se cadastrar.
  router.get('/', controller.listar);
  router.get('/:id', controller.buscar);
  router.post('/', admin, controller.criar);
  router.patch('/:id', admin, controller.atualizar);
  router.put('/:id/horarios', admin, controller.definirHorarios);
  router.delete('/:id', admin, controller.desativar);

  return { router, service };
}
