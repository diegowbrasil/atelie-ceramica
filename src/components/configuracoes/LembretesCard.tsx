"use client";

import Link from "next/link";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/Badge";
import { Modal } from "@/components/ui/Modal";
import {
  salvarConfigLembretes, previaLembretes, enviarTesteAgora, marcarRespostasComoLidas, ativarNumeroWhatsApp, type PainelLembretes, type RespostaAluno,
} from "@/lib/actions/lembretes";
import type { LembretePlanejado } from "@/lib/lembretesServidor";
import { hojeNoAtelie } from "@/lib/lembretes";
import { mensagemDeErro } from "@/lib/resultado";
import type { LembretesModo } from "@/types/database";
import { MessageCircle, Check, Circle, Send } from "lucide-react";

const MODOS: { id: LembretesModo; label: string; dica: string }[] = [
  { id: "desligado", label: "Desligado", dica: "Nada é enviado." },
  { id: "teste", label: "Teste", dica: "Todo dia, até 3 lembretes vão só pro número de teste. Aluno nenhum recebe." },
  { id: "ativo", label: "Ligado", dica: "Os alunos recebem os lembretes todo dia, por volta das 8h." },
];

const BADGE_MODO: Record<LembretesModo, { tone: "neutral" | "warning" | "success"; label: string }> = {
  desligado: { tone: "neutral", label: "Desligado" },
  teste: { tone: "warning", label: "Em teste" },
  ativo: { tone: "success", label: "Ligado" },
};

const BADGE_ENVIO = {
  enviado: { tone: "success", label: "Enviado" },
  erro: { tone: "danger", label: "Erro" },
  enviando: { tone: "warning", label: "Enviando" },
} as const;

function diaMes(dataISO: string) {
  return `${dataISO.slice(8, 10)}/${dataISO.slice(5, 7)}`;
}

export function LembretesCard({ painel }: { painel: PainelLembretes }) {
  const router = useRouter();
  const [numeroTeste, setNumeroTeste] = useState(painel.numeroTeste);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [confirmandoLigar, setConfirmandoLigar] = useState(false);
  const [testando, setTestando] = useState(false);
  const [resultadoTeste, setResultadoTeste] = useState<{ tipo: string; ok: boolean; erro?: string }[] | null>(null);
  const [dataPrevia, setDataPrevia] = useState(() => hojeNoAtelie());
  const [previa, setPrevia] = useState<LembretePlanejado[] | null>(null);
  const [carregandoPrevia, setCarregandoPrevia] = useState(false);
  const [erroPrevia, setErroPrevia] = useState<string | null>(null);

  useEffect(() => setNumeroTeste(painel.numeroTeste), [painel.numeroTeste]);

  const contaPronta = painel.instalado && painel.apiConfigurada;

  async function salvar(modo: LembretesModo) {
    setSalvando(true);
    setErro(null);
    try {
      const r = await salvarConfigLembretes({ modo, numeroTeste });
      if (!r.ok) return setErro(r.erro);
      setConfirmandoLigar(false);
      router.refresh();
    } catch (e) {
      setErro(mensagemDeErro(e, "Não deu pra salvar. Tenta de novo."));
    } finally {
      setSalvando(false);
    }
  }

  async function testarAgora() {
    setTestando(true);
    setResultadoTeste(null);
    setErro(null);
    try {
      const r = await enviarTesteAgora();
      if (!r.ok) return setErro(r.erro);
      setResultadoTeste(r.resultados);
    } catch (e) {
      setErro(mensagemDeErro(e, "Não deu pra enviar o teste. Tenta de novo."));
    } finally {
      setTestando(false);
    }
  }

  async function verPrevia() {
    setCarregandoPrevia(true);
    setErroPrevia(null);
    try {
      const r = await previaLembretes(dataPrevia);
      if (!r.ok) return setErroPrevia(r.erro);
      setPrevia(r.lembretes);
    } catch (e) {
      setErroPrevia(mensagemDeErro(e, "Não deu pra montar a prévia. Tenta de novo."));
    } finally {
      setCarregandoPrevia(false);
    }
  }

  const exemplos = previa
    ? (["aula", "oficina"] as const).map((tipo) => previa.find((l) => l.tipo === tipo)).filter((l): l is LembretePlanejado => !!l)
    : [];
  const recebem = previa?.filter((l) => !l.motivoSemEnvio).length ?? 0;

  return (
    <section>
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-ink">
            <MessageCircle size={15} /> Lembretes por WhatsApp
          </h2>
          <p className="text-xs text-ink-soft">Aula: 3 horas antes (nunca antes das 7h). Oficina: na véspera, às 10h.</p>
        </div>
        <Badge tone={BADGE_MODO[painel.modo].tone} className="shrink-0">{BADGE_MODO[painel.modo].label}</Badge>
      </div>

      <div className="space-y-4 rounded-2xl border border-line bg-white p-4">
        {!painel.instalado && (
          <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
            Ainda falta instalar os lembretes no banco de dados. A prévia abaixo já funciona; o resto liga depois disso.
          </p>
        )}

        {painel.apiConfigurada && <AtivarNumero numero={painel.numero} />}

        <ul className="space-y-1.5 text-sm">
          <ItemConfig ok={painel.apiConfigurada} label="Conta do WhatsApp (Meta)" okLabel="Conectada" />
          <ItemConfig ok={painel.agendamentoConfigurado} label="Envio diário automático" okLabel="Agendado" />
          <ItemConfig ok={painel.respostasConfigurado} label="Receber respostas dos alunos" okLabel="Conectado" />
        </ul>

        <div>
          <p className="mb-1.5 text-xs font-medium text-ink-soft">Modo</p>
          <div className="flex gap-2">
            {MODOS.map((m) => {
              const bloqueado = salvando || !painel.instalado || (m.id !== "desligado" && !contaPronta);
              return (
                <button
                  key={m.id}
                  type="button"
                  disabled={bloqueado}
                  onClick={() => (m.id === "ativo" ? setConfirmandoLigar(true) : salvar(m.id))}
                  aria-pressed={painel.modo === m.id}
                  className={
                    "flex-1 rounded-lg border px-3 py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50 " +
                    (painel.modo === m.id ? "border-ink bg-cream-soft text-ink" : "border-line text-ink-soft hover:bg-cream")
                  }
                >
                  {m.label}
                </button>
              );
            })}
          </div>
          <p className="mt-1.5 text-xs text-ink-soft">
            {painel.instalado && !painel.apiConfigurada
              ? "Teste e Ligado ficam disponíveis depois que a conta do WhatsApp estiver conectada."
              : MODOS.find((m) => m.id === painel.modo)?.dica}
          </p>
        </div>

        <div>
          <label htmlFor="numero-teste" className="mb-1.5 block text-xs font-medium text-ink-soft">Número de teste (o seu)</label>
          <div className="flex gap-2">
            <input
              id="numero-teste"
              type="tel"
              value={numeroTeste}
              onChange={(e) => setNumeroTeste(e.target.value)}
              disabled={!painel.instalado}
              placeholder="(14) 99999-9999"
              className="min-w-0 flex-1 rounded-lg border border-line px-3 py-2.5 text-sm outline-none focus:border-ink disabled:opacity-50"
            />
            <button
              type="button"
              onClick={() => salvar(painel.modo)}
              disabled={salvando || !painel.instalado || numeroTeste.trim() === painel.numeroTeste}
              className="shrink-0 rounded-xl border border-line px-3 py-2 text-sm font-medium text-ink hover:bg-cream disabled:opacity-50"
            >
              Salvar
            </button>
          </div>
          <button
            type="button"
            onClick={testarAgora}
            disabled={testando || !contaPronta || !painel.numeroTeste}
            className="mt-2 flex items-center gap-1.5 rounded-xl border border-line px-3 py-2 text-sm font-medium text-ink hover:bg-cream disabled:opacity-50"
          >
            <Send size={14} /> {testando ? "Enviando…" : "Enviar teste agora"}
          </button>
          {resultadoTeste && (
            <ul className="mt-2 space-y-1 text-sm">
              {resultadoTeste.map((r) => (
                <li key={r.tipo} className={r.ok ? "text-emerald-700" : "text-rose-600"}>
                  {r.tipo}: {r.ok ? "enviado, confere no seu WhatsApp" : r.erro}
                </li>
              ))}
            </ul>
          )}
        </div>

        {erro && <p className="text-sm text-rose-600">{erro}</p>}

        <div className="border-t border-line pt-4">
          <p className="mb-1.5 text-xs font-medium text-ink-soft">Prévia: quem recebe no envio de um dia</p>
          <div className="flex gap-2">
            <input
              type="date"
              value={dataPrevia}
              onChange={(e) => setDataPrevia(e.target.value)}
              aria-label="Dia do envio"
              className="min-w-0 flex-1 rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-ink"
            />
            <button
              type="button"
              onClick={verPrevia}
              disabled={carregandoPrevia || !dataPrevia}
              className="shrink-0 rounded-xl bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-60"
            >
              {carregandoPrevia ? "Montando…" : "Ver prévia"}
            </button>
          </div>
          {erroPrevia && <p className="mt-2 text-sm text-rose-600">{erroPrevia}</p>}

          {previa && (
            <div className="mt-3 space-y-3">
              {previa.length === 0 ? (
                <p className="text-sm text-ink-soft">Nenhum lembrete nesse dia: sem aula no dia e sem oficina no dia seguinte.</p>
              ) : (
                <>
                  <p className="text-sm text-ink">
                    {recebem} de {previa.length} {previa.length === 1 ? "pessoa recebe" : "pessoas recebem"}.
                  </p>
                  {exemplos.map((l) => (
                    <blockquote key={l.tipo} className="rounded-xl bg-cream p-3 text-sm text-ink">
                      <span className="mb-1 block text-xs font-medium text-ink-soft">Exemplo ({l.tipo === "aula" ? "aula" : "oficina"})</span>
                      {l.texto}
                    </blockquote>
                  ))}
                  <ul className="divide-y divide-line rounded-xl border border-line">
                    {previa.map((l, i) => (
                      <li key={`${l.tipo}-${l.referenciaId}-${l.alunoId ?? l.nome}-${i}`} className="flex items-start justify-between gap-3 p-2.5 text-sm">
                        <div className="min-w-0">
                          <p className="truncate font-medium text-ink">{l.nome}</p>
                          <p className="truncate text-xs text-ink-soft">{l.titulo} · sai às {l.enviarAs}</p>
                        </div>
                        {l.motivoSemEnvio ? (
                          <span className="shrink-0 text-right text-xs text-ink-soft">Não recebe: {l.motivoSemEnvio}</span>
                        ) : (
                          <Badge tone="success" className="shrink-0">Recebe</Badge>
                        )}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}
        </div>

        {painel.instalado && <RespostasAlunos respostas={painel.respostas} />}

        {painel.instalado && (
          <div className="border-t border-line pt-4">
            <p className="mb-1.5 text-xs font-medium text-ink-soft">Últimos envios</p>
            {painel.ultimosEnvios.length === 0 ? (
              <p className="text-sm text-ink-soft">Nenhum lembrete enviado ainda.</p>
            ) : (
              <ul className="divide-y divide-line rounded-xl border border-line">
                {painel.ultimosEnvios.map((e) => (
                  <li key={e.id} className="flex items-start justify-between gap-3 p-2.5 text-sm">
                    <div className="min-w-0">
                      <p className="truncate text-ink">
                        {diaMes(e.data_referencia)} · {e.nome}
                      </p>
                      <p className="text-xs text-ink-soft">{e.tipo === "aula" ? "Aula" : "Oficina"}{e.erro ? ` — ${e.erro}` : ""}</p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <Badge tone={BADGE_ENVIO[e.status].tone}>{BADGE_ENVIO[e.status].label}</Badge>
                      {e.resposta && <Badge tone={e.resposta === "vou" ? "success" : "warning"}>{e.resposta === "vou" ? "Vai" : "Não vai"}</Badge>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {confirmandoLigar && (
        <Modal onClose={() => setConfirmandoLigar(false)}>
          <h3 className="mb-1 text-base font-semibold text-ink">Ligar os lembretes?</h3>
          <p className="mb-4 text-sm text-ink-soft">
            A partir do próximo envio, por volta das 8h, quem tem aula no dia e quem está inscrito em oficina no dia seguinte recebe a mensagem no WhatsApp.
          </p>
          {erro && <p className="mb-3 text-sm text-rose-600">{erro}</p>}
          <div className="flex gap-2">
            <button onClick={() => setConfirmandoLigar(false)} disabled={salvando} className="flex-1 rounded-xl border border-line py-2.5 text-sm font-medium text-ink disabled:opacity-60">
              Voltar
            </button>
            <button onClick={() => salvar("ativo")} disabled={salvando} className="flex-1 rounded-xl bg-accent py-2.5 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-60">
              {salvando ? "Ligando…" : "Ligar"}
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}

const ROTULO_TIPO: Record<string, string> = {
  audio: "áudio", image: "foto", video: "vídeo", document: "documento", sticker: "figurinha", location: "localização", contacts: "contato",
};

/** Agrupa por pessoa (o WhatsApp às vezes manda o celular sem o 9), a
 *  conversa mais recente primeiro — `respostas` já vem do mais novo. */
function porPessoa(respostas: RespostaAluno[]) {
  const grupos = new Map<string, { chave: string; ultima: RespostaAluno; naoLidas: number; pedidoPeca: boolean }>();
  for (const r of respostas) {
    const chave = r.telefone.length === 13 && r.telefone[4] === "9" ? r.telefone.slice(0, 4) + r.telefone.slice(5) : r.telefone;
    const g = grupos.get(chave) ?? { chave, ultima: r, naoLidas: 0, pedidoPeca: false };
    if (!r.lida) g.naoLidas++;
    if (r.pedidoPeca) g.pedidoPeca = true;
    grupos.set(chave, g);
  }
  return [...grupos.values()];
}

function RespostasAlunos({ respostas }: { respostas: RespostaAluno[] }) {
  const router = useRouter();
  const [marcando, setMarcando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const naoLidas = respostas.filter((r) => !r.lida).length;

  async function marcarLidas() {
    setMarcando(true);
    setErro(null);
    try {
      const r = await marcarRespostasComoLidas();
      if (!r.ok) return setErro(r.erro);
      router.refresh();
    } catch (e) {
      setErro(mensagemDeErro(e, "Não deu pra marcar como lidas. Tenta de novo."));
    } finally {
      setMarcando(false);
    }
  }

  return (
    <div id="respostas" className="scroll-mt-28 border-t border-line pt-4">
      <div className="mb-1.5 flex items-center justify-between gap-3">
        <p className="text-xs font-medium text-ink-soft">
          Conversas no WhatsApp{naoLidas > 0 ? ` · ${naoLidas} ${naoLidas === 1 ? "nova" : "novas"}` : ""}
        </p>
        {naoLidas > 0 && (
          <button onClick={marcarLidas} disabled={marcando} className="shrink-0 text-xs font-medium text-ink-soft hover:text-ink disabled:opacity-60">
            {marcando ? "Marcando…" : "Marcar todas como lidas"}
          </button>
        )}
      </div>
      {erro && <p className="mb-2 text-sm text-rose-600">{erro}</p>}
      {respostas.length === 0 ? (
        <p className="text-sm text-ink-soft">
          Nenhuma mensagem ainda. Quem escrever pro número de avisos recebe o menu automático, e a conversa aparece aqui.
        </p>
      ) : (
        <>
          {/* Uma linha por pessoa (2026-12-08, Diego: "cada pessoa com seu
              histórico e não cada msg separada"); tocar abre a conversa. */}
          <ul className="divide-y divide-line rounded-xl border border-line">
            {porPessoa(respostas).map((p) => (
              <li key={p.chave}>
                <Link href={`/conversas?c=${p.chave}`} className={"flex items-start gap-3 p-2.5 text-sm hover:bg-cream " + (p.naoLidas ? "bg-accent-soft" : "")}>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0 truncate font-medium text-ink">
                        {p.ultima.nome ?? p.ultima.telefoneFormatado}
                        {p.pedidoPeca && <Badge tone="info" className="ml-2 align-middle">Pedido de peça</Badge>}
                      </span>
                      <span className="shrink-0 text-xs text-ink-soft">{p.ultima.quando}</span>
                    </span>
                    <span className="mt-0.5 block truncate text-ink-soft">{p.ultima.texto ?? `[${ROTULO_TIPO[p.ultima.tipo] ?? "mensagem"}]`}</span>
                  </span>
                  {p.naoLidas > 0 && (
                    <span className="mt-0.5 flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-accent px-1.5 text-xs font-semibold text-white">{p.naoLidas}</span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
          <Link href="/conversas" className="mt-2 inline-block text-xs font-medium text-accent hover:underline">
            Ver todas as conversas e baixar planilha
          </Link>
        </>
      )}
    </div>
  );
}

function ItemConfig({ ok, label, okLabel }: { ok: boolean; label: string; okLabel: string }) {
  return (
    <li className="flex items-center justify-between gap-3">
      <span className="text-ink">{label}</span>
      <span className={"flex shrink-0 items-center gap-1 text-xs font-medium " + (ok ? "text-emerald-700" : "text-ink-soft")}>
        {ok ? <Check size={13} /> : <Circle size={11} />}
        {ok ? okLabel : "Falta configurar"}
      </span>
    </li>
  );
}

/** Último passo da configuração do número (2026-12-03): depois do SMS na
 *  Meta, registrar com um PIN de 6 dígitos — feito por aqui pra dar pra
 *  fazer pelo celular, sem depender de ninguém no computador. */
function AtivarNumero({ numero }: { numero: PainelLembretes["numero"] }) {
  const router = useRouter();
  const [pin, setPin] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [feito, setFeito] = useState(false);

  if (numero?.conectado || feito) {
    return (
      <p className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">
        Número {numero?.numero ?? ""} ativo no WhatsApp ✅ Mande um &quot;oi&quot; do seu celular pra testar o menu.
      </p>
    );
  }

  async function ativar() {
    setEnviando(true);
    setErro(null);
    try {
      const r = await ativarNumeroWhatsApp(pin);
      if (!r.ok) return setErro(r.erro);
      setFeito(true);
      router.refresh();
    } catch (e) {
      setErro(mensagemDeErro(e, "Não deu pra ativar. Tenta de novo."));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
      <p className="mb-1 font-medium">Ativar o número do WhatsApp</p>
      {numero && !numero.verificado ? (
        <p className="text-xs">
          Primeiro confirme o código do SMS no Gerenciador do WhatsApp (business.facebook.com/wa/manage/phone-numbers). Depois volte aqui e atualize a página.
        </p>
      ) : (
        <>
          <p className="mb-2 text-xs">Escolha um PIN de 6 números e anote: a Meta pode pedir de novo um dia.</p>
          <div className="flex gap-2">
            <input
              inputMode="numeric"
              maxLength={6}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
              placeholder="000000"
              aria-label="PIN de 6 números"
              className="w-28 rounded-lg border border-amber-200 bg-white px-3 py-2 text-sm tracking-widest outline-none focus:border-ink"
            />
            <button onClick={ativar} disabled={enviando || pin.length !== 6} className="flex-1 rounded-lg bg-accent px-3 py-2 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-60">
              {enviando ? "Ativando…" : "Ativar número"}
            </button>
          </div>
        </>
      )}
      {erro && <p className="mt-2 text-xs text-rose-700">{erro}</p>}
    </div>
  );
}
