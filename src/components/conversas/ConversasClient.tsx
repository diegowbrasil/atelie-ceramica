"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Download, Search, MessageCircle, Trash2, X } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Avatar } from "@/components/ui/Avatar";
import { Modal } from "@/components/ui/Modal";
import { cn } from "@/lib/utils";
import { TEMAS } from "@/lib/temasWhatsapp";
import { apagarConversa, apagarMensagens, marcarConversaLida, type ContatoConversa, type MensagemConversa } from "@/lib/actions/conversas";

// Conversas do número de avisos (2026-12-08, pedido do Diego): lista de
// pessoas, a conversa completa de cada uma (o que ela mandou e o que o
// número respondeu) e "Baixar planilha" filtrando por tema e/ou pessoa.

interface Props {
  mensagens: MensagemConversa[];
  contatos: ContatoConversa[];
  historicoCompleto: boolean;
  /** Telefone vindo de `?c=` — abre essa conversa ao entrar. */
  abrirInicial: string | null;
}

/** Ordem dos filtros de tema (o "menu" em si não é assunto de conversa). */
const ORDEM_TEMAS = ["encomenda", "turmas", "oficinas", "pacote", "lembrete", "acompanhamento", "endereco", "hanna", "outros"];

export function ConversasClient({ mensagens: iniciais, contatos, historicoCompleto, abrirInicial }: Props) {
  const [mensagens, setMensagens] = useState(iniciais);
  const [tema, setTema] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [aberto, setAberto] = useState<string | null>(null);

  useEffect(() => setMensagens(iniciais), [iniciais]);

  const contatoPorChave = useMemo(() => new Map(contatos.map((c) => [c.chave, c])), [contatos]);

  // Uma linha por pessoa, a conversa mais recente primeiro.
  const lista = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    const termoDigitos = termo.replace(/\D/g, "");
    const porChave = new Map<string, MensagemConversa[]>();
    for (const m of mensagens) porChave.set(m.chave, [...(porChave.get(m.chave) ?? []), m]);
    return [...porChave.entries()]
      .map(([k, msgs]) => {
        const c = contatoPorChave.get(k)!;
        return {
          contato: c,
          ultima: msgs[msgs.length - 1],
          naoLidas: msgs.filter((m) => m.direcao === "recebida" && !m.lida).length,
          temas: new Set(msgs.map((m) => m.tema)),
          textoTodo: msgs.map((m) => m.texto.toLowerCase()).join(" "),
        };
      })
      .filter((l) => !tema || l.temas.has(tema))
      .filter(
        (l) =>
          !termo ||
          (l.contato.nome ?? "").toLowerCase().includes(termo) ||
          (termoDigitos.length >= 3 && l.contato.telefone.includes(termoDigitos)) ||
          l.textoTodo.includes(termo)
      )
      .sort((a, b) => b.ultima.quando.localeCompare(a.ultima.quando));
  }, [mensagens, contatoPorChave, tema, busca]);

  const temasPresentes = useMemo(() => {
    const presentes = new Set(mensagens.map((m) => m.tema));
    return ORDEM_TEMAS.filter((t) => presentes.has(t));
  }, [mensagens]);

  const contatoAberto = aberto ? contatoPorChave.get(aberto) ?? null : null;
  const conversa = useMemo(() => (aberto ? mensagens.filter((m) => m.chave === aberto) : []), [mensagens, aberto]);

  // Abre no fim, nas mensagens mais recentes (igual ao WhatsApp).
  const fimRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const el = fimRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [aberto]);

  // Apagar (2026-12-08): toca nas mensagens pra escolher, ou apaga a
  // conversa inteira pelo lixinho do topo. Sempre com confirmação.
  const [selecionadas, setSelecionadas] = useState<Set<string>>(new Set());
  const [confirmar, setConfirmar] = useState<"mensagens" | "conversa" | null>(null);
  const [apagando, setApagando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  function alternarSelecao(id: string) {
    setSelecionadas((s) => {
      const nova = new Set(s);
      if (nova.has(id)) nova.delete(id);
      else nova.add(id);
      return nova;
    });
  }

  async function confirmarApagar() {
    if (!confirmar || !aberto) return;
    setApagando(true);
    setErro(null);
    const alvo = confirmar === "conversa" ? conversa : conversa.filter((m) => selecionadas.has(m.id));
    const r =
      confirmar === "conversa"
        ? await apagarConversa(aberto)
        : await apagarMensagens(
            alvo.filter((m) => m.direcao === "recebida").map((m) => m.id),
            alvo.filter((m) => m.direcao === "enviada").map((m) => m.id)
          );
    setApagando(false);
    if (!r.ok) {
      setErro(r.erro);
      return;
    }
    const ids = new Set(alvo.map((m) => m.id));
    setMensagens((ms) => ms.filter((m) => !ids.has(m.id)));
    setSelecionadas(new Set());
    if (confirmar === "conversa" || alvo.length === conversa.length) setAberto(null);
    setConfirmar(null);
  }

  async function abrir(k: string) {
    setSelecionadas(new Set());
    setAberto(k);
    const ids = mensagens.filter((m) => m.chave === k && m.direcao === "recebida" && !m.lida).map((m) => m.id);
    if (ids.length === 0) return;
    setMensagens((ms) => ms.map((m) => (ids.includes(m.id) ? { ...m, lida: true } : m)));
    await marcarConversaLida(ids);
  }

  useEffect(() => {
    if (abrirInicial && contatoPorChave.has(abrirInicial)) abrir(abrirInicial);
    // Só ao entrar na tela com o link.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abrirInicial]);

  /** Planilha (CSV que o Excel e o Google Planilhas abrem): respeita o tema
   *  escolhido e, com uma conversa aberta, só essa pessoa. */
  function baixarPlanilha() {
    const chaves = new Set(contatoAberto ? [contatoAberto.chave] : lista.map((l) => l.contato.chave));
    const linhas = mensagens.filter((m) => chaves.has(m.chave) && (!tema || m.tema === tema));
    // Texto que começa com = + - @ vira fórmula no Excel: um estranho podia
    // mandar "=HYPERLINK(...)" e isso rodar ao abrir a planilha. O apóstrofo
    // na frente faz o Excel mostrar como texto (teste de segurança 2026-12-08).
    const cel = (v: string) => {
      const seguro = /^[=+\-@\t\r]/.test(v) ? "'" + v : v;
      return `"${seguro.replace(/"/g, '""')}"`;
    };
    const csv = [
      ["Data", "Hora", "Nome", "Telefone", "Aluno", "Quem mandou", "Tema", "Mensagem"].map(cel).join(";"),
      ...linhas.map((m) => {
        const c = contatoPorChave.get(m.chave);
        return [m.data, m.hora, c?.nome ?? "", c?.telefoneFormatado ?? m.telefone, c?.ehAluno ? "Sim" : "Não", m.direcao === "recebida" ? "Pessoa" : "Atelier", TEMAS[m.tema] ?? m.tema, m.texto]
          .map(cel)
          .join(";");
      }),
    ].join("\r\n");
    const slug = (t: string | undefined) => t?.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const partes = ["conversas-whatsapp", slug(tema ? TEMAS[tema] : undefined), slug(contatoAberto?.nome?.split(" ")[0]), new Date().toISOString().slice(0, 10)].filter(Boolean);
    const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${partes.join("-")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="mx-auto max-w-5xl px-4 pb-24 pt-6 md:px-8 md:pb-10">
      <h1 className="mb-1 font-display text-2xl uppercase tracking-wide text-ink">Conversas</h1>
      <p className="mb-4 text-sm text-ink-soft">Tudo o que chega e sai pelo número de avisos do WhatsApp.</p>

      {!historicoCompleto && (
        <p className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          Por enquanto aparecem só as mensagens que as pessoas mandaram. As respostas do atelier passam a aparecer depois que o SQL de 08/12 for rodado no Supabase.
        </p>
      )}

      <div className="mb-3 flex flex-col gap-2 sm:flex-row">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Buscar por nome, telefone ou texto</span>
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-soft" aria-hidden="true" />
          <input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar por nome, telefone ou texto"
            className="w-full border border-line bg-white py-2.5 pl-9 pr-3 text-sm text-ink placeholder:text-ink-soft focus:border-ink-soft focus:outline-none"
          />
        </label>
        <button
          onClick={baixarPlanilha}
          disabled={mensagens.length === 0}
          className="flex shrink-0 items-center justify-center gap-2 border border-line bg-white px-4 py-2.5 text-sm font-medium text-ink hover:bg-cream disabled:opacity-50"
        >
          <Download size={16} aria-hidden="true" />
          {contatoAberto ? "Baixar planilha desta conversa" : "Baixar planilha"}
        </button>
      </div>

      {temasPresentes.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-1.5" role="group" aria-label="Filtrar por tema">
          {[null, ...temasPresentes].map((t) => (
            <button
              key={t ?? "todos"}
              onClick={() => setTema(t)}
              aria-pressed={tema === t}
              className={cn(
                "rounded-full border px-3 py-1.5 text-xs font-medium",
                tema === t ? "border-accent bg-accent text-white" : "border-line bg-white text-ink-soft hover:text-ink"
              )}
            >
              {t ? TEMAS[t] : "Todos"}
            </button>
          ))}
        </div>
      )}

      {mensagens.length === 0 ? (
        <Card className="flex flex-col items-center gap-2 p-8 text-center">
          <MessageCircle size={24} className="text-ink-soft" aria-hidden="true" />
          <p className="text-sm font-medium text-ink">Nenhuma conversa ainda</p>
          <p className="max-w-sm text-sm text-ink-soft">Quando alguém escrever pro número de avisos, a conversa aparece aqui, com as respostas automáticas do menu.</p>
        </Card>
      ) : (
        <div className="grid min-w-0 gap-3 md:grid-cols-[300px_minmax(0,1fr)]">
          {/* Lista de pessoas: no celular some quando uma conversa está aberta. */}
          <Card className={cn("overflow-hidden", contatoAberto && "hidden md:block")}>
            {lista.length === 0 ? (
              <p className="p-4 text-sm text-ink-soft">Nenhuma conversa com esse filtro.</p>
            ) : (
              <ul className="divide-y divide-line md:max-h-[70vh] md:overflow-y-auto">
                {lista.map(({ contato, ultima, naoLidas }) => (
                  <li key={contato.chave}>
                    <button
                      onClick={() => abrir(contato.chave)}
                      className={cn("flex w-full items-start gap-3 rounded-none p-3 text-left hover:bg-cream", aberto === contato.chave && "bg-cream")}
                    >
                      <Avatar nome={contato.nome ?? contato.telefoneFormatado} size={36} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-2">
                          <span className={cn("truncate text-sm text-ink", naoLidas > 0 ? "font-semibold" : "font-medium")}>{contato.nome ?? contato.telefoneFormatado}</span>
                          <span className="shrink-0 text-xs text-ink-soft">{ultima.data.slice(0, 5)}</span>
                        </span>
                        <span className="mt-0.5 flex items-center gap-2">
                          <span className="min-w-0 flex-1 truncate text-xs text-ink-soft">
                            {ultima.direcao === "enviada" ? "Atelier: " : ""}
                            {ultima.texto.split("\n")[0]}
                          </span>
                          {naoLidas > 0 && (
                            <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-accent px-1.5 text-xs font-semibold text-white">{naoLidas}</span>
                          )}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {contatoAberto ? (
            <Card className="flex min-w-0 flex-col overflow-hidden">
              <div className="flex items-center gap-3 border-b border-line p-3">
                <button
                  onClick={() => {
                    setSelecionadas(new Set());
                    setAberto(null);
                  }}
                  className="p-1 text-ink-soft hover:text-ink md:hidden"
                  aria-label="Voltar pra lista"
                >
                  <ArrowLeft size={18} />
                </button>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-ink">{contatoAberto.nome ?? contatoAberto.telefoneFormatado}</span>
                  <span className="block text-xs text-ink-soft">
                    {contatoAberto.telefoneFormatado}
                    {contatoAberto.ehAluno ? " · aluno(a)" : ""}
                  </span>
                </span>
                <a
                  href={`https://wa.me/${contatoAberto.telefone}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="shrink-0 text-xs font-medium text-accent hover:underline"
                >
                  Responder pelo seu WhatsApp
                </a>
                <button
                  onClick={() => setConfirmar("conversa")}
                  className="shrink-0 p-1.5 text-ink-soft hover:text-rose-600"
                  aria-label="Apagar conversa inteira"
                  title="Apagar conversa inteira"
                >
                  <Trash2 size={17} />
                </button>
              </div>
              {selecionadas.size > 0 ? (
                <div className="flex items-center gap-2 border-b border-line bg-white px-3 py-2">
                  <button onClick={() => setSelecionadas(new Set())} className="p-1 text-ink-soft hover:text-ink" aria-label="Cancelar seleção">
                    <X size={16} />
                  </button>
                  <span className="flex-1 text-sm text-ink">
                    {selecionadas.size} {selecionadas.size === 1 ? "mensagem selecionada" : "mensagens selecionadas"}
                  </span>
                  <button
                    onClick={() => setConfirmar("mensagens")}
                    className="flex items-center gap-1.5 bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
                  >
                    <Trash2 size={14} aria-hidden="true" />
                    Apagar
                  </button>
                </div>
              ) : (
                <p className="border-b border-line px-3 py-1.5 text-[11px] text-ink-soft">Toque numa mensagem pra selecionar e apagar.</p>
              )}
              <ol ref={fimRef} className="flex flex-col gap-2 bg-cream/60 p-3 md:max-h-[62vh] md:overflow-y-auto">
                {conversa.map((m, i) => {
                  const novoDia = i === 0 || conversa[i - 1].data !== m.data;
                  const foraDoFiltro = !!tema && m.tema !== tema;
                  return (
                    <li key={m.id} className="flex flex-col">
                      {novoDia && <span className="my-1 self-center rounded-full bg-white px-2.5 py-0.5 text-xs text-ink-soft">{m.data}</span>}
                      <button
                        type="button"
                        onClick={() => alternarSelecao(m.id)}
                        aria-pressed={selecionadas.has(m.id)}
                        className={cn(
                          "max-w-[85%] rounded-2xl px-3 py-2 text-left text-sm text-ink transition-shadow",
                          m.direcao === "recebida" ? "self-start border border-line bg-white" : "self-end bg-accent-soft",
                          foraDoFiltro && !selecionadas.has(m.id) && "opacity-60",
                          selecionadas.has(m.id) && "ring-2 ring-rose-500 ring-offset-1"
                        )}
                      >
                        <span className="block whitespace-pre-wrap break-words">{m.texto}</span>
                        <span className="mt-1 block text-right text-[11px] text-ink-soft">
                          {TEMAS[m.tema] && m.tema !== "outros" && m.tema !== "menu" ? `${TEMAS[m.tema]} · ` : ""}
                          {m.hora}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </Card>
          ) : (
            <Card className="hidden items-center justify-center p-8 text-sm text-ink-soft md:flex">Escolha uma conversa pra ver as mensagens.</Card>
          )}
        </div>
      )}

      {confirmar && contatoAberto && (
        <Modal onClose={() => !apagando && setConfirmar(null)}>
          <h2 className="text-base font-semibold text-ink">
            {confirmar === "conversa"
              ? `Apagar a conversa com ${contatoAberto.nome ?? contatoAberto.telefoneFormatado}?`
              : selecionadas.size === 1
                ? "Apagar esta mensagem?"
                : `Apagar ${selecionadas.size} mensagens?`}
          </h2>
          <p className="mt-2 text-sm text-ink-soft">
            {confirmar === "conversa" ? "Todas as mensagens dessa pessoa somem daqui e da planilha." : "Somem daqui e da planilha."} Isso não apaga nada no
            WhatsApp da pessoa, e não dá pra desfazer.
          </p>
          {erro && <p className="mt-3 text-sm text-rose-700">{erro}</p>}
          <div className="mt-5 flex justify-end gap-2">
            <button
              onClick={() => {
                setErro(null);
                setConfirmar(null);
              }}
              disabled={apagando}
              className="border border-line bg-white px-4 py-2 text-sm font-medium text-ink hover:bg-cream disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              onClick={confirmarApagar}
              disabled={apagando}
              className="bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
            >
              {apagando ? "Apagando…" : "Apagar"}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
