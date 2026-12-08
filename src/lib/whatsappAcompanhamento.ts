import { createAdminClient } from "@/lib/supabase/admin";
import { enviarInterativoWhatsApp } from "@/lib/lembretesServidor";

// "Conseguiu tirar sua dúvida?" (2026-12-08, pedido do Diego: depois de um
// tempinho, perguntar se a pessoa tirou a dúvida pelo menu; se não, passar
// o contato da Hanna). Roda junto com o agendador dos lembretes. É resposta
// dentro das 24h da última mensagem da pessoa, então não tem custo na Meta.
// Só servidor (service_role), sem "use server".

/** Quanto tempo depois da última resposta do menu a pergunta pode sair. */
const ESPERA_MIN = 15;
/** Não pergunta sobre conversa velha (ex.: no primeiro dia ligado). */
const LIMITE_HORAS = 6;

/** Respostas do menu que valem a pergunta — pedido de peça, lembrete,
 *  pagamento e "Falar com a Hanna" já têm o próprio desfecho. */
const TEMAS_COM_PERGUNTA = ["turmas", "oficinas", "pacote", "endereco"];

export const ACOMPANHAMENTO = { sim: "duvida_sim", nao: "duvida_nao" } as const;

export function mensagemAcompanhamento() {
  return {
    type: "interactive",
    interactive: {
      type: "button",
      body: { text: "Conseguiu tirar sua dúvida? 😊" },
      action: {
        buttons: [
          { type: "reply", reply: { id: ACOMPANHAMENTO.sim, title: "Sim, obrigado(a)!" } },
          { type: "reply", reply: { id: ACOMPANHAMENTO.nao, title: "Falar com a Hanna" } },
        ],
      },
    },
  };
}

export async function executarAcompanhamento(agora: Date = new Date()): Promise<{ enviados: number }> {
  const admin = createAdminClient();
  const ate = new Date(agora.getTime() - ESPERA_MIN * 60 * 1000).toISOString();
  const desde = new Date(agora.getTime() - LIMITE_HORAS * 3600 * 1000).toISOString();

  // Tudo o que o número mandou no período, pra achar a última resposta do
  // menu de cada pessoa e ver se já perguntou depois dela.
  const { data: enviadas, error } = await admin
    .from("whatsapp_enviadas")
    .select("telefone, assunto, enviada_em")
    .gte("enviada_em", desde)
    .order("enviada_em", { ascending: true });
  if (error || !enviadas?.length) return { enviados: 0 };

  const ultimaPorTelefone = new Map<string, { assunto: string | null; enviada_em: string }>();
  for (const e of enviadas) ultimaPorTelefone.set(e.telefone, { assunto: e.assunto, enviada_em: e.enviada_em });

  let enviados = 0;
  for (const [telefone, ultima] of ultimaPorTelefone) {
    // A última coisa enviada pra pessoa tem que ser uma resposta do menu,
    // de pelo menos ESPERA_MIN atrás. Se a última já é a pergunta (ou um
    // menu, um lembrete...), não pergunta de novo.
    if (!ultima.assunto || !TEMAS_COM_PERGUNTA.includes(ultima.assunto) || ultima.enviada_em > ate) continue;
    // Se a pessoa escreveu depois disso, a conversa seguiu — não interrompe.
    const { count } = await admin
      .from("whatsapp_respostas")
      .select("id", { count: "exact", head: true })
      .eq("telefone", telefone)
      .gt("recebida_em", ultima.enviada_em);
    if ((count ?? 0) > 0) continue;

    // Trava de custo (Diego: "não quero que seja cobrado"): só dentro das
    // 24h desde a última mensagem da pessoa, quando a Meta não cobra. Com
    // folga de 1h, e sem isso nem tenta (fora da janela a Meta recusaria).
    const { count: escreveuHaPouco } = await admin
      .from("whatsapp_respostas")
      .select("id", { count: "exact", head: true })
      .eq("telefone", telefone)
      .gte("recebida_em", new Date(agora.getTime() - 23 * 3600 * 1000).toISOString());
    if ((escreveuHaPouco ?? 0) === 0) continue;

    const r = await enviarInterativoWhatsApp(telefone, mensagemAcompanhamento(), "acompanhamento");
    if (r.ok) enviados++;
  }
  return { enviados };
}
