"use server";

// Conferência dos pagamentos/renovações pedidos pelo WhatsApp (2026-12-03,
// pedido do Diego: "precisa de um comprovante pra eu saber que ela mesma
// pagou, e isso ser atualizado só depois da verificação"). O menu só
// registra o pedido e guarda a foto; pacote e cobrança mudam AQUI, quando
// a Hanna confirma.

import { createClient } from "@/lib/supabase/server";
import { duasEtapasOk, ERRO_DUAS_ETAPAS } from "@/lib/duasEtapas";
import { createAdminClient } from "@/lib/supabase/admin";
import { revalidatePath } from "next/cache";
import { executarRenovacao } from "@/lib/renovacaoServidor";
import { enviarTextoWhatsApp } from "@/lib/lembretesServidor";
import { ATELIE_WHATSAPP } from "@/lib/whatsapp";
import type { Resultado } from "@/lib/resultado";

async function exigirAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: perfil } = await supabase.from("profiles").select("role").eq("auth_user_id", user.id).maybeSingle();
  return perfil?.role === "admin" && (await duasEtapasOk(supabase)) ? supabase : null;
}

export interface RenovacaoParaConferir {
  id: string;
  nome: string;
  descricao: string;
  valor: number | null;
  /** Link temporário (1h) da foto do comprovante. */
  comprovanteUrl: string | null;
  quando: string;
}

const DESCRICAO = { pacote: "Renovar: pacote de 4 aulas", avulsa: "Renovar: aula avulsa", pendente: "Pagar cobrança pendente" } as const;

/** Lista vazia se a tabela ainda não existe (SQL não rodado). */
export async function listarRenovacoesWhatsapp(): Promise<RenovacaoParaConferir[]> {
  const supabase = await exigirAdmin();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("renovacoes_whatsapp")
    .select("id, tipo, valor, comprovante_path, criado_em, profiles(nome)")
    .eq("status", "aguardando_conferencia")
    .order("criado_em")
    .overrideTypes<Array<{ id: string; tipo: keyof typeof DESCRICAO; valor: number | null; comprovante_path: string | null; criado_em: string; profiles: { nome: string } | null }>, { merge: false }>();
  if (error || !data?.length) return [];

  const admin = createAdminClient();
  return Promise.all(
    data.map(async (r) => {
      const assinada = r.comprovante_path ? await admin.storage.from("comprovantes").createSignedUrl(r.comprovante_path, 3600) : null;
      return {
        id: r.id,
        nome: r.profiles?.nome ?? "Aluno",
        descricao: DESCRICAO[r.tipo],
        valor: r.valor != null ? Number(r.valor) : null,
        comprovanteUrl: assinada?.data?.signedUrl ?? null,
        quando: new Date(r.criado_em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }),
      };
    })
  );
}

/** Confirma: renova o pacote (ou quita a cobrança pendente), marca como
 *  pago com o comprovante anexado e avisa a pessoa no WhatsApp. */
export async function confirmarRenovacaoWhatsapp(id: string): Promise<Resultado> {
  if (!(await exigirAdmin())) return { ok: false, erro: "Só admin pode fazer isso." };
  const admin = createAdminClient();

  // Trava contra clique duplo: só um consegue tirar de "aguardando_conferencia".
  const { data: tomados, error } = await admin
    .from("renovacoes_whatsapp")
    .update({ status: "confirmada", resolvido_em: new Date().toISOString() })
    .eq("id", id)
    .eq("status", "aguardando_conferencia")
    .select("aluno_id, telefone, tipo, pagamento_id, comprovante_path");
  if (error) return { ok: false, erro: `Não deu pra confirmar: ${error.message}` };
  const r = tomados?.[0];
  if (!r) return { ok: false, erro: "Esse pedido já foi resolvido." };
  const voltar = () => admin.from("renovacoes_whatsapp").update({ status: "aguardando_conferencia", resolvido_em: null }).eq("id", id);

  let pagamentoId = r.pagamento_id;
  if (r.tipo === "pacote" || r.tipo === "avulsa") {
    const renovado = await executarRenovacao(admin, r.aluno_id, r.tipo, { bloquearComPendente: false });
    if (!renovado.ok) {
      await voltar();
      return { ok: false, erro: renovado.erro };
    }
    pagamentoId = renovado.pagamento.id;
  }
  if (!pagamentoId) {
    await voltar();
    return { ok: false, erro: "A cobrança desse pedido não existe mais." };
  }
  const { error: ePago } = await admin.from("pagamentos").update({ status: "pago", pago_em: new Date().toISOString() }).eq("id", pagamentoId);
  if (ePago) {
    await voltar();
    return { ok: false, erro: `Não deu pra marcar como pago: ${ePago.message}` };
  }
  // Liga o pedido ao pagamento: é por aqui que Pagamentos acha o
  // comprovante depois ("Ver comprovante" no histórico).
  await admin.from("renovacoes_whatsapp").update({ pagamento_id: pagamentoId }).eq("id", id);

  await enviarTextoWhatsApp(
    r.telefone,
    r.tipo === "pendente" ? "✅ Pagamento confirmado! Está tudo em dia. Obrigada!" : "✅ Pagamento confirmado! Seu pacote novo começa a contar na próxima aula. Até lá! 🏺"
  );
  revalidatePath("/dashboard");
  revalidatePath("/pagamentos");
  revalidatePath("/alunos", "layout");
  return { ok: true };
}

export async function recusarRenovacaoWhatsapp(id: string): Promise<Resultado> {
  if (!(await exigirAdmin())) return { ok: false, erro: "Só admin pode fazer isso." };
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("renovacoes_whatsapp")
    .update({ status: "recusada", resolvido_em: new Date().toISOString() })
    .eq("id", id)
    .eq("status", "aguardando_conferencia")
    .select("telefone");
  if (error) return { ok: false, erro: `Não deu pra recusar: ${error.message}` };
  if (!data?.[0]) return { ok: false, erro: "Esse pedido já foi resolvido." };
  await enviarTextoWhatsApp(data[0].telefone, `Não consegui confirmar seu pagamento com esse comprovante. Fala com a Hanna pra ver o que aconteceu: https://wa.me/${ATELIE_WHATSAPP}`);
  revalidatePath("/dashboard");
  return { ok: true };
}
