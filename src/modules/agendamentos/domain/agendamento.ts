import { RegraDeNegocio } from '../../../shared/errors/app-error';
import type { TipoEventoAgendamento } from '../eventos';
import { Periodo } from './periodo';
import { ANTECEDENCIA_MINIMA_DO_PACIENTE_MIN } from './politicas';
import { estaAtivo, type StatusAgendamento } from './status-agendamento';

export interface PropsAgendamento {
  id: string;
  profissionalId: string;
  pacienteId: string;
  periodo: Periodo;
  status: StatusAgendamento;
  observacao: string | null;
  motivoCancelamento: string | null;
  /** Controle de concorrência otimista: incrementada a cada gravação. */
  versao: number;
}

/** Evento de domínio registrado pelo agregado e publicado depois que a gravação é confirmada. */
export interface EventoPendente {
  tipo: TipoEventoAgendamento;
  /** Dados específicos do evento, além do estado do agendamento. */
  extras: Record<string, unknown>;
}

/**
 * Raiz do agregado Agendamento (Entity com identidade própria).
 *
 * Toda mudança de estado passa pelos métodos desta classe, que garantem as invariantes:
 * só se agenda no futuro; só agendamento ativo é confirmado, cancelado ou remarcado;
 * o paciente respeita a antecedência mínima; só se conclui o que foi confirmado e já começou.
 * Profissional e paciente pertencem a outros contextos e são referenciados apenas pelo id.
 */
export class Agendamento {
  private eventos: EventoPendente[] = [];

  private constructor(private props: PropsAgendamento) {}

  /** Fábrica de um agendamento novo. */
  static agendar(
    dados: { id: string; profissionalId: string; pacienteId: string; periodo: Periodo; observacao: string | null },
    agora: Date,
  ): Agendamento {
    if (dados.periodo.inicio.getTime() <= agora.getTime()) {
      throw new RegraDeNegocio('Não é possível agendar em um horário que já passou.');
    }
    const agendamento = new Agendamento({ ...dados, status: 'PENDENTE', motivoCancelamento: null, versao: 1 });
    agendamento.registrar('agendamento.criado');
    return agendamento;
  }

  /** Reconstrói o agregado a partir do que está gravado, sem gerar eventos. */
  static reconstituir(props: PropsAgendamento): Agendamento {
    return new Agendamento({ ...props });
  }

  get id(): string {
    return this.props.id;
  }
  get profissionalId(): string {
    return this.props.profissionalId;
  }
  get pacienteId(): string {
    return this.props.pacienteId;
  }
  get periodo(): Periodo {
    return this.props.periodo;
  }
  get status(): StatusAgendamento {
    return this.props.status;
  }
  get observacao(): string | null {
    return this.props.observacao;
  }
  get motivoCancelamento(): string | null {
    return this.props.motivoCancelamento;
  }
  get versao(): number {
    return this.props.versao;
  }

  pertenceAoPaciente(pacienteId: string): boolean {
    return this.props.pacienteId === pacienteId;
  }

  confirmar(): void {
    if (this.props.status !== 'PENDENTE') {
      throw new RegraDeNegocio(`Só é possível confirmar um agendamento pendente (status atual: ${this.props.status}).`);
    }
    this.props.status = 'CONFIRMADO';
    this.registrar('agendamento.confirmado');
  }

  cancelar(dados: { motivo: string | null; porPaciente: boolean }, agora: Date): void {
    this.exigirAtivo('cancelar');
    if (dados.porPaciente) this.exigirAntecedenciaDoPaciente('cancelar', agora);
    this.props.status = 'CANCELADO';
    this.props.motivoCancelamento = dados.motivo;
    this.registrar('agendamento.cancelado');
  }

  remarcar(novoPeriodo: Periodo, dados: { porPaciente: boolean }, agora: Date): void {
    this.exigirAtivo('remarcar');
    if (novoPeriodo.inicio.getTime() <= agora.getTime()) {
      throw new RegraDeNegocio('Não é possível remarcar para um horário que já passou.');
    }
    if (novoPeriodo.igualA(this.props.periodo)) {
      throw new RegraDeNegocio('O novo horário é igual ao horário atual.');
    }
    if (dados.porPaciente) this.exigirAntecedenciaDoPaciente('remarcar', agora);
    const inicioAnterior = this.props.periodo.inicio.toISOString();
    this.props.periodo = novoPeriodo;
    // O novo horário precisa ser confirmado de novo pela clínica.
    this.props.status = 'PENDENTE';
    this.registrar('agendamento.remarcado', { inicioAnterior });
  }

  concluir(agora: Date): void {
    if (this.props.status !== 'CONFIRMADO') {
      throw new RegraDeNegocio(`Só é possível concluir um agendamento confirmado (status atual: ${this.props.status}).`);
    }
    if (this.props.periodo.inicio.getTime() > agora.getTime()) {
      throw new RegraDeNegocio('Só é possível concluir o agendamento depois do horário de início.');
    }
    this.props.status = 'CONCLUIDO';
    this.registrar('agendamento.concluido');
  }

  /** Entrega os eventos acumulados e limpa a lista. Chamado depois que o repositório grava. */
  extrairEventos(): EventoPendente[] {
    const eventos = this.eventos;
    this.eventos = [];
    return eventos;
  }

  private exigirAtivo(acao: string): void {
    if (!estaAtivo(this.props.status)) {
      throw new RegraDeNegocio(`Não é possível ${acao} um agendamento com status ${this.props.status}.`);
    }
  }

  private exigirAntecedenciaDoPaciente(acao: string, agora: Date): void {
    if (this.props.periodo.minutosAte(agora) < ANTECEDENCIA_MINIMA_DO_PACIENTE_MIN) {
      throw new RegraDeNegocio(
        `Para ${acao} é preciso ter pelo menos ${ANTECEDENCIA_MINIMA_DO_PACIENTE_MIN} minutos de antecedência. ` +
          'Entre em contato com a clínica.',
      );
    }
  }

  private registrar(tipo: TipoEventoAgendamento, extras: Record<string, unknown> = {}): void {
    this.eventos.push({ tipo, extras });
  }
}
