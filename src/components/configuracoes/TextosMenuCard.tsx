"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useConfigAtelie } from "@/components/ConfigAtelieProvider";
import { salvarTextosMenu } from "@/lib/actions/configuracoes";
import { mensagemDeErro } from "@/lib/resultado";
import type { TextosMenu } from "@/lib/pacotes";

// Textos do menu automático do WhatsApp (2026-12-03): o que aparece em
// "Como funciona" / "O que levar" quando alguém escreve pro número de
// avisos. A Hanna escreve e muda sozinha; vazio = a opção some do menu.

// Os exemplos são só perguntas-guia, não regras do ateliê.
const CAMPOS: { chave: keyof TextosMenu; titulo: string; exemplo: string }[] = [
  { chave: "turmasComoFunciona", titulo: "Turmas · Como funciona", exemplo: "Ex.: duração da aula, quantas pessoas por turma, o que se aprende, como funciona a reposição..." },
  { chave: "turmasOQueLevar", titulo: "Turmas · O que levar", exemplo: "Ex.: roupa que possa sujar, se argila e ferramentas estão inclusas..." },
  { chave: "oficinasComoFunciona", titulo: "Oficinas · Como funciona", exemplo: "Ex.: duração, se precisa saber cerâmica, quando as peças ficam prontas..." },
  { chave: "oficinasOQueLevar", titulo: "Oficinas · O que levar", exemplo: "Ex.: roupa que possa sujar, se o material está incluso..." },
  { chave: "encomendasComoFunciona", titulo: "Peças personalizadas · Como funciona", exemplo: "Ex.: como é o orçamento, prazo médio, sinal, retirada ou entrega..." },
];

export function TextosMenuCard() {
  const router = useRouter();
  const config = useConfigAtelie();
  const inicial = () => Object.fromEntries(CAMPOS.map((c) => [c.chave, config.textos[c.chave] ?? ""])) as Record<keyof TextosMenu, string>;
  const [textos, setTextos] = useState(inicial);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [salvo, setSalvo] = useState(false);

  // Recarrega quando o servidor devolve a configuração nova (depois de salvar).
  useEffect(() => setTextos(inicial()), [config]);

  async function salvar() {
    setSalvando(true);
    setErro(null);
    setSalvo(false);
    try {
      const r = await salvarTextosMenu(textos);
      if (!r.ok) return setErro(r.erro);
      setSalvo(true);
      router.refresh();
    } catch (e) {
      setErro(mensagemDeErro(e, "Não deu pra salvar. Tenta de novo."));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <section className="mb-8">
      <h2 className="text-sm font-semibold text-ink">Textos do menu do WhatsApp</h2>
      <p className="mb-3 text-xs text-ink-soft">
        O que a pessoa lê quando escreve pro número de avisos e escolhe uma opção. Horários, vagas, oficinas, preços e Pix já vão automáticos. Deixe em branco o que não quiser mostrar.
      </p>

      <div className="space-y-4 rounded-2xl border border-line bg-white p-4">
        {CAMPOS.map((c) => (
          <div key={c.chave}>
            <label htmlFor={c.chave} className="mb-1 block text-xs font-medium text-ink-soft">{c.titulo}</label>
            <textarea
              id={c.chave}
              rows={3}
              value={textos[c.chave]}
              onChange={(e) => setTextos((t) => ({ ...t, [c.chave]: e.target.value }))}
              placeholder={c.exemplo}
              className="w-full resize-y rounded-lg border border-line bg-white px-3 py-2.5 text-sm outline-none focus:border-ink"
            />
          </div>
        ))}

        {erro && <p className="text-sm text-rose-600">{erro}</p>}
        {salvo && !erro && <p className="text-sm text-emerald-700">Salvo. O menu já usa os textos novos.</p>}

        <button onClick={salvar} disabled={salvando} className="w-full rounded-xl bg-accent py-2.5 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-60">
          {salvando ? "Salvando…" : "Salvar textos"}
        </button>
      </div>
    </section>
  );
}
