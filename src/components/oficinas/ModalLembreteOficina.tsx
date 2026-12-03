"use client";

import { useState } from "react";
import { Check, MessageCircle } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { linkWhatsApp } from "@/lib/whatsapp";
import { telefoneParaWhatsApp } from "@/lib/lembretes";
import type { OficinaReal } from "@/lib/actions/oficinas";

/** "Vaga vendida" aparece várias vezes — vira "Vaga vendida (11)". */
function agruparNomes(nomes: string[]) {
  const contagem = new Map<string, number>();
  for (const n of nomes) contagem.set(n, (contagem.get(n) ?? 0) + 1);
  return [...contagem].map(([n, q]) => (q > 1 ? `${n} (${q})` : n)).join(", ");
}

// Botão "Enviar lembrete" da oficina (2026-12-03 — antes não fazia nada).
// Manda pelo WhatsApp da própria Hanna, uma pessoa por vez (o wa.me abre
// uma conversa só); o lembrete automático da véspera continua sendo o do
// número de avisos, quando estiver configurado.
export function ModalLembreteOficina({ oficina, onClose }: { oficina: OficinaReal; onClose: () => void }) {
  const horaInicio = oficina.hora.split(" ")[0];
  const [modelo, setModelo] = useState(
    `Oi, {nome}! 🏺 Passando pra lembrar da oficina ${oficina.nome}, dia ${oficina.data}, às ${horaInicio}.` +
      (oficina.observacoes ? ` ${oficina.observacoes}` : "") +
      " Qualquer dúvida é só chamar!"
  );
  const [enviados, setEnviados] = useState<Set<string>>(new Set());

  const confirmados = oficina.participantes.filter((p) => p.nome && p.confirmado !== false);
  const comTelefone = confirmados.filter((p) => telefoneParaWhatsApp(p.telefoneContato));
  const semTelefone = confirmados.filter((p) => !telefoneParaWhatsApp(p.telefoneContato));

  function mandar(p: (typeof confirmados)[number]) {
    const primeiroNome = (p.nome ?? "").split(" ")[0];
    window.open(linkWhatsApp(p.telefoneContato, modelo.replaceAll("{nome}", primeiroNome)), "_blank");
    setEnviados((s) => new Set(s).add(p._id ?? String(p.numero)));
  }

  return (
    <Modal onClose={onClose}>
      <h3 className="mb-1 text-base font-semibold text-ink">Lembrete da oficina</h3>
      <p className="mb-2 text-sm text-ink-soft">Abre o seu WhatsApp com a mensagem pronta, uma pessoa por vez. {"{nome}"} vira o nome de cada um.</p>

      <textarea
        value={modelo}
        onChange={(e) => setModelo(e.target.value)}
        rows={4}
        aria-label="Mensagem do lembrete"
        className="mb-3 w-full resize-y rounded-xl border border-line bg-cream p-3 text-sm text-ink outline-none focus:border-ink"
      />

      {comTelefone.length === 0 ? (
        <p className="mb-3 text-sm text-ink-soft">Nenhum participante confirmado tem telefone cadastrado.</p>
      ) : (
        <div className="mb-3 max-h-56 divide-y divide-line overflow-y-auto rounded-xl border border-line">
          {comTelefone.map((p) => {
            const chave = p._id ?? String(p.numero);
            const foi = enviados.has(chave);
            return (
              <div key={chave} className="flex items-center gap-2 px-3 py-2">
                <span className="min-w-0 flex-1 truncate text-sm text-ink">{p.nome}</span>
                <button
                  onClick={() => mandar(p)}
                  className={
                    "flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium " +
                    (foi ? "border border-line text-ink-soft" : "bg-emerald-600 text-white hover:bg-emerald-700")
                  }
                >
                  {foi ? <Check size={13} /> : <MessageCircle size={13} />}
                  {foi ? "Aberto" : "Mandar"}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {semTelefone.length > 0 && (
        <p className="mb-3 text-xs text-ink-soft">
          Sem telefone ({semTelefone.length}): {agruparNomes(semTelefone.map((p) => p.nome ?? ""))}. Dá pra adicionar tocando na vaga.
        </p>
      )}

      <button onClick={onClose} className="w-full rounded-xl border border-line py-2.5 text-sm font-medium text-ink">
        Fechar
      </button>
    </Modal>
  );
}
