import { randomUUID } from 'node:crypto';
import type { CacheService } from '../../shared/cache/cache.service';
import { chavesCache } from '../../shared/cache/chaves';
import { AcessoNegado, ErroDeValidacao, NaoEncontrado, RegraDeNegocio } from '../../shared/errors/app-error';
import type { PublicadorDeEventos } from '../../shared/events/evento';
import type { Logger } from '../../shared/logger/logger';
import type { UsuarioAutenticado } from '../../shared/security/token';
import type { AgendamentoDetalhe, AgendamentosRepository } from './agendamentos.repository';
import { Agendamento } from './domain/agendamento';
import { dataNoFuso, exigirDataNaJanela, gerarPeriodosDoDia, limitesDoDia } from './domain/grade';
import type { Periodo } from './domain/periodo';
import type {
  AgendamentoResponseDto,
  CancelarAgendamentoDto,
  CriarAgendamentoDto,
  ListarAgendamentosQueryDto,
  PaginaDeAgendamentosDto,
  RemarcarAgendamentoDto,
} from './dto/agendamento.dto';
import type { DadosEventoAgendamento } from './eventos';
import type { AgendaDoProfissional, ConsultaDePacientes, ConsultaDeProfissionais } from './portas';

export interface DependenciasAgendamentos {
  repositorio: AgendamentosRepository;
  profissionais: ConsultaDeProfissionais;
  pacientes: ConsultaDePacientes;
  cache: CacheService;
  publicador: PublicadorDeEventos;
  fuso: string;
  relogio: () => Date;
  logger: Logger;
}

export function paraAgendamentoResponse(detalhe: AgendamentoDetalhe): AgendamentoResponseDto {
  return {
    id: detalhe.id,
    profissional: detalhe.profissional,
    // O e-mail do paciente fica fora da resposta: só é usado internamente nos eventos.
    paciente: { id: detalhe.paciente.id, nome: detalhe.paciente.nome },
    inicio: detalhe.inicio.toISOString(),
    fim: detalhe.fim.toISOString(),
    status: detalhe.status,
    observacao: detalhe.observacao,
    motivoCancelamento: detalhe.motivoCancelamento,
    criadoEm: detalhe.criadoEm.toISOString(),
    atualizadoEm: detalhe.atualizadoEm.toISOString(),
  };
}

/**
 * Casos de uso do contexto de Agendamento.
 *
 * Todo caso de uso que altera estado segue a mesma ordem:
 *   1. carrega o agregado e executa a regra de negócio nele;
 *   2. grava no PostgreSQL (fonte de verdade);
 *   3. invalida as chaves de cache afetadas;
 *   4. publica os eventos de domínio no Redis Pub/Sub.
 * Os passos 3 e 4 só acontecem depois que o passo 2 foi confirmado.
 */
export class AgendamentosService {
  constructor(private readonly deps: DependenciasAgendamentos) {}

  async agendar(dto: CriarAgendamentoDto, usuario: UsuarioAutenticado): Promise<AgendamentoResponseDto> {
    const pacienteId = await this.resolverPaciente(dto.pacienteId, usuario);
    const profissional = await this.buscarProfissionalAtivo(dto.profissionalId);
    const agora = this.deps.relogio();
    const periodo = this.periodoNaGrade(profissional, new Date(dto.inicio), agora);

    const agendamento = Agendamento.agendar(
      { id: randomUUID(), profissionalId: profissional.id, pacienteId, periodo, observacao: dto.observacao ?? null },
      agora,
    );
    await this.deps.repositorio.inserir(agendamento);

    this.deps.logger.info(
      { agendamentoId: agendamento.id, profissionalId: profissional.id, inicio: periodo.inicio.toISOString() },
      'agendamento criado',
    );
    return this.finalizar(agendamento, [periodo], 'agendamento criado');
  }

  async listar(query: ListarAgendamentosQueryDto, usuario: UsuarioAutenticado): Promise<PaginaDeAgendamentosDto> {
    const dia = query.data ? limitesDoDia(query.data, this.deps.fuso) : undefined;
    const { itens, total } = await this.deps.repositorio.listar({
      // O paciente só enxerga os próprios agendamentos; a clínica enxerga todos.
      pacienteId: usuario.papel === 'PACIENTE' ? usuario.id : undefined,
      profissionalId: query.profissionalId,
      status: query.status,
      de: dia?.inicio,
      ate: dia?.fim,
      pagina: query.pagina,
      limite: query.limite,
    });
    return { itens: itens.map(paraAgendamentoResponse), pagina: query.pagina, limite: query.limite, total };
  }

  async buscar(id: string, usuario: UsuarioAutenticado): Promise<AgendamentoResponseDto> {
    const detalhe = await this.deps.repositorio.buscarDetalhe(id);
    if (!detalhe || (usuario.papel === 'PACIENTE' && detalhe.paciente.id !== usuario.id)) {
      throw new NaoEncontrado('Agendamento não encontrado.');
    }
    return paraAgendamentoResponse(detalhe);
  }

  async confirmar(id: string, usuario: UsuarioAutenticado): Promise<AgendamentoResponseDto> {
    const agendamento = await this.carregar(id, usuario);
    agendamento.confirmar();
    await this.deps.repositorio.atualizar(agendamento);
    this.deps.logger.info({ agendamentoId: id }, 'agendamento confirmado');
    // Confirmar não libera nem ocupa horário: a disponibilidade em cache continua válida.
    return this.finalizar(agendamento, [], 'agendamento confirmado');
  }

  async concluir(id: string, usuario: UsuarioAutenticado): Promise<AgendamentoResponseDto> {
    const agendamento = await this.carregar(id, usuario);
    agendamento.concluir(this.deps.relogio());
    await this.deps.repositorio.atualizar(agendamento);
    this.deps.logger.info({ agendamentoId: id }, 'agendamento concluído');
    return this.finalizar(agendamento, [], 'agendamento concluído');
  }

  async cancelar(id: string, dto: CancelarAgendamentoDto, usuario: UsuarioAutenticado): Promise<AgendamentoResponseDto> {
    const agendamento = await this.carregar(id, usuario);
    agendamento.cancelar(
      { motivo: dto.motivo ?? null, porPaciente: usuario.papel === 'PACIENTE' },
      this.deps.relogio(),
    );
    await this.deps.repositorio.atualizar(agendamento);
    this.deps.logger.info({ agendamentoId: id, canceladoPor: usuario.papel }, 'agendamento cancelado');
    return this.finalizar(agendamento, [agendamento.periodo], 'agendamento cancelado');
  }

  async remarcar(id: string, dto: RemarcarAgendamentoDto, usuario: UsuarioAutenticado): Promise<AgendamentoResponseDto> {
    const agendamento = await this.carregar(id, usuario);
    const profissional = await this.buscarProfissionalAtivo(agendamento.profissionalId);
    const agora = this.deps.relogio();
    const periodoAnterior = agendamento.periodo;
    const novoPeriodo = this.periodoNaGrade(profissional, new Date(dto.inicio), agora);

    agendamento.remarcar(novoPeriodo, { porPaciente: usuario.papel === 'PACIENTE' }, agora);
    await this.deps.repositorio.atualizar(agendamento);
    this.deps.logger.info(
      { agendamentoId: id, de: periodoAnterior.inicio.toISOString(), para: novoPeriodo.inicio.toISOString() },
      'agendamento remarcado',
    );
    // O horário antigo foi liberado e o novo foi ocupado: os dois dias são invalidados.
    return this.finalizar(agendamento, [periodoAnterior, novoPeriodo], 'agendamento remarcado');
  }

  /** Paciente agenda para si. A clínica agenda em nome de um paciente e precisa informar qual. */
  private async resolverPaciente(pacienteIdInformado: string | undefined, usuario: UsuarioAutenticado): Promise<string> {
    if (usuario.papel === 'PACIENTE') {
      if (pacienteIdInformado && pacienteIdInformado !== usuario.id) {
        throw new AcessoNegado('Um paciente só pode agendar para si mesmo.');
      }
      return usuario.id;
    }
    if (!pacienteIdInformado) {
      throw new ErroDeValidacao('Informe pacienteId para agendar em nome de um paciente.');
    }
    if (!(await this.deps.pacientes.ehPaciente(pacienteIdInformado))) {
      throw new NaoEncontrado('Paciente não encontrado.');
    }
    return pacienteIdInformado;
  }

  private async buscarProfissionalAtivo(profissionalId: string): Promise<AgendaDoProfissional> {
    const profissional = await this.deps.profissionais.buscarAgenda(profissionalId);
    if (!profissional || !profissional.ativo) throw new NaoEncontrado('Profissional não encontrado.');
    return profissional;
  }

  /** O início pedido precisa coincidir com um horário da grade do profissional naquele dia. */
  private periodoNaGrade(profissional: AgendaDoProfissional, inicio: Date, agora: Date): Periodo {
    const data = dataNoFuso(inicio, this.deps.fuso);
    exigirDataNaJanela(data, agora, this.deps.fuso);
    const periodo = gerarPeriodosDoDia(data, profissional.horarios, profissional.duracaoConsultaMin, this.deps.fuso).find(
      (candidato) => candidato.inicio.getTime() === inicio.getTime(),
    );
    if (!periodo) {
      throw new RegraDeNegocio('Horário fora da grade de atendimento do profissional. Consulte a disponibilidade.');
    }
    return periodo;
  }

  /** O paciente só alcança os próprios agendamentos; para os dos outros a resposta é 404. */
  private async carregar(id: string, usuario: UsuarioAutenticado): Promise<Agendamento> {
    const agendamento = await this.deps.repositorio.buscarPorId(id);
    if (!agendamento || (usuario.papel === 'PACIENTE' && !agendamento.pertenceAoPaciente(usuario.id))) {
      throw new NaoEncontrado('Agendamento não encontrado.');
    }
    return agendamento;
  }

  /** Passos 3 e 4 de todo caso de uso que altera estado: invalidar o cache e publicar os eventos. */
  private async finalizar(
    agendamento: Agendamento,
    periodosAfetados: Periodo[],
    motivo: string,
  ): Promise<AgendamentoResponseDto> {
    const detalhe = await this.deps.repositorio.buscarDetalhe(agendamento.id);
    if (!detalhe) throw new NaoEncontrado('Agendamento não encontrado.');

    const datas = new Set(periodosAfetados.map((periodo) => dataNoFuso(periodo.inicio, this.deps.fuso)));
    await this.deps.cache.invalidar(
      [...datas].map((data) => chavesCache.disponibilidade(agendamento.profissionalId, data)),
      'disponibilidade',
      motivo,
    );

    for (const evento of agendamento.extrairEventos()) {
      const dados: DadosEventoAgendamento = {
        agendamentoId: detalhe.id,
        status: detalhe.status,
        inicio: detalhe.inicio.toISOString(),
        fim: detalhe.fim.toISOString(),
        profissional: { id: detalhe.profissional.id, nome: detalhe.profissional.nome },
        paciente: detalhe.paciente,
        motivoCancelamento: detalhe.motivoCancelamento,
        ...evento.extras,
      };
      await this.deps.publicador.publicar(evento.tipo, { ...dados });
    }
    return paraAgendamentoResponse(detalhe);
  }
}
