"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { telefoneParaWhatsApp, formatarTelefoneBR } from "@/lib/lembretes";
import { temaDe } from "@/lib/temasWhatsapp";
import type { Resultado } from "@/lib/resultado";

// Tela de Conversas (2026-12-08, pedido do Diego: "ver a conversa
// completa" e baixar em planilha por tema e por número com nome). Junta o
// que a pessoa mandou (whatsapp_respostas) com o que o número respondeu
// (whatsapp_enviadas). As duas tabelas só deixam admin ler (RLS).

async function exigirAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Não autenticado.");
  const { data: perfil } = await supabase.from("profiles").select("role").eq("auth_user_id", user.id).maybeSingle();
  if (perfil?.role !== "admin") throw new Error("Só admin pode fazer isso.");
  return supabase;
}

export interface MensagemConversa {
  id: string;
  /** Agrupa a mesma pessoa: o WhatsApp às vezes manda o celular sem o 9. */
  chave: string;
  telefone: string;
  direcao: "recebida" | "enviada";
  texto: string;
  tema: string;
  quando: string;
  /** Já no fuso do ateliê, formatados no servidor. */
  data: string;
  hora: string;
  lida: boolean;
}

export interface ContatoConversa {
  chave: string;
  telefone: string;
  telefoneFormatado: string;
  nome: string | null;
  ehAluno: boolean;
}

const ROTULO_TIPO: Record<string, string> = { image: "foto", document: "arquivo", audio: "áudio", video: "vídeo", sticker: "figurinha", location: "localização" };

function chave(digitos: string): string {
  return digitos.length === 13 && digitos[4] === "9" ? digitos.slice(0, 4) + digitos.slice(5) : digitos;
}

const fmtData = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" });
const fmtHora = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export async function getConversas(): Promise<{ mensagens: MensagemConversa[]; contatos: ContatoConversa[]; historicoCompleto: boolean }> {
  const supabase = await exigirAdmin();
  const [recebidas, enviadas, perfis] = await Promise.all([
    supabase.from("whatsapp_respostas").select("*").order("recebida_em", { ascending: false }).limit(3000),
    supabase.from("whatsapp_enviadas").select("*").order("enviada_em", { ascending: false }).limit(3000),
    supabase.from("profiles").select("id, nome, telefone").not("telefone", "is", null),
  ]);

  // Nome: cadastro de aluno (pelo telefone) > nome do perfil do WhatsApp.
  const alunoPorChave = new Map<string, string>();
  for (const p of perfis.data ?? []) {
    const tel = telefoneParaWhatsApp(p.telefone);
    if (tel) alunoPorChave.set(chave(tel), p.nome);
  }
  const contatos = new Map<string, ContatoConversa>();
  function contato(telefone: string, nomeWhatsapp?: string | null) {
    const k = chave(telefone);
    const atual = contatos.get(k);
    const aluno = alunoPorChave.get(k);
    if (!atual) {
      contatos.set(k, { chave: k, telefone, telefoneFormatado: formatarTelefoneBR(telefone), nome: aluno ?? nomeWhatsapp ?? null, ehAluno: !!aluno });
    } else if (!atual.nome && nomeWhatsapp) {
      atual.nome = nomeWhatsapp;
    }
    return k;
  }

  const mensagens: MensagemConversa[] = [];
  for (const r of recebidas.data ?? []) {
    const quando = new Date(r.recebida_em);
    mensagens.push({
      id: r.id,
      chave: contato(r.telefone, r.nome_whatsapp),
      telefone: r.telefone,
      direcao: "recebida",
      texto: r.texto ?? `[${ROTULO_TIPO[r.tipo] ?? "mensagem"}]`,
      tema: temaDe(r.assunto),
      quando: r.recebida_em,
      data: fmtData.format(quando),
      hora: fmtHora.format(quando),
      lida: r.lida,
    });
  }
  // Sem a tabela (SQL de 2026-12-08 não rodado), segue só com as recebidas.
  for (const e of enviadas.error ? [] : enviadas.data ?? []) {
    const quando = new Date(e.enviada_em);
    mensagens.push({
      id: e.id,
      chave: contato(e.telefone),
      telefone: e.telefone,
      direcao: "enviada",
      texto: e.texto,
      tema: temaDe(e.assunto),
      quando: e.enviada_em,
      data: fmtData.format(quando),
      hora: fmtHora.format(quando),
      lida: true,
    });
  }
  mensagens.sort((a, b) => a.quando.localeCompare(b.quando));
  return { mensagens, contatos: [...contatos.values()], historicoCompleto: !enviadas.error };
}

/** Abriu a conversa: o que a pessoa mandou conta como lido. */
export async function marcarConversaLida(ids: string[]): Promise<Resultado> {
  const supabase = await exigirAdmin();
  if (ids.length === 0) return { ok: true };
  const { error } = await supabase.from("whatsapp_respostas").update({ lida: true }).in("id", ids.slice(0, 500));
  if (error) return { ok: false, erro: `Não deu pra marcar como lida: ${error.message}` };
  revalidatePath("/configuracoes");
  revalidatePath("/dashboard");
  return { ok: true };
}
