import { NextResponse } from "next/server";
import { executarLembretesDoDia } from "@/lib/lembretesServidor";
import { executarAcompanhamento } from "@/lib/whatsappAcompanhamento";
import { hojeNoAtelie, horaNoAtelie } from "@/lib/lembretes";

// Chamado de hora em hora pelo agendador do Supabase (pg_cron, ver
// "AGENDADOR DOS LEMBRETES" no schema.sql) e 1x por dia pelo cron da Vercel
// (vercel.json, reserva). Cada chamada manda só o que já chegou na hora —
// ver executarLembretesDoDia. A Vercel manda
// `Authorization: Bearer <CRON_SECRET>` sozinha quando essa variável
// existe no projeto; sem ela configurada, recusa sempre — esta rota manda
// mensagem pra aluno de verdade, não pode ficar aberta.
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  const segredo = process.env.CRON_SECRET;
  if (!segredo || request.headers.get("authorization") !== `Bearer ${segredo}`) {
    return NextResponse.json({ ok: false, erro: "Não autorizado." }, { status: 401 });
  }

  try {
    const agora = new Date();
    // "Conseguiu tirar sua dúvida?" (2026-12-08) roda mesmo com os
    // lembretes desligados, e uma falha nele não derruba os lembretes.
    const acompanhamento = await executarAcompanhamento(agora).catch(() => ({ enviados: 0 }));
    const resumo = await executarLembretesDoDia(hojeNoAtelie(agora), horaNoAtelie(agora));
    return NextResponse.json({ ok: true, ...resumo, acompanhamento });
  } catch (e) {
    return NextResponse.json({ ok: false, erro: e instanceof Error ? e.message : "Falha inesperada." }, { status: 500 });
  }
}
