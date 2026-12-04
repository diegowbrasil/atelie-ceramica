import { createAdminClient } from "@/lib/supabase/admin";
import { enviarTextoWhatsApp, enviarInterativoWhatsApp, baixarMidiaWhatsApp } from "@/lib/lembretesServidor";
import { mensagemMenu, respostaMenu, ehIdMenu } from "@/lib/whatsappMenu";
import { telefoneParaWhatsApp, primeiroNome, PAYLOAD_BOTAO, MODELOS } from "@/lib/lembretes";

// Só pra código de servidor (usa service_role). Processa o que a Meta
// manda pro webhook: respostas dos alunos (guarda + responde
// automaticamente) e avisos de lembrete NÃO entregue.

// Quem escreve recebe o menu (whatsappMenu.ts) no máximo uma vez a cada
// 30 min — senão cada mensagem de uma conversa ganharia um menu novo. Dá
// pra pedir de novo a qualquer hora escrevendo "menu" ou "oi".
const INTERVALO_MENU_MS = 30 * 60 * 1000;
const PEDE_MENU = /^\s*(menu|oi+|ol[aá]|op[cç][oõ]es|bom dia|boa tarde|boa noite)(\s|[!?.,]|$)/i;

interface MensagemRecebida {
  from: string;
  id: string;
  timestamp?: string;
  type: string;
  text?: { body?: string };
  button?: { text?: string; payload?: string };
  interactive?: { type?: string; list_reply?: { id?: string; title?: string }; button_reply?: { id?: string; title?: string } };
  image?: { id?: string; mime_type?: string };
  document?: { id?: string; mime_type?: string; filename?: string };
  /** Em resposta a uma mensagem nossa: id dela (o lembrete). */
  context?: { id?: string };
  reaction?: { emoji?: string };
}

interface StatusEnvio {
  id: string;
  status: string;
  errors?: { code?: number; title?: string }[];
}

export interface EventoWebhookWhatsApp {
  entry?: {
    changes?: {
      field?: string;
      value?: {
        metadata?: { phone_number_id?: string };
        contacts?: { wa_id?: string; profile?: { name?: string } }[];
        messages?: MensagemRecebida[];
        statuses?: StatusEnvio[];
      };
    }[];
  }[];
}

const TEXTOS_NAO = new Set<string>([MODELOS.aula.botoes?.nao, MODELOS.oficina.botoes?.nao].filter((t): t is string => !!t));

const CONFIRMACAO_PEDIDO =
  "Anotado! ✍️ A Hanna vai ver seu pedido e te responde pelo WhatsApp dela, (14) 99725-7052. Se quiser mandar mais detalhes, é só continuar escrevendo aqui.";
const JANELA_PEDIDO_MS = 3 * 3600 * 1000;

const EXTENSAO: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };

/** Liga a foto ao pedido de pagamento aberto dessa pessoa (últimos 3 dias).
 *  Devolve false se não tem pedido aberto — aí segue como mensagem comum. */
async function receberComprovante(admin: ReturnType<typeof createAdminClient>, m: MensagemRecebida): Promise<boolean> {
  const midia = m.image ?? m.document;
  if (!midia?.id) return false;
  const { data: pedidos, error } = await admin
    .from("renovacoes_whatsapp")
    .select("id, aluno_id")
    .eq("telefone", m.from)
    .eq("status", "aguardando_comprovante")
    .gte("criado_em", new Date(Date.now() - 3 * 24 * 3600 * 1000).toISOString())
    .order("criado_em", { ascending: false })
    .limit(1);
  if (error || !pedidos?.length) return false;
  const pedido = pedidos[0];

  const arquivo = await baixarMidiaWhatsApp(midia.id);
  if (!arquivo.ok) {
    await enviarTextoWhatsApp(m.from, "Não consegui abrir o comprovante. Pode mandar de novo, de preferência como foto?");
    return true;
  }
  // Mesma pasta por aluno das policies do bucket `comprovantes`.
  const caminho = `${pedido.aluno_id}/whatsapp-${Date.now()}.${EXTENSAO[arquivo.mime] ?? "bin"}`;
  const { error: eUpload } = await admin.storage.from("comprovantes").upload(caminho, arquivo.bytes, { contentType: arquivo.mime });
  if (eUpload) {
    await enviarTextoWhatsApp(m.from, "Não consegui guardar o comprovante. Pode mandar de novo daqui a pouco?");
    return true;
  }
  await admin.from("renovacoes_whatsapp").update({ status: "aguardando_conferencia", comprovante_path: caminho }).eq("id", pedido.id);
  await enviarTextoWhatsApp(m.from, "Recebi o comprovante! 🙌 A Hanna vai conferir e eu te aviso aqui assim que ela confirmar.");
  return true;
}

/** Quando a pessoa escolheu "Fazer um pedido" nas últimas 3h (ISO), ou null. */
async function inicioDoPedido(admin: ReturnType<typeof createAdminClient>, telefone: string): Promise<string | null> {
  const { data, error } = await admin
    .from("whatsapp_respostas")
    .select("recebida_em")
    .eq("telefone", telefone)
    .eq("assunto", "encomenda_inicio")
    .gte("recebida_em", new Date(Date.now() - JANELA_PEDIDO_MS).toISOString())
    .order("recebida_em", { ascending: false })
    .limit(1);
  if (error || !data?.length) return null;
  return data[0].recebida_em;
}

/** Toque num botão do lembrete (2026-12-03): guarda a resposta no
 *  lembrete enviado e, se for "não vou" numa aula, marca a pessoa como
 *  ausente na turma daquele dia — o mesmo "Ausente" que a Hanna marcaria
 *  à mão, sem mexer no pacote. Devolve o texto de agradecimento, ou null
 *  se não deu pra ligar a resposta a um lembrete. */
async function registrarRespostaBotao(admin: ReturnType<typeof createAdminClient>, m: MensagemRecebida): Promise<string | null> {
  if (m.type !== "button" || !m.context?.id) return null;
  const { data: lembrete } = await admin
    .from("lembretes_enviados")
    .select("id, tipo, referencia_id, data_referencia, aluno_id, nome")
    .eq("whatsapp_message_id", m.context.id)
    .maybeSingle();
  if (!lembrete) return null;

  const naoVou = m.button?.payload === PAYLOAD_BOTAO.nao || TEXTOS_NAO.has(m.button?.text ?? "");
  // Se a coluna ainda não existir (SQL não rodado), segue sem guardar.
  await admin.from("lembretes_enviados").update({ resposta: naoVou ? "nao_vou" : "vou", respondido_em: new Date().toISOString() }).eq("id", lembrete.id);

  if (lembrete.tipo === "aula" && lembrete.aluno_id) {
    const { data: aula } = await admin
      .from("aulas")
      .upsert({ turma_id: lembrete.referencia_id, data: lembrete.data_referencia }, { onConflict: "turma_id,data" })
      .select("id")
      .single();
    if (aula) {
      const { data: atual } = await admin.from("presencas").select("status").eq("aula_id", aula.id).eq("aluno_id", lembrete.aluno_id).maybeSingle();
      // Nunca desfaz uma presença já marcada pela Hanna.
      if (atual?.status !== "presente") {
        const novo = naoVou ? "falta" : atual?.status === "falta" ? "pendente" : null;
        if (novo) await admin.from("presencas").upsert({ aula_id: aula.id, aluno_id: lembrete.aluno_id, status: novo }, { onConflict: "aula_id,aluno_id" });
      }
    }
  }

  const nome = primeiroNome(lembrete.nome);
  return naoVou ? `Tudo bem, ${nome}! Já avisei a Hanna que você não vem. 💛` : `Oba, ${nome}! Te esperamos. 🏺`;
}

/** O WhatsApp às vezes identifica celular brasileiro antigo SEM o nono
 *  dígito (55 14 9xxxx-xxxx chega como 55 14 xxxx-xxxx) — compara sempre
 *  na forma sem ele. */
function chaveTelefone(digitos: string): string {
  return digitos.length === 13 && digitos[4] === "9" ? digitos.slice(0, 4) + digitos.slice(5) : digitos;
}

function motivoNaoEntregue(erro: { code?: number; title?: string } | undefined): string {
  if (erro?.code === 131026) return "Não entregue: o número não tem WhatsApp ou não pode receber mensagens.";
  return `Não entregue${erro?.title ? `: ${erro.title}` : ""}${erro?.code ? ` (erro ${erro.code})` : ""}.`;
}

export async function processarEventoWhatsApp(evento: EventoWebhookWhatsApp): Promise<void> {
  const admin = createAdminClient();
  const meuNumeroId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const valores = (evento.entry ?? [])
    .flatMap((e) => e.changes ?? [])
    .filter((c) => c.field === "messages" && c.value)
    .map((c) => c.value!)
    .filter((v) => !meuNumeroId || !v.metadata?.phone_number_id || v.metadata.phone_number_id === meuNumeroId);

  let alunoPorTelefone: Map<string, string> | null = null;

  for (const v of valores) {
    for (const s of v.statuses ?? []) {
      if (s.status !== "failed") continue;
      await admin.from("lembretes_enviados").update({ status: "erro", erro: motivoNaoEntregue(s.errors?.[0]) }).eq("whatsapp_message_id", s.id);
    }

    for (const m of v.messages ?? []) {
      if (!alunoPorTelefone) {
        const { data: perfis } = await admin.from("profiles").select("id, telefone").not("telefone", "is", null);
        alunoPorTelefone = new Map();
        for (const p of perfis ?? []) {
          const tel = telefoneParaWhatsApp(p.telefone);
          if (tel) alunoPorTelefone.set(chaveTelefone(tel), p.id);
        }
      }

      const { data: inserida, error } = await admin
        .from("whatsapp_respostas")
        .upsert(
          {
            whatsapp_message_id: m.id,
            telefone: m.from,
            nome_whatsapp: v.contacts?.find((c) => c.wa_id === m.from)?.profile?.name ?? null,
            aluno_id: alunoPorTelefone.get(chaveTelefone(m.from)) ?? null,
            texto: m.text?.body ?? m.button?.text ?? m.interactive?.list_reply?.title ?? m.interactive?.button_reply?.title ?? m.reaction?.emoji ?? null,
            tipo: m.type,
            recebida_em: m.timestamp ? new Date(Number(m.timestamp) * 1000).toISOString() : new Date().toISOString(),
          },
          { onConflict: "whatsapp_message_id", ignoreDuplicates: true }
        )
        .select("id");
      // Lança pra rota devolver erro — aí a Meta tenta entregar de novo
      // mais tarde, em vez de a resposta se perder.
      if (error) throw new Error(`Falha ao guardar resposta: ${error.message}`);
      if (!inserida || inserida.length === 0) continue; // evento repetido

      // Botão do lembrete: responde agradecendo (texto livre vale, a
      // pessoa acabou de escrever) e já conta como lida — não é dúvida
      // pra Hanna responder.
      const agradecimento = await registrarRespostaBotao(admin, m);
      if (agradecimento) {
        await enviarTextoWhatsApp(m.from, agradecimento);
        await admin.from("whatsapp_respostas").update({ lida: true, resposta_automatica_enviada: true }).eq("id", inserida[0].id);
        continue;
      }

      const alunoId = alunoPorTelefone.get(chaveTelefone(m.from)) ?? null;

      // Escolheu uma opção do menu: responde com a informação e conta como
      // lida (não é pergunta pra Hanna responder).
      const opcao = m.interactive?.list_reply?.id ?? m.interactive?.button_reply?.id;
      if (m.type === "interactive" && ehIdMenu(opcao)) {
        const r = await respostaMenu(opcao, alunoId, m.from);
        if (r.tipo === "lista") await enviarInterativoWhatsApp(m.from, r.mensagem);
        else await enviarTextoWhatsApp(m.from, r.texto);
        await admin.from("whatsapp_respostas").update({ lida: true, resposta_automatica_enviada: true }).eq("id", inserida[0].id);
        // Separado: `assunto` só existe depois do SQL de 2026-12-03.
        if (r.tipo === "texto" && r.assunto) await admin.from("whatsapp_respostas").update({ assunto: r.assunto }).eq("id", inserida[0].id);
        continue;
      }

      // Foto/PDF de comprovante de quem pediu pra pagar/renovar pelo menu:
      // guarda no bucket e deixa pra Hanna conferir. Nada muda em pacote ou
      // cobrança até ela confirmar no app.
      if ((m.type === "image" || m.type === "document") && (await receberComprovante(admin, m))) {
        await admin.from("whatsapp_respostas").update({ lida: true, resposta_automatica_enviada: true }).eq("id", inserida[0].id);
        continue;
      }

      // Escolheu "Fazer um pedido" há pouco: o que escrever agora é a
      // descrição da peça. Fica não lida, marcada como pedido, sem menu no
      // meio; uma confirmação só por pedido.
      const pedidoDesde = await inicioDoPedido(admin, m.from);
      if (pedidoDesde && !PEDE_MENU.test(m.text?.body ?? "")) {
        await admin.from("whatsapp_respostas").update({ assunto: "encomenda" }).eq("id", inserida[0].id);
        const { count: jaConfirmou } = await admin
          .from("whatsapp_respostas")
          .select("id", { count: "exact", head: true })
          .eq("telefone", m.from)
          .eq("assunto", "encomenda")
          .eq("resposta_automatica_enviada", true)
          .gte("recebida_em", pedidoDesde);
        if ((jaConfirmou ?? 0) === 0) {
          const envio = await enviarTextoWhatsApp(m.from, CONFIRMACAO_PEDIDO);
          if (envio.ok) await admin.from("whatsapp_respostas").update({ resposta_automatica_enviada: true }).eq("id", inserida[0].id);
        }
        continue;
      }

      // Qualquer outra mensagem: manda o menu, salvo se já mandou há pouco.
      // A mensagem continua como não lida — pode ser uma dúvida de verdade,
      // e a Hanna vê em Configurações.
      const desde = new Date(Date.now() - INTERVALO_MENU_MS).toISOString();
      const { count } = await admin
        .from("whatsapp_respostas")
        .select("id", { count: "exact", head: true })
        .eq("telefone", m.from)
        .eq("resposta_automatica_enviada", true)
        .gte("recebida_em", desde);
      if ((count ?? 0) > 0 && !PEDE_MENU.test(m.text?.body ?? "")) continue;

      const envio = await enviarInterativoWhatsApp(m.from, mensagemMenu());
      if (envio.ok) await admin.from("whatsapp_respostas").update({ resposta_automatica_enviada: true }).eq("id", inserida[0].id);
    }
  }
}
