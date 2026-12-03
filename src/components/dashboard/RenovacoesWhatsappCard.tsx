"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink } from "lucide-react";
import { confirmarRenovacaoWhatsapp, recusarRenovacaoWhatsapp, type RenovacaoParaConferir } from "@/lib/actions/renovacoesWhatsapp";
import { formatarReais } from "@/lib/pacotes";
import { mensagemDeErro } from "@/lib/resultado";

// Pagamentos/renovações pedidos pelo WhatsApp esperando a Hanna conferir o
// comprovante (2026-12-03). Só depois de "Confirmar" o pacote renova.
export function RenovacoesWhatsappCard({ pedidos }: { pedidos: RenovacaoParaConferir[] }) {
  const router = useRouter();
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  if (pedidos.length === 0) return null;

  async function agir(id: string, acao: "confirmar" | "recusar") {
    setOcupado(id);
    setErro(null);
    try {
      const r = acao === "confirmar" ? await confirmarRenovacaoWhatsapp(id) : await recusarRenovacaoWhatsapp(id);
      if (!r.ok) setErro(r.erro);
      else router.refresh();
    } catch (e) {
      setErro(mensagemDeErro(e, "Não deu pra concluir. Tenta de novo."));
    } finally {
      setOcupado(null);
    }
  }

  return (
    <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
      <p className="mb-2 font-medium">Pagamentos pelo WhatsApp para conferir</p>
      <ul className="space-y-2">
        {pedidos.map((p) => (
          <li key={p.id} className="rounded-xl bg-white p-3 text-ink">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="font-medium">{p.nome}</span>
              <span className="text-xs text-ink-soft">{p.quando}</span>
            </div>
            <p className="text-ink-soft">
              {p.descricao}
              {p.valor != null && ` · ${formatarReais(p.valor)}`}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {p.comprovanteUrl ? (
                <a href={p.comprovanteUrl} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 rounded-lg border border-line px-3 py-1.5 text-xs font-medium text-ink hover:bg-cream">
                  <ExternalLink size={13} /> Ver comprovante
                </a>
              ) : (
                <span className="text-xs text-ink-soft">Comprovante indisponível</span>
              )}
              <button
                onClick={() => agir(p.id, "recusar")}
                disabled={ocupado === p.id}
                className="rounded-lg border border-line px-3 py-1.5 text-xs font-medium text-ink hover:bg-rose-50 hover:text-rose-700 disabled:opacity-60"
              >
                Recusar
              </button>
              <button
                onClick={() => agir(p.id, "confirmar")}
                disabled={ocupado === p.id}
                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {ocupado === p.id ? "Confirmando…" : "Confirmar pagamento"}
              </button>
            </div>
          </li>
        ))}
      </ul>
      {erro && <p className="mt-2 text-sm text-rose-700">{erro}</p>}
    </div>
  );
}
