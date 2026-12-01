import bcrypt from 'bcryptjs';
import { NaoAutenticado, NaoEncontrado } from '../../shared/errors/app-error';
import type { Logger } from '../../shared/logger/logger';
import type { ServicoDeToken } from '../../shared/security/token';
import type { LoginDto } from './dto/login.dto';
import type { RegistrarDto } from './dto/registrar.dto';
import { paraUsuarioResponse, type LoginResponseDto, type UsuarioResponseDto } from './dto/usuario.response.dto';
import type { UsuariosRepository } from './usuarios.repository';

export interface OpcoesIdentidade {
  bcryptRounds: number;
  tokenExpiraEmSegundos: number;
}

export class IdentidadeService {
  /** Hash usado quando o e-mail não existe, para o login levar o mesmo tempo nos dois casos. */
  private readonly hashDeComparacao: string;

  constructor(
    private readonly usuarios: UsuariosRepository,
    private readonly tokens: ServicoDeToken,
    private readonly opcoes: OpcoesIdentidade,
    private readonly logger: Logger,
  ) {
    this.hashDeComparacao = bcrypt.hashSync('senha-que-nunca-confere', opcoes.bcryptRounds);
  }

  async registrarPaciente(dto: RegistrarDto): Promise<UsuarioResponseDto> {
    const senhaHash = await bcrypt.hash(dto.senha, this.opcoes.bcryptRounds);
    const usuario = await this.usuarios.criar({
      nome: dto.nome,
      email: dto.email,
      senhaHash,
      papel: 'PACIENTE',
      telefone: dto.telefone ?? null,
    });
    this.logger.info({ usuarioId: usuario.id, papel: usuario.papel }, 'paciente registrado');
    return paraUsuarioResponse(usuario);
  }

  async login(dto: LoginDto): Promise<LoginResponseDto> {
    const usuario = await this.usuarios.buscarPorEmail(dto.email);
    const senhaConfere = await bcrypt.compare(dto.senha, usuario?.senhaHash ?? this.hashDeComparacao);
    if (!usuario || !senhaConfere) {
      // Mesma resposta para e-mail inexistente e senha errada: não revela quais e-mails existem.
      throw new NaoAutenticado('E-mail ou senha incorretos.');
    }
    this.logger.info({ usuarioId: usuario.id, papel: usuario.papel }, 'login realizado');
    return {
      token: this.tokens.assinar({ id: usuario.id, papel: usuario.papel }),
      tipo: 'Bearer',
      expiraEmSegundos: this.opcoes.tokenExpiraEmSegundos,
      usuario: paraUsuarioResponse(usuario),
    };
  }

  async perfil(usuarioId: string): Promise<UsuarioResponseDto> {
    const usuario = await this.usuarios.buscarPorId(usuarioId);
    if (!usuario) throw new NaoEncontrado('Usuário não encontrado.');
    return paraUsuarioResponse(usuario);
  }

  /** Cria o administrador inicial se ele ainda não existir (chamado na subida da API). */
  async garantirAdministrador(email: string, senha: string): Promise<void> {
    const emailNormalizado = email.toLowerCase();
    if (await this.usuarios.buscarPorEmail(emailNormalizado)) return;
    const senhaHash = await bcrypt.hash(senha, this.opcoes.bcryptRounds);
    const admin = await this.usuarios.criar({
      nome: 'Administrador',
      email: emailNormalizado,
      senhaHash,
      papel: 'ADMIN',
    });
    this.logger.info({ usuarioId: admin.id }, 'administrador inicial criado');
  }
}
