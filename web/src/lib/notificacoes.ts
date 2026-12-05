// Quais notificações do Asaas ficam ligadas para quem paga. Não depende da rede.
// Combinado com o studio (Etapa 10a): três mensagens, só por WhatsApp:
// cobrança criada (com o link), cobrança vencida (uma vez, 1 dia depois do
// vencimento) e pagamento recebido (vale como recibo). E-mail, SMS e ligação
// desligados (e-mail e SMS custam R$ 0,99 por cobrança paga), e nada de
// lembrete antes do vencimento nem novos avisos depois.

// Como o Asaas devolve cada notificação do cliente (GET /customers/{id}/notifications).
export type NotificacaoAsaas = { id: string; event: string; scheduleOffset: number; enabled: boolean };

// O aviso "vencida" que dispara no dia em que a cobrança fica vencida (o Asaas
// a marca vencida no dia seguinte ao vencimento). Conferido no sandbox em
// 05/12/2026: a lista padrão tem PAYMENT_OVERDUE com 0 e com 7 dias.
export const offsetVencida = 0;

// O que vai no PUT /notifications/batch para cada notificação.
export type AjusteNotificacao = {
  id: string;
  enabled: boolean;
  emailEnabledForProvider: false;
  smsEnabledForProvider: false;
  emailEnabledForCustomer: false;
  smsEnabledForCustomer: false;
  phoneCallEnabledForCustomer: false;
  whatsappEnabledForCustomer: boolean;
};

const combinada = (n: NotificacaoAsaas) =>
  n.event === "PAYMENT_CREATED" ||
  n.event === "PAYMENT_RECEIVED" ||
  (n.event === "PAYMENT_OVERDUE" && n.scheduleOffset === offsetVencida);

// `ligadas` false: todas desligadas (quem paga não recebe nada do Asaas).
export function ajustesDasNotificacoes(lista: NotificacaoAsaas[], ligadas: boolean): AjusteNotificacao[] {
  return lista.map((n) => {
    const ligar = ligadas && combinada(n);
    return {
      id: n.id,
      enabled: ligar,
      emailEnabledForProvider: false,
      smsEnabledForProvider: false,
      emailEnabledForCustomer: false,
      smsEnabledForCustomer: false,
      phoneCallEnabledForCustomer: false,
      whatsappEnabledForCustomer: ligar,
    };
  });
}
