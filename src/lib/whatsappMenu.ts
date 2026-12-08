import { createAdminClient } from "@/lib/supabase/admin";
import { getConfigAtelie } from "@/lib/configAtelie";
import { formatarReais, type ConfigAtelie } from "@/lib/pacotes";
import { hojeNoAtelie, horaNoAtelie } from "@/lib/lembretes";
import { formatarData } from "@/lib/formatarData";
import { ATELIE_WHATSAPP } from "@/lib/whatsapp";
import { AVISO_RECEBEDOR_PIX_WHATSAPP } from "@/lib/antiGolpe";

// Menu automático do número de avisos (2026-12-03, pedido do Diego: "igual
// o da Mineração Terra Nova"). É resposta a quem escreveu primeiro, então
// não precisa de modelo aprovado na Meta e é de graça por 24h. As
// respostas saem dos dados reais do app (vagas, oficinas, preços, Pix) e
// dos textos que a Hanna escreve em Configurações ("como funciona", "o que
// levar"). Cada opção já responde com tudo de uma vez, sem segundo menu
// (2026-12-04, Diego: "qro q seja mais direto"). Só servidor.

// Formato do mtcst.com (quadra-número, padrão de Bauru).
export const ENDERECO_ATELIE = "Av. Nossa Senhora de Fátima, 6-30 - Jardim América, Bauru - SP, 17017-337";

/** Página de compra das oficinas no site (datas individual/dupla). */
export const SITE_OFICINAS = "https://www.mtcst.com/giftcard-oficina-tematica";

type Opcao ={ id: string; title: string; description: string };

const MENU_PRINCIPAL: Opcao[] = [
  { id: "menu_turmas", title: "Turmas regulares", description: "Horários, valores, como funciona" },
  { id: "menu_oficinas", title: "Oficinas", description: "Datas, valores, como funciona" },
  { id: "menu_encomendas", title: "Peças personalizadas", description: "Encomende peças sob medida" },
  { id: "menu_renovar", title: "Meu pacote", description: "Suas aulas, pagamento e renovar" },
  { id: "menu_endereco", title: "Onde estamos", description: "Endereço e mapa" },
  { id: "menu_hanna", title: "Falar com a Hanna", description: "Atendimento pessoal" },
];

const IDS = new Set([
  ...MENU_PRINCIPAL.map((o) => o.id),
  "turmas_horarios", "turmas_valores", "turmas_como", "turmas_levar",
  "oficinas_proximas", "oficinas_como", "oficinas_levar",
  "encomendas_pedido", "encomendas_como",
  "renovar_pacote", "renovar_avulsa", "pagar_pendente",
  "duvida_sim", "duvida_nao",
]);

export function ehIdMenu(id: string | undefined): id is string {
  return !!id && IDS.has(id);
}

function lista(texto: string, titulo: string, opcoes: Opcao[], rodape?: string) {
  return {
    type: "interactive",
    interactive: {
      type: "list",
      body: { text: texto },
      ...(rodape ? { footer: { text: rodape } } : {}),
      action: { button: "Ver opções", sections: [{ title: titulo, rows: opcoes }] },
    },
  };
}

/** Menu principal (quem escreve recebe este). */
// Texto escolhido pelo Diego (2026-12-04, opção "2b"): sem "Ateliê" e sem
// nome da pessoa (escreve muita gente que não é aluno); a saudação segue o
// horário de Bauru.
export function mensagemMenu(agora: Date = new Date()) {
  const hora = Number(horaNoAtelie(agora).slice(0, 2));
  const saudacao = hora >= 5 && hora < 12 ? "Bom dia" : hora >= 12 && hora < 18 ? "Boa tarde" : "Boa noite";
  return lista(
    `${saudacao}! Tudo bem? 🏺\n\nPode ficar à vontade pra perguntar sobre as aulas, as oficinas ou encomendar uma peça. Se você já é aluno(a), dá pra ver seu pacote também.\n\nToca em *Ver opções* que eu te mostro tudo.`,
    "Atendimento",
    MENU_PRINCIPAL,
    // Contra golpe (2026-12-08). A Meta aceita até 60 caracteres aqui.
    "🔒 Nunca pedimos senha nem código por mensagem"
  );
}

/** `assunto` marca a mensagem recebida — "encomenda_inicio" faz o webhook
 *  tratar as próximas mensagens dessa pessoa como descrição do pedido. */
export type RespostaMenu = { tipo: "texto"; texto: string; assunto?: string } | { tipo: "lista"; mensagem: Record<string, unknown> };

/** Mensagem com até 3 botões de resposta (título até 20 caracteres). */
function botoes(corpo: string, opcoes: { id: string; title: string }[]): RespostaMenu {
  return {
    tipo: "lista",
    mensagem: { type: "interactive", interactive: { type: "button", body: { text: corpo }, action: { buttons: opcoes.map((o) => ({ type: "reply", reply: o })) } } },
  };
}

const RODAPE = '\n\nPra ver o menu de novo, é só mandar "menu".';
const NOMES_DIA: Record<string, string> = { seg: "Segunda", ter: "Terça", qua: "Quarta", qui: "Quinta", sex: "Sexta", sab: "Sábado", dom: "Domingo" };
const ORDEM_DIA = ["seg", "ter", "qua", "qui", "sex", "sab", "dom"];

function vagas(n: number) {
  return n <= 0 ? "sem vagas no momento" : n === 1 ? "1 vaga" : `${n} vagas`;
}

const texto = (t: string): RespostaMenu => ({ tipo: "texto", texto: limitar(t + RODAPE) });

/** Junta os blocos com linha em branco, pulando os vazios. */
const juntar = (partes: (string | null)[]) => partes.filter(Boolean).join("\n\n");

/** O WhatsApp recusa texto acima de 4096 caracteres (textos de
 *  Configurações podem ser longos). */
const limitar = (t: string) => (t.length > 4000 ? t.slice(0, 3990) + "…" : t);

/** Registra o pedido de pagamento/renovação e passa o Pix. Nada muda em
 *  pacote ou cobrança aqui — só depois da Hanna conferir o comprovante. */
async function iniciarPagamento(
  id: string,
  alunoId: string,
  telefone: string,
  ctx: { pend: { id: string; descricao: string | null; valor: number | null } | null; acabou: boolean; config: ConfigAtelie; pix: string }
): Promise<RespostaMenu> {
  const admin = createAdminClient();
  let pedido: { tipo: "pacote" | "avulsa" | "pendente"; valor: number | null; pagamento_id: string | null; descricao: string };
  if (id === "pagar_pendente") {
    if (!ctx.pend) return texto("✅ Você não tem pagamento pendente no momento.");
    pedido = { tipo: "pendente", valor: ctx.pend.valor, pagamento_id: ctx.pend.id, descricao: ctx.pend.descricao ?? "Pagamento pendente" };
  } else {
    // Mesmas regras da renovação pelo app: só com o pacote acabado e sem
    // cobrança em aberto.
    if (ctx.pend) return texto("Antes de renovar, falta acertar o pagamento pendente. Mande \"menu\" e escolha *Meu pacote* pra pagar.");
    if (!ctx.acabou) return texto("Seu pacote ainda tem aulas. Quando ele acabar, dá pra renovar por aqui.");
    const avulsa = id === "renovar_avulsa";
    pedido = { tipo: avulsa ? "avulsa" : "pacote", valor: avulsa ? ctx.config.precoAvulsa : ctx.config.precoPacote, pagamento_id: null, descricao: avulsa ? "Aula avulsa" : "Pacote 4 aulas" };
  }

  // Um pedido aberto por vez: um novo cancela o anterior que ainda esperava comprovante.
  await admin.from("renovacoes_whatsapp").update({ status: "cancelada" }).eq("aluno_id", alunoId).eq("status", "aguardando_comprovante");
  const { error } = await admin.from("renovacoes_whatsapp").insert({ aluno_id: alunoId, telefone, tipo: pedido.tipo, valor: pedido.valor, pagamento_id: pedido.pagamento_id });
  if (error) return texto(`Pra pagar, fala com a Hanna: https://wa.me/${ATELIE_WHATSAPP}`);

  const valor = pedido.valor != null ? ` (${formatarReais(Number(pedido.valor))})` : "";
  return {
    tipo: "texto",
    texto: `💳 *${pedido.descricao}*${valor}\n\n${ctx.pix}\n\nDepois de pagar, mande aqui a *foto do comprovante*. A Hanna confere e confirma, e só então ${pedido.tipo === "pendente" ? "o pagamento fica em dia" : "seu pacote novo é ativado"}.`,
  };
}

/** Resposta pra opção escolhida. `alunoId` = quem escreveu, se o telefone
 *  bate com um cadastro de aluno. */
export async function respostaMenu(id: string, alunoId: string | null, telefone: string): Promise<RespostaMenu> {
  const admin = createAdminClient();
  const config = await getConfigAtelie();
  const pix = config.pixChave ? `*Pix:* ${config.pixChave}\n${AVISO_RECEBEDOR_PIX_WHATSAPP}` : "Pra pagar, fala com a Hanna que ela te passa o Pix.";
  const valoresAulas = `• Pacote de 4 aulas: ${formatarReais(config.precoPacote)}\n• Aula avulsa: ${formatarReais(config.precoAvulsa)}`;

  // Cada opção do menu principal já manda tudo numa mensagem só (2026-12-04,
  // Diego: "qro q seja mais direto... depois q eu escolher no primeiro menu
  // ja apareça as informações"). Os ids dos submenus antigos continuam
  // respondendo (mensagens velhas no histórico da pessoa ainda têm botão).
  const falarHanna = `https://wa.me/${ATELIE_WHATSAPP}`;

  if (id === "menu_turmas" || id.startsWith("turmas_")) {
    const [{ data: turmas }, { data: matriculas }] = await Promise.all([
      admin.from("turmas").select("id, dia, hora_inicio, hora_fim, capacidade").eq("ativo", true),
      admin.from("matriculas").select("turma_id").eq("status", "confirmado").eq("provisorio", false),
    ]);
    const ocupadas = new Map<string, number>();
    for (const m of matriculas ?? []) ocupadas.set(m.turma_id, (ocupadas.get(m.turma_id) ?? 0) + 1);
    const linhas = (turmas ?? [])
      .sort((a, b) => ORDEM_DIA.indexOf(a.dia) - ORDEM_DIA.indexOf(b.dia) || a.hora_inicio.localeCompare(b.hora_inicio))
      .map((t) => `• *${NOMES_DIA[t.dia] ?? t.dia}*, ${t.hora_inicio.slice(0, 5)} às ${t.hora_fim.slice(0, 5)} — ${vagas(t.capacidade - (ocupadas.get(t.id) ?? 0))}`);
    const partes = [
      "🗓️ *Turmas regulares*\nAulas semanais de cerâmica, em turma fixa.",
      `*Horários e vagas*\n${linhas.join("\n") || "Nenhuma turma cadastrada no momento."}`,
      // Valores só como informação, sem Pix (2026-12-04, pedido do Diego).
      `💳 *Valores*\n${valoresAulas}`,
      config.textos.turmasComoFunciona ? `📖 *Como funciona*\n${config.textos.turmasComoFunciona}` : null,
      config.textos.turmasOQueLevar ? `🎒 *O que levar*\n${config.textos.turmasOQueLevar}` : null,
      `Pra entrar numa turma, fala com a Hanna: ${falarHanna}`,
    ];
    return texto(juntar(partes));
  }

  if (id === "menu_oficinas" || id.startsWith("oficinas_")) {
    const { data: oficinas } = await admin
      .from("oficinas")
      .select("nome, data, hora_inicio, valor, max_participantes, oficina_participantes(id)")
      .gte("data", hojeNoAtelie())
      .order("data")
      .limit(6)
      .overrideTypes<Array<{ nome: string; data: string; hora_inicio: string; valor: number | null; max_participantes: number; oficina_participantes: { id: string }[] }>, { merge: false }>();
    // Compra pelo site, sem Pix aqui; "vagas limitadas" no lugar do número
    // (2026-12-04, pedido do Diego).
    const linhas = (oficinas ?? []).map((o) => {
      const livres = o.max_participantes - o.oficina_participantes.length;
      const valor = o.valor != null ? ` · ${formatarReais(Number(o.valor))}` : "";
      return `• *${o.nome}* — ${formatarData(o.data)}, às ${o.hora_inicio.slice(0, 5)}${valor} · ${livres <= 0 ? "esgotada" : "vagas limitadas"}`;
    });
    const temOficina = linhas.length > 0;
    const partes = [
      "🏺 *Oficinas*\nEncontros avulsos pra fazer uma peça específica, com data marcada.",
      temOficina ? `*Próximas datas*\n${linhas.join("\n")}` : "No momento não tem oficina com data aberta. As próximas saem em breve!",
      config.textos.oficinasComoFunciona ? `📖 *Como funciona*\n${config.textos.oficinasComoFunciona}` : null,
      config.textos.oficinasOQueLevar ? `🎒 *O que levar*\n${config.textos.oficinasOQueLevar}` : null,
      temOficina ? `🎟️ *Pra garantir sua vaga, compre pelo site:*\n${SITE_OFICINAS}` : null,
    ];
    return texto(juntar(partes));
  }

  if (id === "menu_encomendas" || id.startsWith("encomendas_")) {
    // Já começa o pedido (2026-12-04): as próximas mensagens da pessoa ficam
    // marcadas como pedido de peça pra Hanna ver em Configurações.
    const partes = [
      "🎨 *Peças personalizadas*\nA Hanna faz peças sob encomenda.",
      config.textos.encomendasComoFunciona ? `📖 *Como funciona*\n${config.textos.encomendasComoFunciona}` : null,
      "✍️ *Pra pedir, me conta aqui, se puder numa mensagem só:*\n• Que peça você quer (caneca, prato, vaso...)\n• Quantidade\n• Cores e acabamento\n• Tamanho\n• Pra quando precisa",
      `Se tiver fotos de referência, manda pro WhatsApp da Hanna: ${falarHanna}\n\nA Hanna vê o pedido e te responde com valor e prazo.`,
    ];
    return { tipo: "texto", assunto: "encomenda_inicio", texto: limitar(juntar(partes) + '\n\nSe era só curiosidade, manda "menu" pra voltar.') };
  }

  if (id === "menu_renovar" || id === "renovar_pacote" || id === "renovar_avulsa" || id === "pagar_pendente") {
    // "Meu pacote" (2026-12-03, Diego: a pessoa consegue ver como está o
    // pacote dela? e renovar pelo WhatsApp?). Mostra aula X de Y, os dias
    // em que veio e o pagamento; oferece botão pra pagar a cobrança em
    // aberto ou renovar o pacote que acabou. Renovar pelo WhatsApp NUNCA
    // mexe em pacote/pagamento sozinho: só registra o pedido, a pessoa manda
    // o comprovante e a Hanna confirma no app (renovacoesWhatsapp.ts).
    if (!alunoId) return texto("📋 Não achei seu cadastro por este número. Pra ver seu pacote, peça pra Hanna colocar este telefone na sua ficha de aluno.");
    const [{ data: m }, { data: presencas }, { data: pendentes }] = await Promise.all([
      admin
        .from("matriculas")
        .select("pacotes(aulas_usadas, total_aulas)")
        .eq("aluno_id", alunoId)
        .eq("status", "confirmado")
        .eq("provisorio", false)
        .maybeSingle()
        .overrideTypes<{ pacotes: { aulas_usadas: number; total_aulas: number } | null } | null, { merge: false }>(),
      admin.from("presencas").select("aulas(data)").eq("aluno_id", alunoId).eq("status", "presente").overrideTypes<Array<{ aulas: { data: string } | null }>, { merge: false }>(),
      admin.from("pagamentos").select("id, descricao, valor").eq("aluno_id", alunoId).eq("status", "pendente").order("criado_em", { ascending: false }).limit(1),
    ]);
    const pacote = m?.pacotes;
    if (!pacote) return texto("📋 Você não está com pacote ativo numa turma no momento. Pra entrar numa turma, escolha *Falar com a Hanna* no menu.");
    const pend = pendentes?.[0] ?? null;
    const acabou = pacote.aulas_usadas >= pacote.total_aulas;

    if (id !== "menu_renovar") return iniciarPagamento(id, alunoId, telefone, { pend, acabou, config, pix });

    // Mesma regra do resumo de pacote fechado: as últimas presenças
    // marcadas são as do pacote atual.
    const datas = pacote.aulas_usadas === 0 ? [] : (presencas ?? [])
      .map((p) => p.aulas?.data)
      .filter((d): d is string => !!d)
      .sort()
      .slice(-pacote.aulas_usadas)
      .map((d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`);
    const corpo =
      `📋 *Meu pacote*\n\nVocê está na aula *${pacote.aulas_usadas} de ${pacote.total_aulas}*.\n` +
      (datas.length ? `Aulas: ${datas.join(", ")}\n` : "") +
      (pend ? `Pagamento: *pendente*${pend.valor != null ? ` (${formatarReais(Number(pend.valor))})` : ""}` : "Pagamento: em dia ✅");
    if (pend) return botoes(`${corpo}\n\nQuer pagar agora? Toque abaixo que eu te passo o Pix.`, [{ id: "pagar_pendente", title: "Pagar pendente" }]);
    if (acabou) {
      return botoes(`${corpo}\n\nSeu pacote acabou! Quer renovar?\n${valoresAulas}`, [
        { id: "renovar_pacote", title: "Renovar 4 aulas" },
        { id: "renovar_avulsa", title: "Aula avulsa" },
      ]);
    }
    return texto(`${corpo}\n\nQuando o pacote acabar, dá pra renovar por aqui mesmo.`);
  }

  // Botões do "Conseguiu tirar sua dúvida?" (whatsappAcompanhamento.ts).
  if (id === "duvida_sim") return { tipo: "texto", texto: 'Que bom! 🤎 Se precisar de mais alguma coisa, é só mandar "menu".' };
  if (id === "duvida_nao") return { tipo: "texto", texto: `Sem problema! Fala direto com a Hanna, ela te ajuda: https://wa.me/${ATELIE_WHATSAPP}` };

  if (id === "menu_endereco") {
    return texto(`📍 *Onde estamos*\n\n${ENDERECO_ATELIE}\n\nNo mapa: https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(ENDERECO_ATELIE)}`);
  }

  return { tipo: "texto", texto: `💬 Pra falar com a Hanna, é só chamar no WhatsApp dela: https://wa.me/${ATELIE_WHATSAPP}` };
}
