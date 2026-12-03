import { createAdminClient } from "@/lib/supabase/admin";
import { getConfigAtelie } from "@/lib/configAtelie";
import { formatarReais, type ConfigAtelie } from "@/lib/pacotes";
import { hojeNoAtelie } from "@/lib/lembretes";
import { formatarData } from "@/lib/formatarData";
import { ATELIE_WHATSAPP } from "@/lib/whatsapp";

// Menu automático do número de avisos (2026-12-03, pedido do Diego: "igual
// o da Mineração Terra Nova"). É resposta a quem escreveu primeiro, então
// não precisa de modelo aprovado na Meta e é de graça por 24h. As
// respostas saem dos dados reais do app (vagas, oficinas, preços, Pix) e
// dos textos que a Hanna escreve em Configurações ("como funciona", "o que
// levar"). Turmas e Oficinas abrem um segundo menu. Só servidor.

// Formato do mtcst.com (quadra-número, padrão de Bauru).
export const ENDERECO_ATELIE = "Av. Nossa Senhora de Fátima, 6-30 - Jardim América, Bauru - SP, 17017-337";

type Opcao = { id: string; title: string; description: string };

const MENU_PRINCIPAL: Opcao[] = [
  { id: "menu_turmas", title: "Turmas regulares", description: "Horários, valores, como funciona" },
  { id: "menu_oficinas", title: "Oficinas", description: "Datas, valores, como funciona" },
  { id: "menu_encomendas", title: "Peças personalizadas", description: "Encomende peças sob medida" },
  { id: "menu_renovar", title: "Meu pacote", description: "Suas aulas, pagamento e renovar" },
  { id: "menu_endereco", title: "Onde estamos", description: "Endereço e mapa" },
  { id: "menu_hanna", title: "Falar com a Hanna", description: "Atendimento pessoal" },
];

/** Itens dos submenus; "como funciona"/"o que levar" só aparecem se a
 *  Hanna escreveu o texto em Configurações. */
function submenuTurmas(c: ConfigAtelie): Opcao[] {
  return [
    { id: "turmas_horarios", title: "Horários e vagas", description: "Dias, horários e vagas livres" },
    { id: "turmas_valores", title: "Valores e Pix", description: "Pacote, aula avulsa e Pix" },
    ...(c.textos.turmasComoFunciona ? [{ id: "turmas_como", title: "Como funciona", description: "Como são as aulas" }] : []),
    ...(c.textos.turmasOQueLevar ? [{ id: "turmas_levar", title: "O que levar", description: "Material e roupa" }] : []),
  ];
}

function submenuOficinas(c: ConfigAtelie): Opcao[] {
  return [
    { id: "oficinas_proximas", title: "Próximas oficinas", description: "Datas, vagas, valores e Pix" },
    ...(c.textos.oficinasComoFunciona ? [{ id: "oficinas_como", title: "Como funciona", description: "Como são as oficinas" }] : []),
    ...(c.textos.oficinasOQueLevar ? [{ id: "oficinas_levar", title: "O que levar", description: "Material e roupa" }] : []),
  ];
}

function submenuEncomendas(c: ConfigAtelie): Opcao[] {
  return [
    { id: "encomendas_pedido", title: "Fazer um pedido", description: "Descreva a peça que você quer" },
    ...(c.textos.encomendasComoFunciona ? [{ id: "encomendas_como", title: "Como funciona", description: "Prazo, orçamento e entrega" }] : []),
  ];
}

const IDS = new Set([
  ...MENU_PRINCIPAL.map((o) => o.id),
  "turmas_horarios", "turmas_valores", "turmas_como", "turmas_levar",
  "oficinas_proximas", "oficinas_como", "oficinas_levar",
  "encomendas_pedido", "encomendas_como",
  "renovar_pacote", "renovar_avulsa", "pagar_pendente",
]);

export function ehIdMenu(id: string | undefined): id is string {
  return !!id && IDS.has(id);
}

function lista(texto: string, titulo: string, opcoes: Opcao[]) {
  return {
    type: "interactive",
    interactive: {
      type: "list",
      body: { text: texto },
      action: { button: "Ver opções", sections: [{ title: titulo, rows: opcoes }] },
    },
  };
}

/** Menu principal (quem escreve recebe este). */
export function mensagemMenu() {
  return lista("Olá! 👋 Aqui é o *Ateliê MTCST*, ateliê de cerâmica em Bauru.\n\nComo posso te ajudar? Toque em *Ver opções* e escolha.", "Atendimento", MENU_PRINCIPAL);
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

const texto = (t: string): RespostaMenu => ({ tipo: "texto", texto: t + RODAPE });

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
  const pix = config.pixChave ? `*Pix:* ${config.pixChave}` : "Pra pagar, fala com a Hanna que ela te passa o Pix.";
  const valoresAulas = `• Pacote de 4 aulas: ${formatarReais(config.precoPacote)}\n• Aula avulsa: ${formatarReais(config.precoAvulsa)}`;

  if (id === "menu_turmas") {
    return { tipo: "lista", mensagem: lista("🗓️ *Turmas regulares*\n\nAulas semanais de cerâmica, em turma fixa. O que você quer saber?", "Turmas regulares", submenuTurmas(config)) };
  }
  if (id === "menu_oficinas") {
    return { tipo: "lista", mensagem: lista("🏺 *Oficinas*\n\nEncontros avulsos pra fazer uma peça específica, com data marcada. O que você quer saber?", "Oficinas", submenuOficinas(config)) };
  }

  if (id === "turmas_horarios") {
    const [{ data: turmas }, { data: matriculas }] = await Promise.all([
      admin.from("turmas").select("id, dia, hora_inicio, hora_fim, capacidade").eq("ativo", true),
      admin.from("matriculas").select("turma_id").eq("status", "confirmado").eq("provisorio", false),
    ]);
    const ocupadas = new Map<string, number>();
    for (const m of matriculas ?? []) ocupadas.set(m.turma_id, (ocupadas.get(m.turma_id) ?? 0) + 1);
    const linhas = (turmas ?? [])
      .sort((a, b) => ORDEM_DIA.indexOf(a.dia) - ORDEM_DIA.indexOf(b.dia) || a.hora_inicio.localeCompare(b.hora_inicio))
      .map((t) => `• *${NOMES_DIA[t.dia] ?? t.dia}*, ${t.hora_inicio.slice(0, 5)} às ${t.hora_fim.slice(0, 5)} — ${vagas(t.capacidade - (ocupadas.get(t.id) ?? 0))}`);
    // Preço e Pix junto (2026-12-03, pedido do Diego): quem pergunta da
    // turma já quer saber quanto custa e como paga.
    return texto(`🗓️ *Horários das turmas*\n\n${linhas.join("\n") || "Nenhuma turma cadastrada no momento."}\n\n💳 *Valores*\n${valoresAulas}\n${pix}\n\nPra entrar numa turma, escolha *Falar com a Hanna* no menu.`);
  }
  if (id === "turmas_valores") {
    return texto(`💳 *Valores das turmas*\n\n${valoresAulas}\n\n${pix}\nDepois de pagar, manda o comprovante aqui mesmo.`);
  }
  if (id === "turmas_como") return texto(`🗓️ *Como funcionam as turmas*\n\n${config.textos.turmasComoFunciona ?? ""}`);
  if (id === "turmas_levar") return texto(`🎒 *O que levar nas aulas*\n\n${config.textos.turmasOQueLevar ?? ""}`);

  if (id === "oficinas_proximas") {
    const { data: oficinas } = await admin
      .from("oficinas")
      .select("nome, data, hora_inicio, valor, max_participantes, oficina_participantes(id)")
      .gte("data", hojeNoAtelie())
      .order("data")
      .limit(6)
      .overrideTypes<Array<{ nome: string; data: string; hora_inicio: string; valor: number | null; max_participantes: number; oficina_participantes: { id: string }[] }>, { merge: false }>();
    if (!oficinas || oficinas.length === 0) return texto("🏺 No momento não tem oficina com data aberta. As próximas saem em breve!");
    const linhas = oficinas.map((o) => {
      const livres = o.max_participantes - o.oficina_participantes.length;
      return `• *${o.nome}* — ${formatarData(o.data)}, às ${o.hora_inicio.slice(0, 5)} · ${o.valor != null ? formatarReais(Number(o.valor)) : "valor a confirmar"} · ${livres <= 0 ? "esgotada" : vagas(livres)}`;
    });
    return texto(`🏺 *Próximas oficinas*\n\n${linhas.join("\n")}\n\n${pix}\nPra garantir sua vaga, escolha *Falar com a Hanna* no menu.`);
  }
  if (id === "oficinas_como") return texto(`🏺 *Como funcionam as oficinas*\n\n${config.textos.oficinasComoFunciona ?? ""}`);
  if (id === "oficinas_levar") return texto(`🎒 *O que levar nas oficinas*\n\n${config.textos.oficinasOQueLevar ?? ""}`);

  if (id === "menu_encomendas") {
    return { tipo: "lista", mensagem: lista("🎨 *Peças personalizadas*\n\nA Hanna faz peças sob encomenda. O que você quer fazer?", "Peças personalizadas", submenuEncomendas(config)) };
  }
  if (id === "encomendas_pedido") {
    // Pedido de peça (2026-12-03, pedido do Diego): as próximas mensagens
    // da pessoa ficam marcadas como pedido pra Hanna ver em Configurações.
    return {
      tipo: "texto",
      assunto: "encomenda_inicio",
      texto:
        "✍️ *Pedido de peça personalizada*\n\nMe conta, se puder numa mensagem só:\n• Que peça você quer (caneca, prato, vaso...)\n• Quantidade\n• Cores e acabamento\n• Tamanho\n• Pra quando precisa\n\n" +
        `Se tiver fotos de referência, manda pro WhatsApp da Hanna: https://wa.me/${ATELIE_WHATSAPP}\n\nA Hanna vê o pedido e te responde com valor e prazo.`,
    };
  }
  if (id === "encomendas_como") return texto(`🎨 *Como funcionam as peças personalizadas*\n\n${config.textos.encomendasComoFunciona ?? ""}`);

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

  if (id === "menu_endereco") {
    return texto(`📍 *Onde estamos*\n\n${ENDERECO_ATELIE}\n\nNo mapa: https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(ENDERECO_ATELIE)}`);
  }

  return { tipo: "texto", texto: `💬 Pra falar com a Hanna, é só chamar no WhatsApp dela: https://wa.me/${ATELIE_WHATSAPP}` };
}
