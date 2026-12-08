"use server";

import { createClient } from "@/lib/supabase/server";
import { duasEtapasOk, ERRO_DUAS_ETAPAS } from "@/lib/duasEtapas";
import { alertarSeguranca } from "@/lib/alertasSeguranca";
import { revalidatePath } from "next/cache";
import { planejarLembretes, enviarModeloWhatsApp, whatsappConfigurado, statusNumeroWhatsApp, registrarNumeroWhatsApp, type LembretePlanejado, type StatusNumero } from "@/lib/lembretesServidor";
import { primeiroNome, telefoneParaWhatsApp, formatarTelefoneBR, hojeNoAtelie } from "@/lib/lembretes";
import type { Resultado } from "@/lib/resultado";
import type { LembreteEnviado, LembretesModo } from "@/types/database";

// Lado do admin dos lembretes por WhatsApp (tela de Configurações). A
// prévia e o envio de teste usam service_role por dentro
// (lembretesServidor.ts), por isso todas checam admin em código antes.

async function exigirAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Não autenticado.");
  const { data: perfil } = await supabase.from("profiles").select("nome, role").eq("auth_user_id", user.id).maybeSingle();
  if (perfil?.role !== "admin") throw new Error("Só admin pode fazer isso.");
  if (!(await duasEtapasOk(supabase))) throw new Error(ERRO_DUAS_ETAPAS);
  return { supabase, nome: perfil.nome };
}

export interface RespostaAluno {
  id: string;
  /** Nome do cadastro do aluno; sem cadastro, o nome do perfil do WhatsApp. */
  nome: string | null;
  /** Como o WhatsApp identifica o número (só dígitos, com 55) — serve pro link "Responder". */
  telefone: string;
  telefoneFormatado: string;
  texto: string | null;
  tipo: string;
  lida: boolean;
  /** true = descrição de um pedido de peça personalizada (menu do WhatsApp). */
  pedidoPeca: boolean;
  /** Já formatado no servidor, no fuso do ateliê (evita diferença de formato servidor × navegador). */
  quando: string;
}

export interface PainelLembretes {
  /** false = as tabelas dos lembretes ainda não foram criadas no banco. */
  instalado: boolean;
  apiConfigurada: boolean;
  agendamentoConfigurado: boolean;
  respostasConfigurado: boolean;
  modo: LembretesModo;
  numeroTeste: string;
  ultimosEnvios: (Pick<LembreteEnviado, "id" | "tipo" | "data_referencia" | "nome" | "status" | "erro"> & { resposta?: LembreteEnviado["resposta"] })[];
  respostas: RespostaAluno[];
  /** Situação do número na Meta; null = conta não configurada ou sem resposta. */
  numero: StatusNumero | null;
}

interface RespostaComAluno {
  id: string;
  telefone: string;
  nome_whatsapp: string | null;
  texto: string | null;
  tipo: string;
  lida: boolean;
  recebida_em: string;
  assunto?: string | null;
  profiles: { nome: string } | null;
}

export async function getLembretesPainel(): Promise<PainelLembretes> {
  const { supabase } = await exigirAdmin();
  const base = {
    numero: whatsappConfigurado() ? await statusNumeroWhatsApp() : null,
    apiConfigurada: whatsappConfigurado(),
    agendamentoConfigurado: !!process.env.CRON_SECRET,
    respostasConfigurado: !!process.env.WHATSAPP_VERIFY_TOKEN && !!process.env.WHATSAPP_APP_SECRET,
  };

  const [{ data: config, error: eConfig }, { data: envios, error: eEnvios }, { data: respostas, error: eRespostas }] = await Promise.all([
    supabase.from("lembretes_config").select("modo, numero_teste").eq("id", 1).maybeSingle(),
    // "*" em vez das colunas uma a uma: `resposta` só existe depois do SQL
    // de 2026-12-03, e pedir uma coluna que não existe derrubaria o painel.
    supabase.from("lembretes_enviados").select("*").order("criado_em", { ascending: false }).limit(30),
    supabase
      .from("whatsapp_respostas")
      // "*": `assunto` só existe depois do SQL de 2026-12-03.
      .select("*, profiles(nome)")
      .order("recebida_em", { ascending: false })
      .limit(50)
      .overrideTypes<RespostaComAluno[], { merge: false }>(),
  ]);
  // Tabelas ainda não criadas: a tela mostra o aviso em vez de derrubar a
  // página inteira (mesma lição do crash de comprovante_url no Dashboard).
  if (eConfig || eEnvios || eRespostas) return { ...base, instalado: false, modo: "desligado", numeroTeste: "", ultimosEnvios: [], respostas: [] };

  return {
    ...base,
    instalado: true,
    modo: config?.modo ?? "desligado",
    numeroTeste: config?.numero_teste ?? "",
    ultimosEnvios: (envios ?? []).map((e) => ({ id: e.id, tipo: e.tipo, data_referencia: e.data_referencia, nome: e.nome, status: e.status, erro: e.erro, resposta: e.resposta ?? null })),
    respostas: (respostas ?? []).map((r) => ({
      id: r.id,
      nome: r.profiles?.nome ?? r.nome_whatsapp,
      telefone: r.telefone,
      telefoneFormatado: formatarTelefoneBR(r.telefone),
      texto: r.texto,
      tipo: r.tipo,
      lida: r.lida,
      pedidoPeca: r.assunto === "encomenda",
      quando: new Date(r.recebida_em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }),
    })),
  };
}

export async function marcarRespostasComoLidas(): Promise<Resultado> {
  const { supabase } = await exigirAdmin();
  const { error } = await supabase.from("whatsapp_respostas").update({ lida: true }).eq("lida", false);
  if (error) return { ok: false, erro: `Não deu pra marcar como lidas: ${error.message}` };
  revalidatePath("/configuracoes");
  revalidatePath("/dashboard");
  return { ok: true };
}

/** Pro aviso no Dashboard. 0 se a tabela ainda não existir. */
export async function contarRespostasNaoLidas(): Promise<number> {
  const supabase = await createClient();
  const { count, error } = await supabase.from("whatsapp_respostas").select("id", { count: "exact", head: true }).eq("lida", false);
  return error ? 0 : (count ?? 0);
}

export async function salvarConfigLembretes(dados: { modo: LembretesModo; numeroTeste: string }): Promise<Resultado> {
  const { supabase, nome } = await exigirAdmin();
  const numero = dados.numeroTeste.trim();
  if (numero && !telefoneParaWhatsApp(numero)) return { ok: false, erro: "Número de teste inválido — use DDD + número, ex: (14) 99999-9999." };
  if (dados.modo === "teste" && !numero) return { ok: false, erro: "Pra usar o modo teste, cadastre antes o número de teste." };

  const { data: antes } = await supabase.from("lembretes_config").select("modo, numero_teste").eq("id", 1).maybeSingle();
  const { error } = await supabase
    .from("lembretes_config")
    .update({ modo: dados.modo, numero_teste: numero || null, atualizado_em: new Date().toISOString() })
    .eq("id", 1);
  if (error) return { ok: false, erro: `Não deu pra salvar: ${error.message}` };
  // Alerta (2026-12-08): ligar os lembretes manda mensagem pra todos os alunos.
  const ROTULO = { desligado: "Desligado", teste: "Teste", ativo: "Ligado" } as const;
  if (antes && (antes.modo !== dados.modo || (antes.numero_teste ?? "") !== numero)) {
    await alertarSeguranca({
      titulo: "Lembretes do WhatsApp alterados",
      quem: nome,
      detalhes: [`Modo: ${ROTULO[antes.modo as LembretesModo] ?? antes.modo} → ${ROTULO[dados.modo]}`, `Número de teste: ${antes.numero_teste ?? "-"} → ${numero || "-"}`],
    });
  }
  revalidatePath("/configuracoes");
  return { ok: true };
}

export async function previaLembretes(dataISO: string): Promise<Resultado<{ lembretes: LembretePlanejado[] }>> {
  await exigirAdmin();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dataISO)) return { ok: false, erro: "Data inválida." };
  return { ok: true, lembretes: await planejarLembretes(dataISO) };
}

/** Manda os 2 modelos, com dados de exemplo, só pro número de teste —
 *  confere de uma vez se a conta da Meta, o token e os 2 textos aprovados
 *  estão certos, sem esperar o cron das 8h nem tocar em aluno nenhum. */
export async function enviarTesteAgora(): Promise<Resultado<{ resultados: { tipo: string; ok: boolean; erro?: string }[] }>> {
  const { supabase, nome } = await exigirAdmin();
  const { data: config } = await supabase.from("lembretes_config").select("numero_teste").eq("id", 1).maybeSingle();
  const destino = telefoneParaWhatsApp(config?.numero_teste);
  if (!destino) return { ok: false, erro: "Salve um número de teste primeiro." };

  const quem = primeiroNome(nome);
  const [aula, oficina] = await Promise.all([
    enviarModeloWhatsApp(destino, "aula", [quem, "terça", "18:30 às 20:30"]),
    enviarModeloWhatsApp(destino, "oficina", [quem, "Kit Café da Manhã", "16:00"]),
  ]);
  return {
    ok: true,
    resultados: [
      { tipo: "Aula", ok: aula.ok, erro: aula.ok ? undefined : aula.erro },
      { tipo: "Oficina", ok: oficina.ok, erro: oficina.ok ? undefined : oficina.erro },
    ],
  };
}

export interface AvisoNaoVem {
  id: string;
  nome: string;
  /** Turma ou oficina. */
  onde: string;
  dataReferencia: string;
}

/** Quem tocou "Não vou" no lembrete, de hoje em diante (2026-12-03, pedido
 *  do Diego: "consigo ver a lista depois de quem não vem"). Lista vazia se
 *  o SQL da coluna `resposta` ainda não rodou. */
export async function getQuemNaoVem(): Promise<AvisoNaoVem[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("lembretes_enviados").select("*").gte("data_referencia", hojeNoAtelie()).order("data_referencia");
  if (error) return [];
  const naoVem = (data ?? []).filter((l) => l.resposta === "nao_vou");
  if (naoVem.length === 0) return [];

  const turmaIds = [...new Set(naoVem.filter((l) => l.tipo === "aula").map((l) => l.referencia_id))];
  const oficinaIds = [...new Set(naoVem.filter((l) => l.tipo === "oficina").map((l) => l.referencia_id))];
  const [{ data: turmas }, { data: oficinas }] = await Promise.all([
    turmaIds.length ? supabase.from("turmas").select("id, nome").in("id", turmaIds) : Promise.resolve({ data: [] as { id: string; nome: string }[] }),
    oficinaIds.length ? supabase.from("oficinas").select("id, nome").in("id", oficinaIds) : Promise.resolve({ data: [] as { id: string; nome: string }[] }),
  ]);
  const nomes = new Map([...(turmas ?? []), ...(oficinas ?? [])].map((x) => [x.id, x.nome]));
  return naoVem.map((l) => ({ id: l.id, nome: l.nome, onde: nomes.get(l.referencia_id) ?? (l.tipo === "aula" ? "Aula" : "Oficina"), dataReferencia: l.data_referencia }));
}

/** Ativa (registra) o número do WhatsApp depois do SMS — botão em
 *  Configurações, pra não depender de ninguém rodar isso no computador. */
export async function ativarNumeroWhatsApp(pin: string): Promise<Resultado> {
  await exigirAdmin();
  if (!/^\d{6}$/.test(pin)) return { ok: false, erro: "O PIN precisa ter exatamente 6 números." };
  const status = await statusNumeroWhatsApp();
  if (status && !status.verificado) return { ok: false, erro: "O número ainda não foi verificado. Confirme primeiro o código do SMS no Gerenciador do WhatsApp." };
  const r = await registrarNumeroWhatsApp(pin);
  if (!r.ok) return { ok: false, erro: `A Meta não aceitou: ${r.erro}` };
  revalidatePath("/configuracoes");
  return { ok: true };
}
