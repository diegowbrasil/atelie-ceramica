import { getConversas } from "@/lib/actions/conversas";
import { ConversasClient } from "@/components/conversas/ConversasClient";

// Conversas do número de avisos do WhatsApp (2026-12-08). Leitura aqui,
// filtros/abrir conversa/baixar planilha no client. `?c=<telefone>` abre
// direto a conversa dessa pessoa (link de Configurações).
export const dynamic = "force-dynamic";

export default async function ConversasPage({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const [{ mensagens, contatos, historicoCompleto }, { c }] = await Promise.all([getConversas(), searchParams]);
  return <ConversasClient mensagens={mensagens} contatos={contatos} historicoCompleto={historicoCompleto} abrirInicial={c ?? null} />;
}
