import type { DiaSemana } from "@/types/database";
import { normalizarTelefoneE164 } from "@/lib/telefone";

// Espelho dos 2 modelos cadastrados na Meta (nome + corpo). A API só
// manda texto já aprovado lá, então isto NÃO muda o que o aluno recebe —
// serve pra prévia na tela e pra montar os parâmetros na ordem certa.
// Mudar um texto = mudar aqui E criar o modelo de novo na Meta.
// Tom seco de "aviso de compromisso" de propósito (2026-12-03): com
// saudação e emoji a Meta classificou como Marketing (~9x mais caro).
export const MODELOS: Record<"aula" | "oficina", { nome: string; corpo: string; botoes: { sim: string; nao: string } | null }> = {
  aula: {
    nome: "lembrete_aula",
    corpo: "Olá, {{1}}. Lembrete da sua aula de cerâmica agendada para hoje ({{2}}), das {{3}}. Confirme sua presença pelos botões abaixo.",
    // Botões de resposta rápida (2026-12-03, pedido do Diego: ver quem
    // não vem). A ordem tem que ser a mesma do modelo na Meta.
    botoes: { sim: "Vou sim", nao: "Não vou hoje" },
  },
  oficina: {
    // Só aviso, sem botões (2026-12-03, Diego: "só um aviso, sem a opção
    // de ir ou não"). Nome novo porque a Meta não reaproveita o nome de
    // um modelo excluído logo em seguida.
    nome: "lembrete_oficina_aviso",
    corpo: "Olá, {{1}}. Lembrete da sua inscrição na oficina {{2}}, amanhã às {{3}}, no Atelier MTCST (Av. Nossa Senhora de Fátima, 6-30).",
    botoes: null,
  },
};

/** O que volta no webhook quando o aluno toca num botão do lembrete. */
export const PAYLOAD_BOTAO = { sim: "lembrete_sim", nao: "lembrete_nao" } as const;

export type TipoLembrete = keyof typeof MODELOS;

export function renderizarModelo(tipo: TipoLembrete, parametros: string[]): string {
  return MODELOS[tipo].corpo.replace(/\{\{(\d+)\}\}/g, (_, n: string) => parametros[Number(n) - 1] ?? "");
}

/** Quantos {{n}} o corpo do modelo tem. */
export function quantidadeParametros(tipo: TipoLembrete): number {
  return new Set(MODELOS[tipo].corpo.match(/\{\{\d+\}\}/g) ?? []).size;
}

/** A Meta recusa parâmetro vazio, com quebra de linha/tab ou com mais de
 *  4 espaços seguidos — `observacoes` da oficina vem de um textarea. */
export function limparParametro(texto: string | null | undefined, padrao: string): string {
  const limpo = (texto ?? "").replace(/\s+/g, " ").trim();
  return limpo || padrao;
}

export function primeiroNome(nome: string): string {
  return nome.trim().split(/\s+/)[0] || nome;
}

export const DIA_NOME: Record<DiaSemana, string> = {
  seg: "segunda", ter: "terça", qua: "quarta", qui: "quinta", sex: "sexta", sab: "sábado", dom: "domingo",
};

const DIAS_POR_INDICE: DiaSemana[] = ["dom", "seg", "ter", "qua", "qui", "sex", "sab"];

/** Hoje (YYYY-MM-DD) no fuso do ateliê — o servidor da Vercel roda em UTC,
 *  e a partir das 21h de Brasília o UTC já virou o dia seguinte. */
/** "HH:MM" agora, no fuso do ateliê. */
export function horaNoAtelie(agora: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(agora);
}

/** Quando sai o lembrete (2026-12-03, pedido do Diego): aula 3h antes do
 *  início, nunca antes das 7h; oficina na véspera às 10h. */
export const HORAS_ANTES_DA_AULA = 3;
export const HORA_MINIMA_LEMBRETE = "07:00";
export const HORA_LEMBRETE_OFICINA = "10:00";

export function horaEnvioAula(horaInicio: string): string {
  const [h, m] = horaInicio.slice(0, 5).split(":").map(Number);
  const total = Math.max(h * 60 + m - HORAS_ANTES_DA_AULA * 60, 0);
  const hhmm = `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
  return hhmm < HORA_MINIMA_LEMBRETE ? HORA_MINIMA_LEMBRETE : hhmm;
}

export function hojeNoAtelie(agora: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(agora);
}

export function somarDias(dataISO: string, dias: number): string {
  const [a, m, d] = dataISO.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10);
}

export function diaDaSemana(dataISO: string): DiaSemana {
  const [a, m, d] = dataISO.split("-").map(Number);
  return DIAS_POR_INDICE[new Date(Date.UTC(a, m - 1, d)).getUTCDay()];
}

/** "5514999998888" → "(14) 99999-8888", pra exibir. */
export function formatarTelefoneBR(digitosCom55: string): string {
  const d = digitosCom55.startsWith("55") ? digitosCom55.slice(2) : digitosCom55;
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return digitosCom55;
}

/** Formato que a API do WhatsApp espera no `to`: só dígitos, com 55.
 *  `null` pra número que não tem cara de celular brasileiro com DDD. */
export function telefoneParaWhatsApp(tel: string | null | undefined): string | null {
  if (!tel) return null;
  const digitos = normalizarTelefoneE164(tel).replace(/\D/g, "");
  return digitos.length === 12 || digitos.length === 13 ? digitos : null;
}
