import { createAdminClient } from "@/lib/supabase/admin";

// Alertas de segurança (2026-12-08, pedido do Diego: "cada vez que trocar
// informações importantes, ex. o Pix, ou alguma conversa estranha, ter um
// aviso nos e-mails cadastrados como admin"). Cada alerta vira:
//  1. um aviso fixo "pra mim" no topo do painel (tabela `avisos`, a mesma
//     faixa vermelha que já existia) — funciona sem configurar nada;
//  2. um e-mail pra todo admin ativo com e-mail, quando RESEND_API_KEY
//     estiver configurada na Vercel (Resend, https://resend.com).
// Nunca lança erro: um alerta que falha não pode desfazer a ação em si.
// Só servidor (service_role), sem "use server".

const fmt = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export interface Alerta {
  /** Curto, vira a faixa do painel e o assunto do e-mail. */
  titulo: string;
  /** Linhas extras do e-mail (o que mudou, de quê pra quê). */
  detalhes?: string[];
  /** Nome de quem fez, quando foi alguém do painel. */
  quem?: string | null;
  /** Não repete o mesmo alerta (ex.: o mesmo número insistindo) dentro de 6h. */
  naoRepetir?: string;
}

export async function alertarSeguranca({ titulo, detalhes = [], quem, naoRepetir }: Alerta): Promise<void> {
  try {
    const admin = createAdminClient();
    const quando = fmt.format(new Date()).replace(",", " às");
    const faixa = `🔒 ${titulo}${quem ? ` · por ${quem}` : ""} · ${quando}${naoRepetir ? ` · ${naoRepetir}` : ""}`;

    if (naoRepetir) {
      const { count } = await admin
        .from("avisos")
        .select("id", { count: "exact", head: true })
        .eq("destinatario", "admin")
        .ilike("texto", `%${titulo}%${naoRepetir}%`)
        .gte("criado_em", new Date(Date.now() - 6 * 3600 * 1000).toISOString());
      if ((count ?? 0) > 0) return;
    }
    await admin.from("avisos").insert({ texto: faixa, destinatario: "admin" });

    const chave = process.env.RESEND_API_KEY;
    if (!chave) return;
    const { data: admins } = await admin.from("profiles").select("email").eq("role", "admin").not("auth_user_id", "is", null).not("email", "is", null);
    const para = [...new Set((admins ?? []).map((a) => a.email!.trim()).filter((e) => e.includes("@")))];
    if (para.length === 0) return;
    const corpo = [
      titulo,
      "",
      ...(quem ? [`Quem: ${quem}`] : []),
      `Quando: ${quando}`,
      ...(detalhes.length ? ["", ...detalhes] : []),
      "",
      "Se não foi você nem alguém da equipe, entre no app, confira em Configurações e troque sua senha.",
      "https://app.mtcst.com/configuracoes",
    ].join("\n");
    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${chave}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: process.env.ALERTAS_REMETENTE || "MTCST <onboarding@resend.dev>", to: para, subject: `🔒 MTCST: ${titulo}`, text: corpo }),
      signal: AbortSignal.timeout(10000),
    });
  } catch (e) {
    console.error("[alerta de segurança]", e);
  }
}
