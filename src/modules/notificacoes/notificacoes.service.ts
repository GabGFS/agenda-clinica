import { DateTime } from 'luxon';
import { z } from 'zod';
import type { EventoDeDominio } from '../../shared/events/evento';
import type { Logger } from '../../shared/logger/logger';
import { comRetry } from '../../shared/resilience/retry';
import type { TipoEventoAgendamento } from '../agendamentos/eventos';
import type { Notificacao, Notificador } from './notificador';

/** Parte do evento de agendamento que este contexto usa. O resto do conteúdo é ignorado. */
const dadosDoAgendamento = z.object({
  agendamentoId: z.string(),
  inicio: z.string(),
  profissional: z.object({ nome: z.string() }),
  paciente: z.object({ nome: z.string(), email: z.string() }),
  motivoCancelamento: z.string().nullable().optional(),
  inicioAnterior: z.string().optional(),
});

type DadosDoAgendamento = z.infer<typeof dadosDoAgendamento>;

export interface OpcoesNotificacoes {
  tentativas: number;
  atrasoBaseMs: number;
  fuso: string;
}

/**
 * Contexto de Notificações: consumidor dos eventos de agendamento.
 * Traduz cada evento em uma mensagem para o paciente e envia com novas tentativas.
 */
export class NotificacoesService {
  constructor(
    private readonly notificador: Notificador,
    private readonly logger: Logger,
    private readonly opcoes: OpcoesNotificacoes,
  ) {}

  /** Tratador registrado no assinante de eventos. */
  tratarEvento = async (evento: EventoDeDominio): Promise<void> => {
    const notificacao = this.montar(evento);
    if (!notificacao) {
      this.logger.debug({ tipo: evento.tipo, eventoId: evento.id }, 'evento sem notificação associada');
      return;
    }
    await comRetry(() => this.notificador.enviar(notificacao), {
      tentativas: this.opcoes.tentativas,
      atrasoBaseMs: this.opcoes.atrasoBaseMs,
      aoFalhar: (erro, tentativa, atrasoMs) =>
        this.logger.warn(
          {
            eventoId: evento.id,
            tentativa,
            proximaTentativaEmMs: atrasoMs,
            motivo: erro instanceof Error ? erro.message : String(erro),
          },
          'falha no envio da notificação, nova tentativa agendada',
        ),
    });
  };

  montar(evento: EventoDeDominio): Notificacao | null {
    const resultado = dadosDoAgendamento.safeParse(evento.dados);
    if (!resultado.success) return null;
    const dados = resultado.data;
    const texto = this.textoPara(evento.tipo as TipoEventoAgendamento, dados);
    if (!texto) return null;
    return { destinatario: dados.paciente.email, assunto: texto.assunto, mensagem: `Olá, ${dados.paciente.nome}. ${texto.mensagem}` };
  }

  private textoPara(tipo: TipoEventoAgendamento, dados: DadosDoAgendamento): { assunto: string; mensagem: string } | null {
    const quando = this.formatar(dados.inicio);
    const profissional = dados.profissional.nome;
    switch (tipo) {
      case 'agendamento.criado':
        return {
          assunto: 'Recebemos o seu pedido de agendamento',
          mensagem: `Seu pedido de consulta com ${profissional} em ${quando} foi registrado e aguarda confirmação da clínica.`,
        };
      case 'agendamento.confirmado':
        return {
          assunto: 'Consulta confirmada',
          mensagem: `Sua consulta com ${profissional} em ${quando} está confirmada.`,
        };
      case 'agendamento.cancelado':
        return {
          assunto: 'Consulta cancelada',
          mensagem:
            `Sua consulta com ${profissional} em ${quando} foi cancelada.` +
            (dados.motivoCancelamento ? ` Motivo: ${dados.motivoCancelamento}.` : ''),
        };
      case 'agendamento.remarcado':
        return {
          assunto: 'Consulta remarcada',
          mensagem:
            `Sua consulta com ${profissional} foi remarcada` +
            (dados.inicioAnterior ? ` de ${this.formatar(dados.inicioAnterior)}` : '') +
            ` para ${quando} e aguarda nova confirmação.`,
        };
      case 'agendamento.concluido':
        // Atendimento encerrado: nada a avisar ao paciente.
        return null;
      default:
        return null;
    }
  }

  private formatar(instanteIso: string): string {
    return DateTime.fromISO(instanteIso, { zone: this.opcoes.fuso }).toFormat("dd/MM/yyyy 'às' HH:mm");
  }
}
