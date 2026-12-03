"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Modal } from "@/components/ui/Modal";
import { StatCard } from "@/components/ui/StatCard";
import { Avatar } from "@/components/ui/Avatar";
import { corOficina, type CorIdentidade } from "@/lib/oficinas";
import { ModalOficina, type DadosOficina } from "@/components/oficinas/ModalOficina";
import { ModalLembreteOficina } from "@/components/oficinas/ModalLembreteOficina";
import {
  cadastrarParticipante as cadastrarParticipanteReal,
  editarParticipante as editarParticipanteReal,
  removerParticipante as removerParticipanteReal,
  confirmarParticipante as confirmarParticipanteReal,
  recusarParticipante as recusarParticipanteReal,
  editarOficina,
  type OficinaReal,
  type ParticipanteReal,
} from "@/lib/actions/oficinas";
import type { StatusPecas } from "@/types/database";
import { ChevronLeft, CalendarDays, Clock, CreditCard, Users, Check, Plus, X } from "lucide-react";

const PILL_COR: Record<CorIdentidade, string> = {
  sienna: "bg-sienna/15 text-sienna", ardosia: "bg-ardosia/15 text-ardosia", musgo: "bg-musgo/15 text-musgo", cafe: "bg-cafe/15 text-cafe",
};

const ETAPAS_PECAS: { id: StatusPecas; label: string }[] = [
  { id: "secagem", label: "Em secagem" },
  { id: "biscoitadas", label: "Peças biscoitadas" },
  { id: "esmaltadas", label: "Peças esmaltadas" },
  { id: "prontas", label: "Prontas para retirada" },
];

// Referência de comportamento: demo/AtelieDemo.jsx (OficinaDetalhe). Ligado
// aos dados reais (2026-09-24) — cadastrar/editar/remover participante
// agora depende de saber se a vaga já tem uma linha real em
// `oficina_participantes` (`_id`, só presente em vaga ocupada) pra decidir
// entre `cadastrarParticipante` (INSERT) e `editarParticipante` (UPDATE).
export function OficinaDetalheClient({ oficinaInicial }: { oficinaInicial: OficinaReal }) {
  const router = useRouter();
  const [oficina, setOficina] = useState<OficinaReal>(oficinaInicial);
  const [modalNumero, setModalNumero] = useState<number | null>(null);
  const [modalEditar, setModalEditar] = useState(false);
  const [modalLembrete, setModalLembrete] = useState(false);
  const [verComoAluno, setVerComoAluno] = useState(false);
  const [pendente, setPendente] = useState(false);
  const [erroEditar, setErroEditar] = useState<string | null>(null);

  // Editar não muda a rota (id continua o mesmo) — mesmo padrão de resync
  // de AlunoDetalheClient.
  useEffect(() => setOficina(oficinaInicial), [oficinaInicial]);

  async function atualizarStatusPecas(status: StatusPecas) {
    setOficina((o) => ({ ...o, statusPecas: status }));
    await editarOficina(oficina.id, { statusPecas: status });
    router.refresh();
  }

  async function salvarEdicaoOficina(dados: DadosOficina) {
    setPendente(true);
    setErroEditar(null);
    try {
      await editarOficina(oficina.id, dados);
      setModalEditar(false);
      router.refresh();
    } catch (e) {
      setErroEditar(e instanceof Error ? e.message : "Falha ao editar oficina.");
    } finally {
      setPendente(false);
    }
  }

  async function salvarParticipante(numero: number, dados: { nome: string; telefone: string | null; tipo: "individual" | "dupla"; duplaCom: string | null; pagamento: "pendente" | "pago" }) {
    const atual = oficina.participantes.find((p) => p.numero === numero);
    setPendente(true);
    try {
      if (atual?._id) {
        await editarParticipanteReal(atual._id, oficina.id, dados);
      } else {
        await cadastrarParticipanteReal(oficina.id, dados);
      }
      setModalNumero(null);
      router.refresh();
    } finally {
      setPendente(false);
    }
  }
  async function removerParticipante(numero: number) {
    const atual = oficina.participantes.find((p) => p.numero === numero);
    if (!atual?._id) return;
    setPendente(true);
    try {
      await removerParticipanteReal(atual._id, oficina.id);
      setModalNumero(null);
      router.refresh();
    } finally {
      setPendente(false);
    }
  }
  async function confirmarInscricao(id: string) {
    setPendente(true);
    try {
      await confirmarParticipanteReal(id, oficina.id);
      router.refresh();
    } finally {
      setPendente(false);
    }
  }
  async function recusarInscricao(id: string) {
    setPendente(true);
    try {
      await recusarParticipanteReal(id, oficina.id);
      router.refresh();
    } finally {
      setPendente(false);
    }
  }

  const preenchidos = oficina.participantes.filter((p) => p.nome);
  const pagos = preenchidos.filter((p) => p.pagamento === "pago").length;
  const pendentes = preenchidos.filter((p) => p.pagamento === "pendente").length;
  const duplas = preenchidos.filter((p) => p.tipo === "dupla").length;
  // Sem repetir nome: várias vagas "Vaga vendida" (vendidas fora do app)
  // virariam opções iguais, com a mesma key no <option>.
  const opcoesDupla = [...new Set(preenchidos.filter((p) => p.tipo !== "dupla").map((p) => p.nome!))];
  const idxAtual = ETAPAS_PECAS.findIndex((e) => e.id === oficina.statusPecas);

  return (
    <div className="mx-auto max-w-6xl px-4 pb-24 pt-6 md:px-8 md:pb-10">
      <button onClick={() => router.push("/oficinas")} className="mb-4 flex items-center gap-1 text-sm font-medium text-ink-soft hover:text-ink">
        <ChevronLeft size={16} />
        Voltar para oficinas
      </button>

      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-display text-2xl uppercase tracking-wide text-ink">{oficina.nome}</h1>
            <Badge tone="success">{oficina.status}</Badge>
            <span className={"inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium " + PILL_COR[corOficina(oficina.id)]}>Oficina</span>
          </div>
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-ink-soft">
            <span className="flex items-center gap-1.5"><CalendarDays size={14} />{oficina.data}</span>
            <span className="flex items-center gap-1.5"><Clock size={14} />{oficina.hora}</span>
            {oficina.valor != null && <span className="flex items-center gap-1.5"><CreditCard size={14} />R$ {oficina.valor} por pessoa</span>}
            <span className="flex items-center gap-1.5"><Users size={14} />{oficina.vagas} vagas</span>
          </div>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:flex-nowrap">
          <button
            type="button"
            role="checkbox"
            aria-checked={verComoAluno}
            onClick={() => setVerComoAluno((v) => !v)}
            className="flex items-center gap-1.5 rounded-xl border border-line bg-white px-3 py-2.5 text-xs font-medium text-ink-soft"
          >
            <span className={"flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-sm border " + (verComoAluno ? "border-accent bg-accent text-white" : "border-ink-soft")}>
              {verComoAluno && <Check size={10} strokeWidth={3} />}
            </span>
            Ver como aluno
          </button>
          <button onClick={() => { setErroEditar(null); setModalEditar(true); }} className="flex items-center gap-1.5 rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-medium text-ink hover:bg-cream">
            Editar oficina
          </button>
          <button onClick={() => setModalLembrete(true)} className="flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2.5 text-sm font-medium text-white hover:bg-accent-hover">Enviar lembrete</button>
        </div>
      </div>

      <Card className="mb-5 p-4">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-ink">Status das peças</h3>
          {verComoAluno && <Badge tone="info">Visualização do aluno</Badge>}
        </div>
        <div className="flex flex-wrap gap-2">
          {ETAPAS_PECAS.map((e, i) => {
            const concluida = i <= idxAtual;
            const atual = i === idxAtual;
            return (
              <button
                key={e.id}
                disabled={verComoAluno}
                onClick={() => !verComoAluno && atualizarStatusPecas(e.id)}
                className={
                  "min-w-[140px] flex-1 rounded-xl border px-3 py-3 text-left text-xs font-medium transition-all " +
                  (atual ? "border-accent bg-accent-soft text-accent" : concluida ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-line bg-cream text-ink-soft") +
                  (verComoAluno ? " cursor-default" : " cursor-pointer hover:border-ink-soft")
                }
              >
                <div
                  className="mb-1 flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold text-white"
                  style={{ background: atual ? "#C2410C" : concluida ? "#059669" : "#DEDAD1" }}
                >
                  {concluida && !atual ? <Check size={12} /> : i + 1}
                </div>
                {e.label}
              </button>
            );
          })}
        </div>
        {verComoAluno && <p className="mt-2 text-xs text-ink-soft">O aluno só visualiza — apenas o administrador altera o status.</p>}
      </Card>

      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard icon={Users} label="Participantes" value={`${preenchidos.length} / ${oficina.vagas}`} sub="inscritos" />
        <StatCard icon={Check} label="Pagos" value={pagos} sub="confirmados" />
        <StatCard icon={Clock} label="Pendentes" value={pendentes} sub="aguardando" />
        <StatCard icon={Users} label="Duplas" value={duplas} sub="participantes em dupla" />
      </div>

      <div className="mb-5 grid gap-4 lg:grid-cols-3">
        <Card className="p-4">
          <h3 className="mb-2 text-sm font-semibold text-ink">Sobre a oficina</h3>
          <p className="text-sm text-ink-soft">{oficina.descricao || "Sem descrição."}</p>
        </Card>
        <Card className="p-4">
          <h3 className="mb-2 text-sm font-semibold text-ink">Receita da oficina</h3>
          {oficina.receita.length === 0 ? (
            <p className="text-sm text-ink-soft">Sem receita cadastrada.</p>
          ) : (
            <ul className="space-y-1.5 text-sm">
              {oficina.receita.map((r) => (
                <li key={r.item} className="flex items-center justify-between">
                  <span className="text-ink">{r.item}</span>
                  <span className="text-ink-soft">{r.peso}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="p-4">
          <h3 className="mb-2 text-sm font-semibold text-ink">Observações</h3>
          <p className="text-sm text-ink">{oficina.observacoes || "Nenhuma observação registrada."}</p>
        </Card>
      </div>

      <h3 className="mb-3 text-sm font-semibold text-ink">Participantes ({oficina.vagas} vagas)</h3>
      <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white">
        {oficina.participantes.map((p) =>
          p.nome ? (
            <div
              key={p.numero}
              role="button"
              tabIndex={0}
              onClick={() => setModalNumero(p.numero)}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") setModalNumero(p.numero); }}
              className="flex w-full min-w-0 cursor-pointer items-center gap-3 p-3 text-left hover:bg-cream"
            >
              <Avatar nome={p.nome} size={40} />
              <div className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-ink">{p.nome}</span>
                <span className="text-xs text-ink-soft">{p.tipo === "dupla" ? (p.duplaCom ? `Dupla com ${p.duplaCom}` : "Dupla") : "Individual"}</span>
              </div>
              {p.confirmado === false ? (
                <div className="flex shrink-0 items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                  <Badge tone="warning">Aguardando confirmação</Badge>
                  <button
                    disabled={pendente}
                    onClick={() => p._id && recusarInscricao(p._id)}
                    title="Recusar inscrição"
                    className="rounded-lg border border-line p-1.5 text-ink-soft hover:bg-rose-50 hover:text-rose-600 disabled:opacity-60"
                  >
                    <X size={14} />
                  </button>
                  <button
                    disabled={pendente}
                    onClick={() => p._id && confirmarInscricao(p._id)}
                    className="rounded-lg bg-accent px-2.5 py-1.5 text-xs font-medium text-white hover:bg-accent-hover disabled:opacity-60"
                  >
                    Confirmar
                  </button>
                </div>
              ) : (
                <Badge tone={p.pagamento === "pago" ? "success" : "warning"}>{p.pagamento === "pago" ? "Pago" : "Pendente"}</Badge>
              )}
            </div>
          ) : (
            <button key={p.numero} onClick={() => setModalNumero(p.numero)} className="flex w-full items-center gap-3 p-3 text-left hover:bg-cream">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-dashed border-ink-soft text-ink-soft">
                <Plus size={16} />
              </span>
              <span className="min-w-0 flex-1 text-sm text-ink-soft">Vaga {p.numero} disponível</span>
              <span className="shrink-0 rounded-lg border border-ink-soft px-2 py-1 text-xs font-medium text-ink">Cadastrar participante</span>
            </button>
          )
        )}
      </div>

      <div className="mt-4 flex items-center gap-2 rounded-xl bg-cream px-3 py-2.5 text-sm text-ink-soft">
        Os lembretes serão enviados via WhatsApp um dia antes da oficina.
      </div>

      {modalLembrete && <ModalLembreteOficina oficina={oficina} onClose={() => setModalLembrete(false)} />}

      {modalNumero !== null && (
        <ModalCadastrarParticipante
          numero={modalNumero}
          participante={oficina.participantes.find((p) => p.numero === modalNumero)?.nome ? oficina.participantes.find((p) => p.numero === modalNumero)! : null}
          opcoesDupla={opcoesDupla}
          pendente={pendente}
          onClose={() => setModalNumero(null)}
          onSalvar={(dados) => salvarParticipante(modalNumero, dados)}
          onRemover={() => removerParticipante(modalNumero)}
        />
      )}

      {modalEditar && (
        <ModalOficina
          oficina={oficina}
          pendente={pendente}
          erro={erroEditar}
          onClose={() => setModalEditar(false)}
          onSalvar={salvarEdicaoOficina}
        />
      )}
    </div>
  );
}

function ModalCadastrarParticipante({
  numero, participante, opcoesDupla, pendente, onClose, onSalvar, onRemover,
}: {
  numero: number;
  participante: ParticipanteReal | null;
  opcoesDupla: string[];
  pendente: boolean;
  onClose: () => void;
  onSalvar: (dados: { nome: string; telefone: string | null; tipo: "individual" | "dupla"; duplaCom: string | null; pagamento: "pendente" | "pago" }) => void;
  onRemover: () => void;
}) {
  const editando = !!participante;
  const [nome, setNome] = useState(participante?.nome ?? "");
  const [telefone, setTelefone] = useState(participante?.telefone ?? "");
  const [tipo, setTipo] = useState<"individual" | "dupla">(participante?.tipo ?? "individual");
  const [duplaCom, setDuplaCom] = useState(participante?.duplaCom ?? "");
  const [pagamento, setPagamento] = useState<"pendente" | "pago">(participante?.pagamento ?? "pendente");
  const [confirmandoRemocao, setConfirmandoRemocao] = useState(false);

  if (confirmandoRemocao) {
    return (
      <Modal onClose={onClose}>
        <h3 className="mb-1 text-base font-semibold text-ink">Remover {participante?.nome}?</h3>
        <p className="mb-4 text-sm text-ink-soft">A vaga {numero} volta a ficar disponível. Essa ação não pode ser desfeita.</p>
        <div className="flex gap-2">
          <button type="button" onClick={() => setConfirmandoRemocao(false)} disabled={pendente} className="flex-1 rounded-xl border border-line py-2.5 text-sm font-medium text-ink disabled:opacity-60">
            Voltar
          </button>
          <button type="button" onClick={onRemover} disabled={pendente} className="flex-1 rounded-xl bg-rose-600 py-2.5 text-sm font-medium text-white hover:bg-rose-700 disabled:opacity-60">
            {pendente ? "Removendo…" : "Remover"}
          </button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal onClose={onClose}>
      <h3 className="mb-3 text-base font-semibold text-ink">{editando ? `Editar participante — vaga ${numero}` : `Cadastrar participante — vaga ${numero}`}</h3>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!nome.trim()) return;
          onSalvar({ nome: nome.trim(), telefone: telefone.trim() || null, tipo, duplaCom: tipo === "dupla" ? duplaCom || null : null, pagamento });
        }}
      >
        <label className="mb-1 block text-xs font-medium text-ink-soft">Nome</label>
        <input autoFocus value={nome} onChange={(e) => setNome(e.target.value)} className="mb-3 w-full rounded-lg border border-line px-3 py-2.5 text-sm outline-none focus:border-ink" placeholder="Nome do participante" />

        <label className="mb-1 block text-xs font-medium text-ink-soft">Telefone (opcional, pro lembrete no WhatsApp)</label>
        <input type="tel" value={telefone} onChange={(e) => setTelefone(e.target.value)} className="mb-3 w-full rounded-lg border border-line px-3 py-2.5 text-sm outline-none focus:border-ink" placeholder="(14) 99999-9999" />

        <label className="mb-1 block text-xs font-medium text-ink-soft">Tipo</label>
        <div className="mb-3 flex gap-2">
          {(["individual", "dupla"] as const).map((t) => (
            <button type="button" key={t} onClick={() => setTipo(t)} className={"flex-1 rounded-lg border px-3 py-2 text-sm font-medium capitalize " + (tipo === t ? "border-ink bg-cream-soft text-ink" : "border-line text-ink-soft")}>
              {t}
            </button>
          ))}
        </div>

        {tipo === "dupla" && opcoesDupla.length > 0 && (
          <div className="mb-3">
            <label className="mb-1 block text-xs font-medium text-ink-soft">Dupla com (opcional)</label>
            <select value={duplaCom ?? ""} onChange={(e) => setDuplaCom(e.target.value)} className="w-full rounded-lg border border-line px-3 py-2.5 text-sm outline-none focus:border-ink">
              <option value="">Selecionar...</option>
              {opcoesDupla.map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
          </div>
        )}

        <label className="mb-1 block text-xs font-medium text-ink-soft">Pagamento</label>
        <div className="mb-4 flex gap-2">
          {([["pendente", "Pendente"], ["pago", "Pago"]] as const).map(([id, label]) => (
            <button type="button" key={id} onClick={() => setPagamento(id)} className={"flex-1 rounded-lg border px-3 py-2 text-sm font-medium " + (pagamento === id ? "border-ink bg-cream-soft text-ink" : "border-line text-ink-soft")}>
              {label}
            </button>
          ))}
        </div>

        <div className="flex gap-2">
          <button type="button" onClick={onClose} className="flex-1 rounded-xl border border-line py-2.5 text-sm font-medium text-ink">
            Cancelar
          </button>
          <button type="submit" disabled={pendente} className="flex-1 rounded-xl bg-accent py-2.5 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-60">
            {pendente ? "Salvando…" : editando ? "Salvar" : "Cadastrar"}
          </button>
        </div>
        {editando && (
          <button type="button" disabled={pendente} onClick={() => setConfirmandoRemocao(true)} className="mt-2 w-full rounded-xl border border-rose-200 py-2.5 text-sm font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-60">
            Remover participante
          </button>
        )}
      </form>
    </Modal>
  );
}
