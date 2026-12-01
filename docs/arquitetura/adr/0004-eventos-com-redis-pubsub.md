# ADR 0004: Eventos de domínio com Redis Pub/Sub

- **Status:** Aceita
- **Data:** 2026-11-30

## Contexto

Quando um agendamento é criado, confirmado, remarcado ou cancelado, o paciente precisa ser
avisado. Avisar não faz parte da regra de agendar: se o envio demorar ou falhar, o agendamento
continua válido. Outras reações devem surgir depois, como lembrete e cobrança.

O contexto de Agendamento não deve conhecer quem reage às suas mudanças. E o envio não pode
aumentar o tempo de resposta da API.

## Decisão

O contexto de Agendamento **publica eventos de domínio no Redis Pub/Sub**, e os interessados
assinam.

**Publicação** ([`redis-publicador.ts`](../../../src/shared/events/redis-publicador.ts))

- O agregado `Agendamento` registra o evento quando o estado muda. O service publica depois que
  o PostgreSQL confirmou a gravação.
- Um canal por tipo: `agenda.eventos.agendamento.criado`, `.confirmado`, `.remarcado`,
  `.cancelado` e `.concluido`.
- Envelope comum a todos os eventos:

```json
{
  "id": "993f1615-be92-46b4-be91-6f4f845e9b70",
  "tipo": "agendamento.criado",
  "versao": 1,
  "ocorridoEm": "2026-11-30T05:46:06.469Z",
  "correlationId": "65337498-8e8a-48c0-9623-11b91374b1ea",
  "origem": "api",
  "dados": { "agendamentoId": "...", "status": "PENDENTE", "inicio": "...", "fim": "...",
             "profissional": { "id": "...", "nome": "..." },
             "paciente": { "id": "...", "nome": "...", "email": "..." },
             "motivoCancelamento": null }
}
```

- `correlationId` é o `X-Request-Id` da requisição que gerou o evento.
- O evento carrega os dados de que o consumidor precisa. O worker não consulta o banco.

**Assinatura** ([`redis-assinante.ts`](../../../src/shared/events/redis-assinante.ts))

- O worker usa uma conexão dedicada e `PSUBSCRIBE agenda.eventos.agendamento.*`.
- O tratamento de cada evento roda com o `correlationId` no contexto de log.
- Mensagem fora do formato é descartada e registrada. Erro em um evento não derruba o assinante.
- O envio da notificação tem novas tentativas com backoff exponencial.

**Logs que comprovam a circulação**

A API registra `evento publicado` com o canal, o id do evento e o número de assinantes que
receberam (o retorno do `PUBLISH`). O worker registra `evento recebido`, com a latência de
entrega, e `evento processado`. Os três levam o mesmo `requestId`
(ver [evidências](../../backend/evidencias.md)).

## Alternativas consideradas

| Alternativa | Por que não agora |
|---|---|
| **Chamada direta** (a API envia a notificação na própria requisição) | Acopla Agendamento a Notificações e soma o tempo do envio ao tempo de resposta. |
| **Redis Streams** com grupos de consumidores | Dá persistência, confirmação (ack) e reprocessamento. É o próximo passo natural, mas a disciplina pede Pub/Sub e a perda de uma notificação é tolerável no MVP. |
| **RabbitMQ ou Kafka** | Entrega garantida e roteamento rico, ao custo de mais um componente para operar. Desproporcional ao volume. |

## Consequências

**Positivas**

- Agendamento e Notificações evoluem separados: o único acoplamento é o contrato de eventos
  ([`eventos.ts`](../../../src/modules/agendamentos/eventos.ts)).
- A resposta da API não espera o envio.
- Um consumidor novo (lembrete, cobrança, painel) só precisa assinar os canais.

**Negativas e riscos aceitos**

- **Entrega no máximo uma vez.** O Pub/Sub não guarda mensagens: se o worker estiver fora no
  momento da publicação, o evento se perde. O log avisa quando um evento é publicado sem
  assinantes.
- **Sem transação entre banco e Redis.** Se a API cair entre gravar e publicar, a alteração
  fica gravada sem evento.
- **Sem repartição de carga.** Com duas instâncias do worker, as duas recebem a mesma mensagem
  e a notificação sairia duplicada. O worker roda em instância única.
- **Dado pessoal no evento.** O e-mail do paciente trafega no evento, dentro da rede interna.
  Nos logs ele aparece mascarado.

Por causa desses limites, nenhuma regra de negócio depende de um evento chegar: o estado do
agendamento está sempre no PostgreSQL.

**Rever quando**

- uma notificação passar a ser obrigatória (por exemplo, confirmação com validade legal); ou
- surgir um consumidor que não pode perder eventos, como a cobrança.

Evolução prevista nesse caso: padrão outbox no PostgreSQL com Redis Streams e consumidores
idempotentes.
