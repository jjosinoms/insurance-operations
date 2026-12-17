/**
 * Canal de envio de alertas. Neste projeto de portfólio o envio é
 * apenas registrado em log — nenhum e-mail/WhatsApp real é disparado.
 * Para produção, implemente esta interface com o provedor escolhido.
 */
export interface AlertSender {
  send(alert: { id: string; policyId: string; channel: string; clientName: string }): Promise<void>;
}

export const logSender: AlertSender = {
  async send(alert) {
    console.log(
      `[alert-sender] alerta ${alert.id} da apólice ${alert.policyId} ` +
        `para ${alert.clientName} via ${alert.channel} (simulado)`,
    );
  },
};
