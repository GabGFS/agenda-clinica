import type { Request, Response } from 'express';
import { idParamSchema } from '../../shared/http/parametros';
import {
  atualizarProfissionalSchema,
  criarProfissionalSchema,
  definirHorariosSchema,
  listarProfissionaisQuerySchema,
} from './dto/profissional.dto';
import type { ProfissionaisService } from './profissionais.service';

export class ProfissionaisController {
  constructor(private readonly service: ProfissionaisService) {}

  listar = async (req: Request, res: Response): Promise<void> => {
    const filtro = listarProfissionaisQuerySchema.parse(req.query);
    const { valor, origem } = await this.service.listar(filtro);
    // X-Cache mostra se a resposta veio do Redis (HIT) ou do banco (MISS / BYPASS).
    res.setHeader('X-Cache', origem).status(200).json(valor);
  };

  buscar = async (req: Request, res: Response): Promise<void> => {
    const { id } = idParamSchema.parse(req.params);
    const { valor, origem } = await this.service.buscar(id);
    res.setHeader('X-Cache', origem).status(200).json(valor);
  };

  criar = async (req: Request, res: Response): Promise<void> => {
    const dto = criarProfissionalSchema.parse(req.body);
    res.status(201).json(await this.service.criar(dto));
  };

  atualizar = async (req: Request, res: Response): Promise<void> => {
    const { id } = idParamSchema.parse(req.params);
    const dto = atualizarProfissionalSchema.parse(req.body);
    res.status(200).json(await this.service.atualizar(id, dto));
  };

  definirHorarios = async (req: Request, res: Response): Promise<void> => {
    const { id } = idParamSchema.parse(req.params);
    const { horarios } = definirHorariosSchema.parse(req.body);
    res.status(200).json(await this.service.definirHorarios(id, horarios));
  };

  desativar = async (req: Request, res: Response): Promise<void> => {
    const { id } = idParamSchema.parse(req.params);
    await this.service.desativar(id);
    res.status(204).end();
  };
}
