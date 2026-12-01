import { Router, type RequestHandler } from 'express';
import type { Pool } from 'pg';
import type { CacheService } from '../../shared/cache/cache.service';
import type { PublicadorDeEventos } from '../../shared/events/evento';
import type { Logger } from '../../shared/logger/logger';
import { AgendamentosController } from './agendamentos.controller';
import { PgAgendamentosRepository } from './agendamentos.repository';
import { AgendamentosService } from './agendamentos.service';
import { DisponibilidadeService } from './disponibilidade.service';
import type { ConsultaDePacientes, ConsultaDeProfissionais } from './portas';

export interface DependenciasModuloAgendamentos {
  pool: Pool;
  cache: CacheService;
  publicador: PublicadorDeEventos;
  profissionais: ConsultaDeProfissionais;
  pacientes: ConsultaDePacientes;
  cacheTtlDisponibilidadeSegundos: number;
  fuso: string;
  relogio: () => Date;
  autenticar: RequestHandler;
  somenteAdmin: RequestHandler;
  logger: Logger;
}

export interface ModuloAgendamentos {
  /** Montado em /api/v1/agendamentos. */
  router: Router;
  /** Montado em /api/v1/profissionais (rota /:id/disponibilidade). */
  routerDisponibilidade: Router;
  service: AgendamentosService;
}

/** Módulo Agendamento (core): disponibilidade e ciclo de vida do agendamento. */
export function criarModuloAgendamentos(deps: DependenciasModuloAgendamentos): ModuloAgendamentos {
  const repositorio = new PgAgendamentosRepository(deps.pool);
  const disponibilidade = new DisponibilidadeService({
    profissionais: deps.profissionais,
    repositorio,
    cache: deps.cache,
    ttlSegundos: deps.cacheTtlDisponibilidadeSegundos,
    fuso: deps.fuso,
    relogio: deps.relogio,
  });
  const service = new AgendamentosService({
    repositorio,
    profissionais: deps.profissionais,
    pacientes: deps.pacientes,
    cache: deps.cache,
    publicador: deps.publicador,
    fuso: deps.fuso,
    relogio: deps.relogio,
    logger: deps.logger.child({ modulo: 'agendamentos' }),
  });
  const controller = new AgendamentosController(service, disponibilidade);

  const routerDisponibilidade = Router();
  routerDisponibilidade.get('/:id/disponibilidade', controller.consultarDisponibilidade);

  const router = Router();
  router.use(deps.autenticar);
  router.post('/', controller.agendar);
  router.get('/', controller.listar);
  router.get('/:id', controller.buscar);
  router.patch('/:id/cancelar', controller.cancelar);
  router.patch('/:id/remarcar', controller.remarcar);
  router.patch('/:id/confirmar', deps.somenteAdmin, controller.confirmar);
  router.patch('/:id/concluir', deps.somenteAdmin, controller.concluir);

  return { router, routerDisponibilidade, service };
}
