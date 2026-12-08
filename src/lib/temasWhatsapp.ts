// Temas das conversas do número de avisos (2026-12-08, pedido do Diego:
// ver as conversas e baixar em planilha "por tema... por número com nome").
// Puro, sem servidor: usado pelo webhook (pra marcar cada mensagem), pelo
// registro do que o número envia e pela tela de Conversas.

/** Valores gravados em `assunto` (whatsapp_respostas e whatsapp_enviadas). */
export const TEMAS: Record<string, string> = {
  turmas: "Turmas regulares",
  oficinas: "Oficinas",
  encomenda: "Peças personalizadas",
  pacote: "Pacote e pagamentos",
  lembrete: "Lembretes",
  endereco: "Onde estamos",
  hanna: "Falar com a Hanna",
  menu: "Menu",
  acompanhamento: "Conseguiu tirar a dúvida?",
  outros: "Dúvidas e outros",
};

/** Tema pra exibir/filtrar. "encomenda_inicio" (escolheu Peças
 *  personalizadas, marca usada pelo webhook pra abrir o pedido) e
 *  "pagamento" (comprovante) entram nos temas de sempre. */
export function temaDe(assunto: string | null | undefined): string {
  if (!assunto) return "outros";
  if (assunto === "encomenda_inicio") return "encomenda";
  if (assunto === "pagamento") return "pacote";
  return assunto in TEMAS ? assunto : "outros";
}

/** Tema da opção escolhida no menu (ids de whatsappMenu.ts). */
export function temaDaOpcao(id: string): string | null {
  if (id === "menu_turmas" || id.startsWith("turmas_")) return "turmas";
  if (id === "menu_oficinas" || id.startsWith("oficinas_")) return "oficinas";
  if (id === "menu_encomendas" || id.startsWith("encomendas_")) return "encomenda_inicio";
  if (id === "menu_renovar" || id.startsWith("renovar_") || id === "pagar_pendente") return "pacote";
  if (id === "menu_endereco") return "endereco";
  if (id === "menu_hanna") return "hanna";
  if (id.startsWith("duvida_")) return "acompanhamento";
  return null;
}

type Interativa = {
  type?: string;
  body?: { text?: string };
  action?: { button?: string; sections?: { rows?: { title?: string }[] }[]; buttons?: { reply?: { title?: string } }[] };
};

/** Texto legível de uma mensagem enviada pra API da Meta (pra guardar no
 *  histórico do jeito que a pessoa viu). */
export function textoDaMensagem(msg: Record<string, unknown>): { texto: string; tipo: string } {
  if (msg.type === "text") return { texto: String((msg.text as { body?: string })?.body ?? ""), tipo: "texto" };
  if (msg.type === "interactive") {
    const i = (msg.interactive ?? {}) as Interativa;
    const corpo = i.body?.text ?? "";
    if (i.type === "list") {
      const opcoes = (i.action?.sections ?? []).flatMap((s) => (s.rows ?? []).map((r) => r.title)).filter(Boolean);
      return { texto: `${corpo}\n\n[${i.action?.button ?? "Opções"}: ${opcoes.join(" · ")}]`, tipo: "menu" };
    }
    const botoes = (i.action?.buttons ?? []).map((b) => b.reply?.title).filter(Boolean);
    return { texto: botoes.length ? `${corpo}\n\n[Botões: ${botoes.join(" · ")}]` : corpo, tipo: "botoes" };
  }
  return { texto: `[${String(msg.type ?? "mensagem")}]`, tipo: String(msg.type ?? "outro") };
}
