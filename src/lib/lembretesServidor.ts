import { createAdminClient } from "@/lib/supabase/admin";
import {
  MODELOS, PAYLOAD_BOTAO, DIA_NOME, quantidadeParametros, horaEnvioAula, HORA_LEMBRETE_OFICINA, renderizarModelo, limparParametro, primeiroNome, diaDaSemana, somarDias, telefoneParaWhatsApp, type TipoLembrete,
} from "@/lib/lembretes";
import type { LembretesModo } from "@/types/database";
import { textoDaMensagem } from "@/lib/temasWhatsapp";

// Só pode ser importado por código de servidor (Route Handler e Server
// Actions) — usa service_role. Sem "use server" de propósito: com ele,
// executarLembretesDoDia viraria uma Server Action que qualquer navegador
// conseguiria chamar e disparar mensagens pros alunos.

const VERSAO_API_META = "v23.0";
const LIMITE_MODO_TESTE = 3;

export interface LembretePlanejado {
  tipo: TipoLembrete;
  referenciaId: string;
  dataReferencia: string;
  alunoId: string | null;
  nome: string;
  /** Já no formato da API (só dígitos, com 55); null = não dá pra enviar. */
  telefone: string | null;
  titulo: string;
  parametros: string[];
  texto: string;
  /** null = vai receber. */
  motivoSemEnvio: string | null;
  /** "HH:MM" a partir de quando sai, no dia do envio. */
  enviarAs: string;
  /** "HH:MM" depois do qual não adianta mais mandar (início da aula); null = sem limite no dia. */
  prazo: string | null;
}

interface MatriculaDoDia {
  turma_id: string;
  aluno_id: string;
  provisorio: boolean;
  profiles: { nome: string; telefone: string | null } | null;
}

interface OficinaDeAmanha {
  id: string;
  nome: string;
  hora_inicio: string;
  observacoes: string | null;
  oficina_participantes: {
    aluno_id: string | null;
    nome: string;
    telefone: string | null;
    confirmado: boolean;
    profiles: { telefone: string | null } | null;
  }[];
}

/** Quem recebe lembrete quando o cron rodar em `dataISO`: aulas DESSE
 *  dia e oficinas do dia SEGUINTE. Devolve também quem NÃO vai receber,
 *  com o motivo — a prévia da tela mostra os dois, pra ninguém ficar sem
 *  lembrete sem o admin saber por quê. */
export async function planejarLembretes(dataISO: string): Promise<LembretePlanejado[]> {
  const admin = createAdminClient();
  const dia = diaDaSemana(dataISO);
  const amanha = somarDias(dataISO, 1);

  const [{ data: turmas, error: eTurmas }, { data: oficinas, error: eOficinas }] = await Promise.all([
    admin.from("turmas").select("id, nome, hora_inicio, hora_fim").eq("dia", dia).eq("ativo", true).order("hora_inicio"),
    admin
      .from("oficinas")
      .select("id, nome, hora_inicio, observacoes, oficina_participantes(aluno_id, nome, telefone, confirmado, profiles(telefone))")
      .eq("data", amanha)
      .order("hora_inicio")
      .overrideTypes<OficinaDeAmanha[], { merge: false }>(),
  ]);
  if (eTurmas) throw new Error(`Falha ao buscar turmas: ${eTurmas.message}`);
  if (eOficinas) throw new Error(`Falha ao buscar oficinas: ${eOficinas.message}`);

  const lembretes: LembretePlanejado[] = [];
  const turmaIds = (turmas ?? []).map((t) => t.id);

  if (turmaIds.length > 0) {
    const [{ data: matriculas, error: eMatriculas }, { data: aulas }] = await Promise.all([
      admin
        .from("matriculas")
        .select("turma_id, aluno_id, provisorio, profiles(nome, telefone)")
        .in("turma_id", turmaIds)
        .eq("status", "confirmado")
        .order("solicitado_em")
        .overrideTypes<MatriculaDoDia[], { merge: false }>(),
      admin.from("aulas").select("id, turma_id").in("turma_id", turmaIds).eq("data", dataISO),
    ]);
    if (eMatriculas) throw new Error(`Falha ao buscar matrículas: ${eMatriculas.message}`);

    // "Ausente" na tela de Turmas = presença com status falta na aula do dia.
    const turmaDaAula = new Map((aulas ?? []).map((a) => [a.id, a.turma_id]));
    const ausentes = new Set<string>();
    if (turmaDaAula.size > 0) {
      const { data: faltas } = await admin.from("presencas").select("aula_id, aluno_id").in("aula_id", [...turmaDaAula.keys()]).eq("status", "falta");
      for (const f of faltas ?? []) ausentes.add(`${turmaDaAula.get(f.aula_id)}:${f.aluno_id}`);
    }

    for (const t of turmas ?? []) {
      const horario = `${t.hora_inicio.slice(0, 5)} às ${t.hora_fim.slice(0, 5)}`;
      for (const m of (matriculas ?? []).filter((m) => m.turma_id === t.id)) {
        const nome = m.profiles?.nome ?? "Aluno";
        const telefone = telefoneParaWhatsApp(m.profiles?.telefone);
        const parametros = [limparParametro(primeiroNome(nome), "aluno(a)"), DIA_NOME[dia], horario];
        // Visita provisória não tem data — mandar toda semana pra quem só
        // veio experimentar uma vez seria pior do que não lembrar.
        const motivoSemEnvio = m.provisorio
          ? "visita provisória (sem data definida)"
          : ausentes.has(`${t.id}:${m.aluno_id}`)
            ? "marcado como ausente nesse dia"
            : !telefone
              ? m.profiles?.telefone ? "telefone inválido" : "sem telefone cadastrado"
              : null;
        lembretes.push({
          tipo: "aula", referenciaId: t.id, dataReferencia: dataISO, alunoId: m.aluno_id, nome, telefone, titulo: t.nome,
          parametros, texto: renderizarModelo("aula", parametros), motivoSemEnvio,
          enviarAs: horaEnvioAula(t.hora_inicio), prazo: t.hora_inicio.slice(0, 5),
        });
      }
    }
  }

  for (const o of oficinas ?? []) {
    const hora = o.hora_inicio.slice(0, 5);
    for (const p of o.oficina_participantes) {
      const telefoneBruto = p.telefone ?? p.profiles?.telefone ?? null;
      const telefone = telefoneParaWhatsApp(telefoneBruto);
      const parametros = [limparParametro(primeiroNome(p.nome), "aluno(a)"), limparParametro(o.nome, "do atelier"), hora];
      const motivoSemEnvio = !p.confirmado
        ? "inscrição ainda não confirmada"
        : !telefone
          ? telefoneBruto ? "telefone inválido" : "sem telefone cadastrado"
          : null;
      lembretes.push({
        tipo: "oficina", referenciaId: o.id, dataReferencia: amanha, alunoId: p.aluno_id, nome: p.nome, telefone, titulo: o.nome,
        parametros, texto: renderizarModelo("oficina", parametros), motivoSemEnvio,
        enviarAs: HORA_LEMBRETE_OFICINA, prazo: null,
      });
    }
  }

  return lembretes;
}

export function whatsappConfigurado(): boolean {
  return !!process.env.WHATSAPP_TOKEN && !!process.env.WHATSAPP_PHONE_NUMBER_ID;
}

type ResultadoEnvio = { ok: true; id: string } | { ok: false; erro: string };

/** O que vai pro histórico de conversas (`whatsapp_enviadas`). Sem
 *  `texto`, sai do próprio corpo da mensagem (textoDaMensagem). */
type Registro = { assunto?: string | null; texto?: string; tipo?: string };

/** Guarda o que foi enviado. Nunca atrapalha o envio: se a tabela ainda
 *  não existir (SQL de 2026-12-08 não rodado), só não registra. */
async function registrarEnviada(mensagem: Record<string, unknown>, id: string, registro?: Registro) {
  try {
    const auto = textoDaMensagem(mensagem);
    await createAdminClient().from("whatsapp_enviadas").insert({
      telefone: String(mensagem.to ?? ""),
      texto: registro?.texto ?? auto.texto,
      tipo: registro?.tipo ?? auto.tipo,
      assunto: registro?.assunto ?? null,
      whatsapp_message_id: id,
    });
  } catch {
    // sem registro, mas a mensagem já foi
  }
}

async function postarMensagemWhatsApp(mensagem: Record<string, unknown>, registro?: Registro): Promise<ResultadoEnvio> {
  const token = process.env.WHATSAPP_TOKEN;
  const numeroId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!token || !numeroId) return { ok: false, erro: "A conta do WhatsApp (Meta) ainda não foi configurada." };

  try {
    // WHATSAPP_API_BASE só existe pra teste local (um servidor falso que
    // mostra o que seria enviado); em produção é sempre a Meta.
    const base = process.env.WHATSAPP_API_BASE ?? "https://graph.facebook.com";
    const resposta = await fetch(`${base}/${VERSAO_API_META}/${numeroId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", ...mensagem }),
      signal: AbortSignal.timeout(15000),
    });
    const corpo = (await resposta.json().catch(() => null)) as { error?: { message?: string }; messages?: { id?: string }[] } | null;
    if (!resposta.ok) return { ok: false, erro: corpo?.error?.message ?? `A Meta respondeu com erro ${resposta.status}.` };
    const id = corpo?.messages?.[0]?.id;
    if (!id) return { ok: false, erro: "A Meta não devolveu o id da mensagem." };
    await registrarEnviada(mensagem, id, registro);
    return { ok: true, id };
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : "Falha de rede ao falar com a Meta." };
  }
}

export function enviarModeloWhatsApp(para: string, tipo: TipoLembrete, parametros: string[]): Promise<ResultadoEnvio> {
  const botoes = MODELOS[tipo].botoes;
  const texto = renderizarModelo(tipo, parametros) + (botoes ? `\n\n[Botões: ${botoes.sim} · ${botoes.nao}]` : "");
  return postarMensagemWhatsApp({
    to: para,
    type: "template",
    template: {
      name: MODELOS[tipo].nome,
      language: { code: "pt_BR" },
      components: [
        // A Meta recusa o envio se a quantidade não bater com a do modelo
        // aprovado — corta o que sobrar (o modelo da oficina já teve 4).
        { type: "body", parameters: parametros.slice(0, quantidadeParametros(tipo)).map((text) => ({ type: "text", text })) },
        // Payload fixo em cada botão: o webhook reconhece a resposta sem
        // depender do texto do botão. Modelo sem botões (oficina) não
        // pode receber esses componentes, senão a Meta recusa o envio.
        ...(MODELOS[tipo].botoes
          ? [
              { type: "button", sub_type: "quick_reply", index: "0", parameters: [{ type: "payload", payload: PAYLOAD_BOTAO.sim }] },
              { type: "button", sub_type: "quick_reply", index: "1", parameters: [{ type: "payload", payload: PAYLOAD_BOTAO.nao }] },
            ]
          : []),
      ],
    },
  }, { texto, tipo: "lembrete", assunto: "lembrete" });
}

/** Texto livre — a Meta só aceita isso em até 24h depois da última
 *  mensagem que a pessoa mandou (fora disso, só modelo aprovado). */
export function enviarTextoWhatsApp(para: string, texto: string, assunto?: string | null): Promise<ResultadoEnvio> {
  return postarMensagemWhatsApp({ to: para, type: "text", text: { body: texto } }, { assunto });
}

export interface StatusNumero {
  verificado: boolean;
  conectado: boolean;
  numero: string | null;
}

/** Situação do número na Meta, pra tela de Configurações. null = sem conta configurada ou falha. */
export async function statusNumeroWhatsApp(): Promise<StatusNumero | null> {
  const token = process.env.WHATSAPP_TOKEN;
  const numeroId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!token || !numeroId) return null;
  const base = process.env.WHATSAPP_API_BASE ?? "https://graph.facebook.com";
  try {
    const r = await fetch(`${base}/${VERSAO_API_META}/${numeroId}?fields=display_phone_number,code_verification_status,status`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10000),
      cache: "no-store",
    });
    const d = (await r.json().catch(() => null)) as { display_phone_number?: string; code_verification_status?: string; status?: string } | null;
    if (!r.ok || !d) return null;
    return { verificado: d.code_verification_status === "VERIFIED", conectado: d.status === "CONNECTED", numero: d.display_phone_number ?? null };
  } catch {
    return null;
  }
}

/** Registra o número na API (último passo depois do SMS): é o que o faz
 *  passar a existir no WhatsApp. O PIN vira a verificação em duas etapas
 *  do número — a Meta pede o mesmo PIN se precisar registrar de novo. */
export async function registrarNumeroWhatsApp(pin: string): Promise<{ ok: true } | { ok: false; erro: string }> {
  const token = process.env.WHATSAPP_TOKEN;
  const numeroId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!token || !numeroId) return { ok: false, erro: "A conta do WhatsApp (Meta) ainda não foi configurada." };
  const base = process.env.WHATSAPP_API_BASE ?? "https://graph.facebook.com";
  try {
    const r = await fetch(`${base}/${VERSAO_API_META}/${numeroId}/register`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", pin }),
      signal: AbortSignal.timeout(20000),
    });
    const d = (await r.json().catch(() => null)) as { success?: boolean; error?: { message?: string; error_user_msg?: string } } | null;
    if (r.ok && d?.success) return { ok: true };
    return { ok: false, erro: d?.error?.error_user_msg ?? d?.error?.message ?? `A Meta respondeu com erro ${r.status}.` };
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : "Falha de rede ao falar com a Meta." };
  }
}

/** Baixa uma foto/arquivo que a pessoa mandou (comprovante). A Meta dá
 *  primeiro a URL temporária pelo id da mídia, e a URL também exige o token. */
export async function baixarMidiaWhatsApp(mediaId: string): Promise<{ ok: true; bytes: ArrayBuffer; mime: string } | { ok: false; erro: string }> {
  const token = process.env.WHATSAPP_TOKEN;
  if (!token) return { ok: false, erro: "A conta do WhatsApp (Meta) ainda não foi configurada." };
  const base = process.env.WHATSAPP_API_BASE ?? "https://graph.facebook.com";
  try {
    const info = await fetch(`${base}/${VERSAO_API_META}/${mediaId}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) });
    const dados = (await info.json().catch(() => null)) as { url?: string; mime_type?: string } | null;
    if (!info.ok || !dados?.url) return { ok: false, erro: "A Meta não devolveu o arquivo." };
    const arquivo = await fetch(dados.url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20000) });
    if (!arquivo.ok) return { ok: false, erro: `Falha ao baixar o arquivo (${arquivo.status}).` };
    return { ok: true, bytes: await arquivo.arrayBuffer(), mime: dados.mime_type ?? arquivo.headers.get("content-type") ?? "application/octet-stream" };
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : "Falha de rede ao baixar o arquivo." };
  }
}

/** Mensagem interativa (menu de lista) — mesma regra das 24h do texto livre. */
export function enviarInterativoWhatsApp(para: string, mensagem: Record<string, unknown>, assunto?: string | null): Promise<ResultadoEnvio> {
  return postarMensagemWhatsApp({ to: para, ...mensagem }, { assunto });
}

export interface ResumoExecucao {
  dataISO: string;
  modo: LembretesModo;
  planejados: number;
  enviados: number;
  jaEnviados: number;
  erros: { nome: string; erro: string }[];
}

/** Roda de hora em hora (2026-12-03 — antes era 1x às 8h). Manda só o que
 *  já chegou na hora (`enviarAs`) e ainda não passou do prazo (aula já
 *  começou = tarde demais); a reserva em `lembretes_enviados` garante que
 *  cada pessoa recebe uma vez só, por mais que rode. `agora` = "HH:MM" no
 *  fuso do ateliê. */
export async function executarLembretesDoDia(dataISO: string, agora: string): Promise<ResumoExecucao> {
  const admin = createAdminClient();
  const { data: config, error } = await admin.from("lembretes_config").select("modo, numero_teste").eq("id", 1).maybeSingle();
  if (error) throw new Error(`Falha ao ler a configuração dos lembretes: ${error.message}`);

  const modo = config?.modo ?? "desligado";
  const resumo: ResumoExecucao = { dataISO, modo, planejados: 0, enviados: 0, jaEnviados: 0, erros: [] };
  if (modo === "desligado") return resumo;
  // Sem isso, no modo ativo cada lembrete seria reservado e marcado como
  // erro — e não seria mais tentado nesse dia.
  if (!whatsappConfigurado()) throw new Error("A conta do WhatsApp (Meta) ainda não foi configurada.");

  const enviaveis = (await planejarLembretes(dataISO)).filter(
    (l): l is LembretePlanejado & { telefone: string } => !!l.telefone && !l.motivoSemEnvio && l.enviarAs <= agora && (!l.prazo || agora < l.prazo)
  );
  resumo.planejados = enviaveis.length;

  if (modo === "teste") {
    // Teste não fica registrado (não tem como impedir repetição), então só
    // manda na rodada das 8h00 (o agendador roda a cada 10 min desde
    // 2026-12-08) — senão o número de teste receberia várias vezes por dia.
    if (agora < "08:00" || agora >= "08:10") return resumo;
    const destino = telefoneParaWhatsApp(config?.numero_teste);
    if (!destino) throw new Error("Modo teste ligado sem um número de teste válido.");
    for (const l of enviaveis.slice(0, LIMITE_MODO_TESTE)) {
      const r = await enviarModeloWhatsApp(destino, l.tipo, l.parametros);
      if (r.ok) resumo.enviados++;
      else resumo.erros.push({ nome: l.nome, erro: r.erro });
    }
    return resumo;
  }

  for (const l of enviaveis) {
    // Reserva a linha ANTES de enviar: se a Vercel disparar o cron 2x, a
    // segunda reserva bate na unique e volta vazia — ninguém recebe o
    // mesmo lembrete duas vezes.
    const { data: reserva, error: eReserva } = await admin
      .from("lembretes_enviados")
      .upsert(
        { tipo: l.tipo, referencia_id: l.referenciaId, data_referencia: l.dataReferencia, aluno_id: l.alunoId, nome: l.nome, telefone: l.telefone, status: "enviando" },
        { onConflict: "tipo,referencia_id,data_referencia,telefone", ignoreDuplicates: true }
      )
      .select("id");
    if (eReserva) {
      resumo.erros.push({ nome: l.nome, erro: eReserva.message });
      continue;
    }
    if (!reserva || reserva.length === 0) {
      resumo.jaEnviados++;
      continue;
    }

    const r = await enviarModeloWhatsApp(l.telefone, l.tipo, l.parametros);
    await admin
      .from("lembretes_enviados")
      .update(r.ok ? { status: "enviado", whatsapp_message_id: r.id } : { status: "erro", erro: r.erro })
      .eq("id", reserva[0].id);
    if (r.ok) resumo.enviados++;
    else resumo.erros.push({ nome: l.nome, erro: r.erro });
  }

  return resumo;
}
