import type { Logger } from '../../shared/logger/logger';

export interface Notificacao {
  destinatario: string;
  assunto: string;
  mensagem: string;
}

/** Porta de envio. Trocar o envio simulado por e-mail ou WhatsApp reais é trocar esta implementação. */
export interface Notificador {
  enviar(notificacao: Notificacao): Promise<void>;
}

/** Esconde o início do e-mail nos logs: `ana.souza@exemplo.com` vira `a***@exemplo.com`. */
export function mascararEmail(email: string): string {
  const [usuario, dominio] = email.split('@');
  if (!usuario || !dominio) return '***';
  return `${usuario[0]}***@${dominio}`;
}

/**
 * Envio simulado: registra no log o que seria enviado. O projeto não integra um provedor
 * de e-mail; a integração real fica isolada atrás da interface `Notificador`.
 */
export class NotificadorSimulado implements Notificador {
  constructor(private readonly logger: Logger) {}

  async enviar(notificacao: Notificacao): Promise<void> {
    this.logger.info(
      { canalDeEnvio: 'email', destinatario: mascararEmail(notificacao.destinatario), assunto: notificacao.assunto },
      'notificação enviada (envio simulado)',
    );
  }
}
