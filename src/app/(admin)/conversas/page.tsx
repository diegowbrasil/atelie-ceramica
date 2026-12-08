import { getConversas } from "@/lib/actions/conversas";
import { ConversasClient } from "@/components/conversas/ConversasClient";

// Conversas do número de avisos do WhatsApp (2026-12-08). Leitura aqui,
// filtros/abrir conversa/baixar planilha no client.
export const dynamic = "force-dynamic";

export default async function ConversasPage() {
  const { mensagens, contatos, historicoCompleto } = await getConversas();
  return <ConversasClient mensagens={mensagens} contatos={contatos} historicoCompleto={historicoCompleto} />;
}
