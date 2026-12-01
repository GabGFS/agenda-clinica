import type { Request, Response } from 'express';
import { usuarioDa } from '../../shared/security/autenticacao.middleware';
import { loginSchema } from './dto/login.dto';
import { registrarSchema } from './dto/registrar.dto';
import type { IdentidadeService } from './identidade.service';

/** Camada HTTP do módulo: valida a entrada com o DTO, chama o service e monta a resposta. */
export class IdentidadeController {
  constructor(private readonly service: IdentidadeService) {}

  registrar = async (req: Request, res: Response): Promise<void> => {
    const dto = registrarSchema.parse(req.body);
    res.status(201).json(await this.service.registrarPaciente(dto));
  };

  login = async (req: Request, res: Response): Promise<void> => {
    const dto = loginSchema.parse(req.body);
    res.status(200).json(await this.service.login(dto));
  };

  perfil = async (req: Request, res: Response): Promise<void> => {
    res.status(200).json(await this.service.perfil(usuarioDa(req).id));
  };
}
