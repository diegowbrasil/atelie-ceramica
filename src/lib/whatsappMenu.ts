import { createAdminClient } from "@/lib/supabase/admin";
import { getConfigAtelie } from "@/lib/configAtelie";
import { formatarReais } from "@/lib/pacotes";
import { hojeNoAtelie } from "@/lib/lembretes";
import { formatarData } from "@/lib/formatarData";
import { ATELIE_WHATSAPP } from "@/lib/whatsapp";

// Menu automático do número de avisos (2026-12-03, pedido do Diego: "igual
// o da Mineração Terra Nova"). É resposta a quem escreveu primeiro, então
// não precisa de modelo aprovado na Meta e é de graça por 24h. As
// respostas saem dos dados reais do app (vagas, oficinas, preços, Pix).
// Só servidor.

export const ENDERECO_ATELIE = "Av. Nossa Sra. de Fátima, Quadra 6 - Jardim America, Bauru - SP, 17017-337";

/** Ids dos itens da lista — voltam no webhook quando a pessoa escolhe. */
export const OPCOES_MENU = [
  { id: "menu_horarios", title: "Horários das turmas", description: "Dias, horários e vagas" },
  { id: "menu_oficinas", title: "Próximas oficinas", description: "Datas, valores e vagas" },
  { id: "menu_precos", title: "Preços e Pix", description: "Pacote, aula avulsa e chave Pix" },
  { id: "menu_renovar", title: "Renovar meu pacote", description: "Suas aulas e como renovar" },
  { id: "menu_endereco", title: "Onde estamos", description: "Endereço e mapa" },
  { id: "menu_hanna", title: "Falar com a Hanna", description: "Atendimento pessoal" },
] as const;

export type IdMenu = (typeof OPCOES_MENU)[number]["id"];

export function ehIdMenu(id: string | undefined): id is IdMenu {
  return OPCOES_MENU.some((o) => o.id === id);
}

/** Corpo da mensagem interativa de lista (formato da API da Meta). */
export function mensagemMenu() {
  return {
    type: "interactive",
    interactive: {
      type: "list",
      body: { text: "Olá! 👋 Aqui é o *Ateliê MTCST*, ateliê de cerâmica em Bauru.\n\nComo posso te ajudar? Toque em *Ver opções* e escolha." },
      action: {
        button: "Ver opções",
        sections: [{ title: "Atendimento", rows: OPCOES_MENU.map(({ id, title, description }) => ({ id, title, description })) }],
      },
    },
  };
}

const RODAPE = '\n\nPra ver o menu de novo, é só mandar "menu".';
const NOMES_DIA: Record<string, string> = { seg: "Segunda", ter: "Terça", qua: "Quarta", qui: "Quinta", sex: "Sexta", sab: "Sábado", dom: "Domingo" };
const ORDEM_DIA = ["seg", "ter", "qua", "qui", "sex", "sab", "dom"];

function vagas(n: number) {
  return n <= 0 ? "sem vagas no momento" : n === 1 ? "1 vaga" : `${n} vagas`;
}

/** Texto da resposta pra opção escolhida. `alunoId` = quem escreveu, se o
 *  telefone bate com um cadastro de aluno. */
export async function respostaMenu(id: IdMenu, alunoId: string | null): Promise<string> {
  const admin = createAdminClient();
  const config = await getConfigAtelie();
  const pix = config.pixChave ? `*Pix:* ${config.pixChave}` : "Pra pagar, fala com a Hanna que ela te passa o Pix.";

  if (id === "menu_horarios") {
    const [{ data: turmas }, { data: matriculas }] = await Promise.all([
      admin.from("turmas").select("id, dia, hora_inicio, hora_fim, capacidade").eq("ativo", true),
      admin.from("matriculas").select("turma_id").eq("status", "confirmado").eq("provisorio", false),
    ]);
    const ocupadas = new Map<string, number>();
    for (const m of matriculas ?? []) ocupadas.set(m.turma_id, (ocupadas.get(m.turma_id) ?? 0) + 1);
    const linhas = (turmas ?? [])
      .sort((a, b) => ORDEM_DIA.indexOf(a.dia) - ORDEM_DIA.indexOf(b.dia) || a.hora_inicio.localeCompare(b.hora_inicio))
      .map((t) => `• *${NOMES_DIA[t.dia] ?? t.dia}*, ${t.hora_inicio.slice(0, 5)} às ${t.hora_fim.slice(0, 5)} — ${vagas(t.capacidade - (ocupadas.get(t.id) ?? 0))}`);
    return `🗓️ *Turmas semanais*\n\n${linhas.join("\n") || "Nenhuma turma cadastrada no momento."}\n\nPra entrar numa turma, escolha *Falar com a Hanna*.${RODAPE}`;
  }

  if (id === "menu_oficinas") {
    const { data: oficinas } = await admin
      .from("oficinas")
      .select("nome, data, hora_inicio, valor, max_participantes, oficina_participantes(id)")
      .gte("data", hojeNoAtelie())
      .order("data")
      .limit(6)
      .overrideTypes<Array<{ nome: string; data: string; hora_inicio: string; valor: number | null; max_participantes: number; oficina_participantes: { id: string }[] }>, { merge: false }>();
    if (!oficinas || oficinas.length === 0) return `🏺 No momento não tem oficina com data aberta. As próximas saem em breve!${RODAPE}`;
    const linhas = oficinas.map((o) => {
      const livres = o.max_participantes - o.oficina_participantes.length;
      return `• *${o.nome}* — ${formatarData(o.data)}, às ${o.hora_inicio.slice(0, 5)}${o.valor != null ? ` · ${formatarReais(Number(o.valor))}` : ""} · ${livres <= 0 ? "esgotada" : vagas(livres)}`;
    });
    return `🏺 *Próximas oficinas*\n\n${linhas.join("\n")}\n\nPra garantir sua vaga, escolha *Falar com a Hanna*.${RODAPE}`;
  }

  if (id === "menu_precos") {
    return `💳 *Valores*\n\n• Pacote de 4 aulas: ${formatarReais(config.precoPacote)}\n• Aula avulsa: ${formatarReais(config.precoAvulsa)}\n\n${pix}\nDepois de pagar, manda o comprovante aqui mesmo.${RODAPE}`;
  }

  if (id === "menu_renovar") {
    let situacao = "";
    if (alunoId) {
      const { data: m } = await admin
        .from("matriculas")
        .select("pacotes(aulas_usadas, total_aulas)")
        .eq("aluno_id", alunoId)
        .eq("status", "confirmado")
        .eq("provisorio", false)
        .maybeSingle()
        .overrideTypes<{ pacotes: { aulas_usadas: number; total_aulas: number } | null } | null, { merge: false }>();
      if (m?.pacotes) situacao = `Você está na aula *${m.pacotes.aulas_usadas} de ${m.pacotes.total_aulas}* do seu pacote.\n\n`;
    }
    return `🔄 *Renovar pacote*\n\n${situacao}• Pacote de 4 aulas: ${formatarReais(config.precoPacote)}\n• Aula avulsa: ${formatarReais(config.precoAvulsa)}\n\n${pix}\nManda o comprovante aqui que a Hanna renova. Se você usa o app do ateliê, dá pra renovar por lá também, em "Renovar pacote".${RODAPE}`;
  }

  if (id === "menu_endereco") {
    return `📍 *Onde estamos*\n\n${ENDERECO_ATELIE}\n\nNo mapa: https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(ENDERECO_ATELIE)}${RODAPE}`;
  }

  return `💬 Pra falar com a Hanna, é só chamar no WhatsApp dela: https://wa.me/${ATELIE_WHATSAPP}`;
}
