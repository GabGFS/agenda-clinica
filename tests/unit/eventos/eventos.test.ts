import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mascararEmail, type Notificacao, type Notificador } from '../../../src/modules/notificacoes/notificador';
import { NotificacoesService } from '../../../src/modules/notificacoes/notificacoes.service';
import { canalDoEvento, type EventoDeDominio } from '../../../src/shared/events/evento';
import { RedisAssinanteDeEventos } from '../../../src/shared/events/redis-assinante';
import { RedisPublicadorDeEventos } from '../../../src/shared/events/redis-publicador';
import { contextoAtual, executarComContexto } from '../../../src/shared/http/contexto-requisicao';
import { Metricas } from '../../../src/shared/metrics/metricas';
import { loggerSilencioso } from '../../apoio/fakes';

/** Barramento em memória com o mesmo contrato do Redis: publish devolve o número de assinantes. */
class BarramentoEmMemoria {
  private ouvintes: Array<{ padrao: string; ouvinte: (mensagem: string, canal: string) => unknown }> = [];
  foraDoAr = false;

  async publish(canal: string, mensagem: string): Promise<number> {
    if (this.foraDoAr) throw new Error('Redis indisponível (simulado)');
    const destino = this.ouvintes.filter(({ padrao }) => canal.startsWith(padrao.replace(/\*$/, '')));
    destino.forEach(({ ouvinte }) => ouvinte(mensagem, canal));
    return destino.length;
  }

  async pSubscribe(padrao: string, ouvinte: (mensagem: string, canal: string) => unknown): Promise<void> {
    this.ouvintes.push({ padrao, ouvinte });
  }
}

const dadosDeAgendamento = {
  agendamentoId: 'ag-1',
  status: 'PENDENTE',
  inicio: '2026-12-03T12:00:00.000Z',
  fim: '2026-12-03T12:50:00.000Z',
  profissional: { id: 'prof-1', nome: 'Helena Prado' },
  paciente: { id: 'pac-1', nome: 'Ana Souza', email: 'ana.souza@exemplo.com' },
  motivoCancelamento: null,
};

function evento(tipo: string, dados: Record<string, unknown> = dadosDeAgendamento): EventoDeDominio {
  return { id: 'evt-1', tipo, versao: 1, ocorridoEm: new Date().toISOString(), correlationId: 'req-123', origem: 'api', dados };
}

const aguardarEntrega = (): Promise<void> => new Promise((resolver) => setImmediate(resolver));

describe('Publicação e assinatura de eventos', () => {
  it('o evento publicado chega ao assinante com envelope completo e correlationId da requisição', async () => {
    const barramento = new BarramentoEmMemoria();
    const metricas = new Metricas('teste');
    const recebidos: Array<{ evento: EventoDeDominio; requestIdNoContexto: string | undefined }> = [];

    const assinante = new RedisAssinanteDeEventos(barramento, loggerSilencioso, metricas);
    await assinante.assinar('agenda.eventos.agendamento.*', async (recebido) => {
      recebidos.push({ evento: recebido, requestIdNoContexto: contextoAtual()?.requestId });
    });

    const publicador = new RedisPublicadorDeEventos(barramento, loggerSilencioso, metricas, { origem: 'api', timeoutMs: 200 });
    await executarComContexto({ requestId: 'req-abc' }, () => publicador.publicar('agendamento.criado', dadosDeAgendamento));
    await aguardarEntrega();

    assert.equal(recebidos.length, 1);
    const { evento: recebido, requestIdNoContexto } = recebidos[0];
    assert.equal(recebido.tipo, 'agendamento.criado');
    assert.equal(recebido.versao, 1);
    assert.equal(recebido.origem, 'api');
    assert.equal(recebido.correlationId, 'req-abc');
    assert.deepEqual(recebido.dados, dadosDeAgendamento);
    assert.equal(requestIdNoContexto, 'req-abc', 'o tratador roda com o requestId de quem publicou');
  });

  it('usa um canal por tipo de evento', () => {
    assert.equal(canalDoEvento('agendamento.cancelado'), 'agenda.eventos.agendamento.cancelado');
  });

  it('falha ao publicar não lança: a requisição que já gravou no banco não é desfeita', async () => {
    const barramento = new BarramentoEmMemoria();
    barramento.foraDoAr = true;
    const publicador = new RedisPublicadorDeEventos(barramento, loggerSilencioso, new Metricas('teste'), { origem: 'api', timeoutMs: 200 });
    await assert.doesNotReject(publicador.publicar('agendamento.criado', dadosDeAgendamento));
  });

  it('mensagem fora do formato é descartada e erro do tratador não derruba o assinante', async () => {
    const assinante = new RedisAssinanteDeEventos(new BarramentoEmMemoria(), loggerSilencioso, new Metricas('teste'));
    let chamadas = 0;
    const tratar = async (): Promise<void> => {
      chamadas += 1;
      throw new Error('falha no tratador');
    };
    await assert.doesNotReject(assinante.receber('isto não é json', 'agenda.eventos.x', tratar));
    await assert.doesNotReject(assinante.receber(JSON.stringify({ tipo: 'sem-envelope' }), 'agenda.eventos.x', tratar));
    assert.equal(chamadas, 0);
    await assert.doesNotReject(assinante.receber(JSON.stringify(evento('agendamento.criado')), 'agenda.eventos.agendamento.criado', tratar));
    assert.equal(chamadas, 1);
  });
});

describe('NotificacoesService (consumidor)', () => {
  class NotificadorDeTeste implements Notificador {
    enviadas: Notificacao[] = [];
    falhasRestantes = 0;
    async enviar(notificacao: Notificacao): Promise<void> {
      if (this.falhasRestantes > 0) {
        this.falhasRestantes -= 1;
        throw new Error('provedor de e-mail fora');
      }
      this.enviadas.push(notificacao);
    }
  }

  const criar = (notificador: NotificadorDeTeste) =>
    new NotificacoesService(notificador, loggerSilencioso, { tentativas: 3, atrasoBaseMs: 1, fuso: 'America/Sao_Paulo' });

  it('monta a mensagem do paciente no fuso da clínica', async () => {
    const notificador = new NotificadorDeTeste();
    await criar(notificador).tratarEvento(evento('agendamento.criado'));
    assert.equal(notificador.enviadas.length, 1);
    assert.equal(notificador.enviadas[0].destinatario, 'ana.souza@exemplo.com');
    assert.match(notificador.enviadas[0].mensagem, /Olá, Ana Souza\. Seu pedido de consulta com Helena Prado em 03\/12\/2026 às 09:00/);
  });

  it('inclui motivo no cancelamento e horário anterior na remarcação', () => {
    const service = criar(new NotificadorDeTeste());
    const cancelado = service.montar(evento('agendamento.cancelado', { ...dadosDeAgendamento, motivoCancelamento: 'Imprevisto' }));
    assert.match(cancelado?.mensagem ?? '', /foi cancelada\. Motivo: Imprevisto\./);
    const remarcado = service.montar(evento('agendamento.remarcado', { ...dadosDeAgendamento, inicioAnterior: '2026-12-02T12:00:00.000Z' }));
    assert.match(remarcado?.mensagem ?? '', /remarcada de 02\/12\/2026 às 09:00 para 03\/12\/2026 às 09:00/);
  });

  it('tenta de novo quando o envio falha e entrega na tentativa seguinte', async () => {
    const notificador = new NotificadorDeTeste();
    notificador.falhasRestantes = 2;
    await criar(notificador).tratarEvento(evento('agendamento.confirmado'));
    assert.equal(notificador.enviadas.length, 1);
  });

  it('desiste depois de esgotar as tentativas', async () => {
    const notificador = new NotificadorDeTeste();
    notificador.falhasRestantes = 5;
    await assert.rejects(criar(notificador).tratarEvento(evento('agendamento.confirmado')), /provedor de e-mail fora/);
  });

  it('ignora evento sem notificação associada ou com dados incompletos', async () => {
    const notificador = new NotificadorDeTeste();
    const service = criar(notificador);
    await service.tratarEvento(evento('agendamento.concluido'));
    await service.tratarEvento(evento('agendamento.criado', { agendamentoId: 'ag-1' }));
    assert.equal(notificador.enviadas.length, 0);
  });

  it('mascara o e-mail para os logs', () => {
    assert.equal(mascararEmail('ana.souza@exemplo.com'), 'a***@exemplo.com');
    assert.equal(mascararEmail('invalido'), '***');
  });
});
