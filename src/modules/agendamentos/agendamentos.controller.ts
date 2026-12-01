import type { Request, Response } from 'express';
import { idParamSchema } from '../../shared/http/parametros';
import { usuarioDa } from '../../shared/security/autenticacao.middleware';
import type { AgendamentosService } from './agendamentos.service';
import type { DisponibilidadeService } from './disponibilidade.service';
import {
  cancelarAgendamentoSchema,
  criarAgendamentoSchema,
  disponibilidadeQuerySchema,
  listarAgendamentosQuerySchema,
  remarcarAgendamentoSchema,
} from './dto/agendamento.dto';

export class AgendamentosController {
  constructor(
    private readonly service: AgendamentosService,
    private readonly disponibilidade: DisponibilidadeService,
  ) {}

  consultarDisponibilidade = async (req: Request, res: Response): Promise<void> => {
    const { id } = idParamSchema.parse(req.params);
    const { data } = disponibilidadeQuerySchema.parse(req.query);
    const { valor, origem } = await this.disponibilidade.consultar(id, data);
    // X-Cache mostra se a resposta veio do Redis (HIT) ou do banco (MISS / BYPASS).
    res.set('X-Cache', origem).status(200).json(valor);
  };

  agendar = async (req: Request, res: Response): Promise<void> => {
    const dto = criarAgendamentoSchema.parse(req.body);
    const agendamento = await this.service.agendar(dto, usuarioDa(req));
    res.status(201).location(`${req.baseUrl}/${agendamento.id}`).json(agendamento);
  };

  listar = async (req: Request, res: Response): Promise<void> => {
    const query = listarAgendamentosQuerySchema.parse(req.query);
    res.status(200).json(await this.service.listar(query, usuarioDa(req)));
  };

  buscar = async (req: Request, res: Response): Promise<void> => {
    const { id } = idParamSchema.parse(req.params);
    res.status(200).json(await this.service.buscar(id, usuarioDa(req)));
  };

  confirmar = async (req: Request, res: Response): Promise<void> => {
    const { id } = idParamSchema.parse(req.params);
    res.status(200).json(await this.service.confirmar(id, usuarioDa(req)));
  };

  concluir = async (req: Request, res: Response): Promise<void> => {
    const { id } = idParamSchema.parse(req.params);
    res.status(200).json(await this.service.concluir(id, usuarioDa(req)));
  };

  cancelar = async (req: Request, res: Response): Promise<void> => {
    const { id } = idParamSchema.parse(req.params);
    const dto = cancelarAgendamentoSchema.parse(req.body ?? {});
    res.status(200).json(await this.service.cancelar(id, dto, usuarioDa(req)));
  };

  remarcar = async (req: Request, res: Response): Promise<void> => {
    const { id } = idParamSchema.parse(req.params);
    const dto = remarcarAgendamentoSchema.parse(req.body);
    res.status(200).json(await this.service.remarcar(id, dto, usuarioDa(req)));
  };
}
