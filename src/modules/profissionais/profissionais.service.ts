import type { CacheService, ResultadoCache } from '../../shared/cache/cache.service';
import { chavesCache } from '../../shared/cache/chaves';
import { NaoEncontrado } from '../../shared/errors/app-error';
import type { Logger } from '../../shared/logger/logger';
import type {
  AtualizarProfissionalDto,
  CriarProfissionalDto,
  HorarioDto,
  ProfissionalResponseDto,
} from './dto/profissional.dto';
import type { ProfissionaisRepository, Profissional } from './profissionais.repository';

const RECURSO = 'profissionais';

export class ProfissionaisService {
  constructor(
    private readonly repositorio: ProfissionaisRepository,
    private readonly cache: CacheService,
    private readonly ttlSegundos: number,
    private readonly logger: Logger,
  ) {}

  /**
   * Consulta frequente (toda tela de agendamento começa aqui), servida por cache-aside.
   * O cache guarda a lista inteira em uma chave; o filtro é aplicado em memória, para o
   * número de chaves não depender do que o cliente manda na query string.
   */
  async listar(filtro: { especialidade?: string }): Promise<ResultadoCache<ProfissionalResponseDto[]>> {
    const resultado = await this.cache.obterOuCarregar(
      chavesCache.listaProfissionais,
      this.ttlSegundos,
      RECURSO,
      () => this.repositorio.listarAtivos(),
    );
    const especialidade = filtro.especialidade?.toLowerCase();
    const valor = especialidade
      ? resultado.valor.filter((profissional) => profissional.especialidade.toLowerCase() === especialidade)
      : resultado.valor;
    return { valor, origem: resultado.origem };
  }

  async buscar(id: string): Promise<ResultadoCache<ProfissionalResponseDto>> {
    return this.cache.obterOuCarregar(chavesCache.profissional(id), this.ttlSegundos, RECURSO, async () => {
      const profissional = await this.repositorio.buscarPorId(id);
      // "Não encontrado" não é gravado no cache: o erro interrompe antes do set.
      if (!profissional) throw new NaoEncontrado('Profissional não encontrado.');
      return profissional;
    });
  }

  /** Leitura direta no banco, sem cache, para decisões que exigem o dado atual (ex.: agendar). */
  async buscarSemCache(id: string): Promise<Profissional | null> {
    return this.repositorio.buscarPorId(id);
  }

  async criar(dto: CriarProfissionalDto): Promise<ProfissionalResponseDto> {
    const profissional = await this.repositorio.criar(dto);
    this.logger.info({ profissionalId: profissional.id }, 'profissional criado');
    await this.invalidarCache(profissional.id, 'profissional criado');
    return profissional;
  }

  async atualizar(id: string, dto: AtualizarProfissionalDto): Promise<ProfissionalResponseDto> {
    const profissional = await this.repositorio.atualizar(id, dto);
    if (!profissional) throw new NaoEncontrado('Profissional não encontrado.');
    this.logger.info({ profissionalId: id, campos: Object.keys(dto) }, 'profissional atualizado');
    await this.invalidarCache(id, 'profissional atualizado');
    return profissional;
  }

  async definirHorarios(id: string, horarios: HorarioDto[]): Promise<ProfissionalResponseDto> {
    const profissional = await this.repositorio.substituirHorarios(id, horarios);
    if (!profissional) throw new NaoEncontrado('Profissional não encontrado.');
    this.logger.info({ profissionalId: id, faixas: horarios.length }, 'grade de atendimento redefinida');
    await this.invalidarCache(id, 'grade de atendimento redefinida');
    return profissional;
  }

  /** Desativação lógica: o profissional some das listagens, mas o histórico é preservado. */
  async desativar(id: string): Promise<void> {
    await this.atualizar(id, { ativo: false });
  }

  /** Cria o profissional só se o registro profissional ainda não existir (usado pela carga de demonstração). */
  async criarSeNaoExistir(dto: CriarProfissionalDto): Promise<void> {
    if (await this.repositorio.buscarPorRegistro(dto.registroProfissional)) return;
    await this.criar(dto);
  }

  /**
   * Invalidação em updates: depois que o banco confirma a alteração, apaga a lista, o item
   * e toda a disponibilidade já calculada do profissional (a grade ou a duração podem ter mudado).
   */
  private async invalidarCache(id: string, motivo: string): Promise<void> {
    await this.cache.invalidar([chavesCache.listaProfissionais, chavesCache.profissional(id)], RECURSO, motivo);
    await this.cache.invalidarPorPadrao(chavesCache.padraoDisponibilidadeDoProfissional(id), 'disponibilidade', motivo);
  }
}
