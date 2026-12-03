"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Badge } from "@/components/ui/Badge";
import { Modal } from "@/components/ui/Modal";
import { Toggle } from "@/components/ui/Toggle";
import { Avatar } from "@/components/ui/Avatar";
import { ProgressRing } from "@/components/ui/ProgressRing";
import { GripVertical, Plus } from "lucide-react";
import { TURMAS_DIAS, corTurma, type CorIdentidade } from "@/lib/turmasDias";
import { FundoArgilaParallax } from "@/components/ui/FundoArgilaParallax";
import { ModalResumoPacote } from "@/components/ModalResumoPacote";
import { cadastrarAluno, toggleStatusAula, marcarPresenca, moverAluno, type VagaReal } from "@/lib/actions/turmas";
import { OPCOES_PACOTE } from "@/lib/pacotes";

// Referência de comportamento: demo/AtelieDemo.jsx (Turmas). Ligado aos
// dados reais (2026-09-24) — trocar de dia/turma agora navega pra outra
// rota (cada slug busca seu próprio roster no servidor) em vez de trocar
// state local; mutações chamam Server Actions de verdade e re-sincronizam
// via `router.refresh()`. Arrastar-e-soltar continua fora de escopo desta
// rodada (mesma nota de sempre) — mover aluno usa o modal de 2 passos.

const PILL_ATIVA: Record<CorIdentidade, string> = {
  sienna: "bg-sienna text-white", ardosia: "bg-ardosia text-white", musgo: "bg-musgo text-white", cafe: "bg-cafe text-white", ocre: "bg-ocre text-white",
};
const PILL_INATIVA: Record<CorIdentidade, string> = {
  sienna: "bg-sienna/15 text-sienna", ardosia: "bg-ardosia/15 text-ardosia", musgo: "bg-musgo/15 text-musgo", cafe: "bg-cafe/15 text-cafe", ocre: "bg-ocre/15 text-ocre",
};
const BORDA_CARD: Record<CorIdentidade, string> = {
  sienna: "border-sienna/60", ardosia: "border-ardosia/60", musgo: "border-musgo/60", cafe: "border-cafe/60", ocre: "border-ocre/60",
};
const PONTO_COR: Record<CorIdentidade, string> = {
  sienna: "bg-sienna", ardosia: "bg-ardosia", musgo: "bg-musgo", cafe: "bg-cafe", ocre: "bg-ocre",
};
const ANEL_COR: Record<CorIdentidade, string> = {
  sienna: "rgb(var(--sienna))", ardosia: "rgb(var(--ardosia))", musgo: "rgb(var(--musgo))", cafe: "rgb(var(--cafe))", ocre: "rgb(var(--ocre))",
};
const ANEL_TRACK: Record<CorIdentidade, string> = {
  sienna: "rgb(var(--sienna) / 0.18)", ardosia: "rgb(var(--ardosia) / 0.18)", musgo: "rgb(var(--musgo) / 0.18)", cafe: "rgb(var(--cafe) / 0.18)", ocre: "rgb(var(--ocre) / 0.18)",
};

interface Props {
  slugAtual: string;
  diaAtivo: string;
  turmaRealId: string;
  capacidade: number;
  turmasReais: Record<string, string>; // slug -> uuid, todas as 4
  vagasIniciais: VagaReal[];
  /** Aula mostrada (YYYY-MM-DD) — pode ser de uma semana anterior. */
  dataAula: string;
  dataDestaSemana: string;
}

function ddmm(iso: string) {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}

/** As últimas 5 aulas desse dia da semana, da mais recente pra trás. */
function ultimasAulas(dataDestaSemana: string): string[] {
  return Array.from({ length: 5 }, (_, i) => {
    const d = new Date(`${dataDestaSemana}T12:00:00`);
    d.setDate(d.getDate() - 7 * i);
    return d.toISOString().slice(0, 10);
  });
}

export function TurmaDetalheClient({ slugAtual, diaAtivo, turmaRealId, capacidade, turmasReais, vagasIniciais, dataAula, dataDestaSemana }: Props) {
  const router = useRouter();
  const [vagas, setVagas] = useState<VagaReal[]>(vagasIniciais);
  const [modalVaga, setModalVaga] = useState<number | null>(null);
  const [modalMover, setModalMover] = useState<VagaReal | null>(null);
  const [pendente, setPendente] = useState(false);
  const [pacoteFechou, setPacoteFechou] = useState<{ alunoId: string; nome: string } | null>(null);

  const diaInfo = TURMAS_DIAS.find((d) => d.id === diaAtivo) ?? TURMAS_DIAS[1];
  const turmaInfo = diaInfo.turmas.find((t) => t.id === slugAtual) ?? diaInfo.turmas[0];
  const cor = corTurma(turmaInfo.id);
  const corDiaAtivo = diaInfo.turmas[0] ? corTurma(diaInfo.turmas[0].id) : null;
  const ocupadas = vagas.filter((v) => v.nome).length;

  async function handleCadastrar(dados: { nome: string; total: number }) {
    setPendente(true);
    try {
      await cadastrarAluno(turmaRealId, dados);
      setModalVaga(null);
      router.refresh();
    } finally {
      setPendente(false);
    }
  }
  async function handleToggleStatusAula(v: VagaReal) {
    if (!v.alunoId) return;
    setVagas((vs) => vs.map((x) => (x.numero === v.numero ? { ...x, statusAula: x.statusAula === "confirmado" ? "ausente" : "confirmado" } : x)));
    await toggleStatusAula(turmaRealId, diaAtivo, v.alunoId, dataAula);
    router.refresh();
  }
  async function handleMarcarPresenca(v: VagaReal) {
    if (!v.alunoId || !v.pacoteId) return;
    setVagas((vs) =>
      vs.map((x) => {
        if (x.numero !== v.numero) return x;
        if (x.presente) return { ...x, presente: false, aula: Math.max(x.aula - 1, 0) };
        return { ...x, presente: true, aula: Math.min(x.aula + 1, x.total) };
      })
    );
    await marcarPresenca(turmaRealId, diaAtivo, v.alunoId, v.pacoteId, dataAula);
    router.refresh();
    // Essa presença fechou o pacote: oferece mandar o resumo + Pix pra
    // renovar (2026-10-08). Desmarcar nunca abre.
    if (!v.presente && v.aula + 1 === v.total) setPacoteFechou({ alunoId: v.alunoId, nome: v.nome ?? "" });
  }
  async function handleMover(destinoSlug: string, tipo: "fixa" | "provisoria") {
    if (!modalMover?.matriculaId || !modalMover.alunoId) return;
    const destinoId = turmasReais[destinoSlug];
    if (!destinoId) return;
    setPendente(true);
    try {
      await moverAluno(modalMover.matriculaId, modalMover.alunoId, modalMover.pacoteId ?? null, turmaRealId, destinoId, tipo);
      setModalMover(null);
      router.refresh();
    } finally {
      setPendente(false);
    }
  }

  return (
    <div className="relative">
      <FundoArgilaParallax cor={corDiaAtivo} />
      <div className="relative mx-auto max-w-6xl px-4 pb-24 pt-6 md:px-8 md:pb-10">
      <h1 className="mb-5 text-center font-display text-2xl uppercase tracking-wide text-ink">Turmas</h1>

      <div className="relative mb-3 flex w-full gap-1.5">
        {TURMAS_DIAS.map((d) => {
          const ativo = diaAtivo === d.id;
          const corDia = d.turmas[0] ? corTurma(d.turmas[0].id) : null;
          const classe =
            "min-w-0 flex-1 rounded-full px-1.5 py-1.5 text-center text-xs font-medium " +
            (ativo ? PILL_ATIVA[corDia ?? "sienna"] : d.disponivel ? PILL_INATIVA[corDia ?? "sienna"] : "bg-cream-soft text-ink-soft/50");
          if (!d.disponivel) return <span key={d.id} className={classe}>{d.label}</span>;
          return (
            <Link key={d.id} href={`/turmas/${d.turmas[0].id}`} className={classe}>
              {d.label}
            </Link>
          );
        })}
      </div>

      {diaInfo.turmas.length > 1 && (
        <div className="mb-5 flex gap-2">
          {diaInfo.turmas.map((t) => {
            const corPill = corTurma(t.id);
            const ativa = slugAtual === t.id;
            return (
              <Link key={t.id} href={`/turmas/${t.id}`} className={"rounded-full px-3 py-1.5 text-xs font-medium " + (ativa ? PILL_ATIVA[corPill] : PILL_INATIVA[corPill])}>
                {t.hora}
              </Link>
            );
          })}
        </div>
      )}
      {diaInfo.turmas.length <= 1 && <div className="mb-5" />}

      <div className="grid gap-5 lg:grid-cols-[1fr_300px]">
        <div className="min-w-0">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-white px-4 py-3">
            <div>
              <div className="text-sm font-semibold text-ink">{turmaInfo.dia} · {ddmm(dataAula)} · {turmaInfo.hora}</div>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <Badge tone="success">{ocupadas}/{capacidade} alunos</Badge>
                <span className={"inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium " + PILL_ATIVA[cor]}>
                  {turmaInfo.dia.split("-")[0]}
                </span>
              </div>
            </div>
          </div>

          {/* Presença atrasada (2026-12-03): escolher a aula de uma semana
              anterior grava a data certa — o resumo do pacote lista esses dias. */}
          <div className="mb-3 flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs font-medium text-ink-soft">Aula de:</span>
            {ultimasAulas(dataDestaSemana).map((d, i) => {
              const ativa = d === dataAula;
              return (
                <Link
                  key={d}
                  href={i === 0 ? `/turmas/${slugAtual}` : `/turmas/${slugAtual}?data=${d}`}
                  className={"rounded-full px-2.5 py-1 text-xs font-medium " + (ativa ? PILL_ATIVA[cor] : "border border-line bg-white text-ink-soft hover:text-ink")}
                >
                  {i === 0 ? `Esta semana · ${ddmm(d)}` : ddmm(d)}
                </Link>
              );
            })}
          </div>
          {dataAula !== dataDestaSemana && (
            <p className="mb-3 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">
              Você está marcando a aula de {ddmm(dataAula)}, de uma semana anterior. As presenças vão com essa data.
            </p>
          )}

          <div className={"divide-y divide-line overflow-hidden rounded-2xl border-2 bg-white " + BORDA_CARD[cor]}>
            {vagas.map((v) =>
              v.nome ? (
                <div key={v.numero} className="flex w-full min-w-0 items-center gap-2 p-3">
                  <Link href={`/alunos/${v.alunoId}`} className="flex min-w-0 flex-1 items-center gap-2">
                    <Avatar nome={v.nome} size={40} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <button
                          onClick={(e) => { e.preventDefault(); e.stopPropagation(); handleToggleStatusAula(v); }}
                          title={v.statusAula === "confirmado" ? "Confirmado p/ próxima aula — toque p/ marcar ausente" : "Ausente na próxima aula — toque p/ confirmar"}
                          className={"h-2.5 w-2.5 shrink-0 rounded-full " + (v.statusAula === "confirmado" ? "bg-emerald-500" : "bg-rose-500")}
                        />
                        <span className="truncate text-sm font-medium text-ink">{v.nome}</span>
                        {v.status !== "confirmado" && (
                          <Badge tone={v.status === "ultima" ? "danger" : "warning"}>{v.status === "ultima" ? "Renovar" : "Pendente"}</Badge>
                        )}
                      </div>
                    </div>
                  </Link>
                  <button
                    onClick={() => setModalMover(v)}
                    title={`Mover ${v.nome} para outra turma`}
                    className="shrink-0 rounded-full p-1.5 text-ink-soft hover:bg-cream"
                  >
                    <GripVertical size={15} />
                  </button>
                  <div className="relative shrink-0">
                    <ProgressRing percentual={(v.aula / v.total) * 100} size={40} stroke={5} color={ANEL_COR[cor]} trackColor={ANEL_TRACK[cor]} />
                    <span className="absolute inset-0 flex items-center justify-center text-[10px] font-semibold" style={{ color: ANEL_COR[cor] }}>
                      {v.aula}/{v.total}
                    </span>
                  </div>
                  <Toggle checked={v.presente} onChange={() => handleMarcarPresenca(v)} title={v.presente ? "Presente — toque para desfazer" : "Marcar presença"} />
                </div>
              ) : (
                <button key={v.numero} onClick={() => setModalVaga(v.numero)} className="flex w-full items-center gap-3 p-3 text-left hover:bg-cream">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-dashed border-ink-soft text-ink-soft">
                    <Plus size={16} />
                  </span>
                  <span className="min-w-0 flex-1 text-sm text-ink-soft">Vaga {v.numero} disponível</span>
                  <span className="shrink-0 rounded-lg border border-ink-soft px-2 py-1 text-xs font-medium text-ink">Cadastrar aluno</span>
                </button>
              )
            )}
          </div>
        </div>

        <div className="space-y-4">
          <div className="rounded-2xl border border-line bg-white p-4">
            <h3 className="mb-3 text-sm font-semibold text-ink">Detalhes da turma</h3>
            <dl className="grid grid-cols-2 gap-y-3 text-sm">
              <dt className="text-ink-soft">Dia</dt>
              <dd className="text-right font-medium">{turmaInfo.dia}</dd>
              <dt className="text-ink-soft">Horário</dt>
              <dd className="text-right font-medium">{turmaInfo.hora}</dd>
              <dt className="text-ink-soft">Capacidade</dt>
              <dd className="text-right font-medium">{capacidade} alunos</dd>
              <dt className="text-ink-soft">Confirmados</dt>
              <dd className="text-right font-medium">{vagas.filter((v) => v.status === "confirmado").length} alunos</dd>
            </dl>
          </div>
          <div className="rounded-2xl border border-line bg-white p-4">
            <h3 className="mb-3 text-sm font-semibold text-ink">Solicitações pendentes</h3>
            <p className="text-sm text-ink-soft">Nenhuma solicitação pendente pra esta turma.</p>
          </div>
        </div>
      </div>

      {pacoteFechou && (
        <ModalResumoPacote
          alunoId={pacoteFechou.alunoId}
          titulo={`Pacote de ${pacoteFechou.nome.split(" ")[0]} fechou`}
          onClose={() => setPacoteFechou(null)}
        />
      )}
      {modalVaga !== null && (
        <ModalCadastrarAluno numero={modalVaga} pendente={pendente} onClose={() => setModalVaga(null)} onSalvar={handleCadastrar} />
      )}
      {modalMover && (
        <ModalMoverAluno aluno={modalMover} turmaAtualId={slugAtual} pendente={pendente} onClose={() => setModalMover(null)} onConfirmar={handleMover} />
      )}
      </div>
    </div>
  );
}

function ModalCadastrarAluno({
  numero, pendente, onClose, onSalvar,
}: {
  numero: number;
  pendente: boolean;
  onClose: () => void;
  onSalvar: (dados: { nome: string; total: number }) => void;
}) {
  const [nome, setNome] = useState("");
  const [total, setTotal] = useState(4);
  return (
    <Modal onClose={onClose}>
      <h3 className="mb-3 text-base font-semibold text-ink">Cadastrar aluno — vaga {numero}</h3>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!nome.trim()) return;
          onSalvar({ nome: nome.trim(), total });
        }}
      >
        <label className="mb-1 block text-xs font-medium text-ink-soft">Nome do aluno</label>
        <input
          autoFocus
          value={nome}
          onChange={(e) => setNome(e.target.value)}
          className="mb-3 w-full rounded-lg border border-line px-3 py-2.5 text-sm outline-none focus:border-ink"
          placeholder="Nome completo"
        />
        <label className="mb-1 block text-xs font-medium text-ink-soft">Pacote</label>
        <div className="mb-4 flex gap-2">
          {OPCOES_PACOTE.map(({ total: n, rotulo }) => (
            <button
              type="button"
              key={n}
              onClick={() => setTotal(n)}
              className={"flex-1 rounded-lg border px-3 py-2 text-sm font-medium " + (total === n ? "border-ink bg-cream-soft text-ink" : "border-line text-ink-soft")}
            >
              {rotulo}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={onClose} className="flex-1 rounded-xl border border-line py-2.5 text-sm font-medium text-ink">
            Cancelar
          </button>
          <button type="submit" disabled={pendente} className="flex-1 rounded-xl bg-accent py-2.5 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-60">
            {pendente ? "Cadastrando…" : "Cadastrar"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function ModalMoverAluno({
  aluno, turmaAtualId, pendente, onClose, onConfirmar,
}: {
  aluno: VagaReal;
  turmaAtualId: string;
  pendente: boolean;
  onClose: () => void;
  onConfirmar: (destinoSlug: string, tipo: "fixa" | "provisoria") => void;
}) {
  const opcoesDestino = TURMAS_DIAS.flatMap((d) => d.turmas).filter((t) => t.id !== turmaAtualId);
  const turmaAtual = TURMAS_DIAS.flatMap((d) => d.turmas).find((t) => t.id === turmaAtualId);
  // 3 passos: escolher turma destino → só esse dia (provisório, aplica
  // na hora) ou fixo (pede confirmação antes) — pedido do Diego
  // (2026-09-25): o modal nunca perguntava isso, sempre movia fixo, e
  // mudança fixa sempre precisa de "tem certeza?" antes de aplicar.
  const [destino, setDestino] = useState<(typeof opcoesDestino)[number] | null>(null);
  const [confirmandoFixa, setConfirmandoFixa] = useState(false);

  if (destino && confirmandoFixa) {
    return (
      <Modal onClose={onClose}>
        <h3 className="mb-1 text-base font-semibold text-ink">Tem certeza?</h3>
        <p className="mb-4 text-sm text-ink-soft">
          Quer mudar <strong className="text-ink">{aluno.nome}</strong> de{" "}
          {turmaAtual ? `${turmaAtual.dia.split("-")[0]} · ${turmaAtual.hora}` : "turma atual"} para{" "}
          {destino.dia.split("-")[0]} · {destino.hora} de forma <strong className="text-ink">fixa (permanente)</strong>?
        </p>
        <div className="flex gap-2">
          <button
            disabled={pendente}
            onClick={() => setConfirmandoFixa(false)}
            className="flex-1 rounded-xl border border-line py-2.5 text-sm font-medium text-ink disabled:opacity-60"
          >
            Voltar
          </button>
          <button
            disabled={pendente}
            onClick={() => onConfirmar(destino.id, "fixa")}
            className="flex-1 rounded-xl bg-accent py-2.5 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-60"
          >
            {pendente ? "Movendo…" : "Confirmar mudança fixa"}
          </button>
        </div>
      </Modal>
    );
  }

  if (destino) {
    return (
      <Modal onClose={onClose}>
        <h3 className="mb-1 text-base font-semibold text-ink">Mover {aluno.nome}</h3>
        <p className="mb-4 text-sm text-ink-soft">
          Para {destino.dia.split("-")[0]} · {destino.hora} — só esse dia ou virar a turma fixa dele?
        </p>
        <div className="space-y-2">
          <button
            disabled={pendente}
            onClick={() => onConfirmar(destino.id, "provisoria")}
            className="w-full rounded-xl border border-line px-3 py-2.5 text-left text-sm font-medium text-ink hover:bg-cream disabled:opacity-60"
          >
            Só essa turma, por um dia (reposição/visita)
          </button>
          <button
            disabled={pendente}
            onClick={() => setConfirmandoFixa(true)}
            className="w-full rounded-xl border border-line px-3 py-2.5 text-left text-sm font-medium text-ink hover:bg-cream disabled:opacity-60"
          >
            Mudar fixo (permanente)
          </button>
        </div>
        <button disabled={pendente} onClick={() => setDestino(null)} className="mt-4 w-full rounded-xl border border-line py-2.5 text-sm font-medium text-ink disabled:opacity-60">
          Voltar
        </button>
      </Modal>
    );
  }

  return (
    <Modal onClose={onClose}>
      <h3 className="mb-1 text-base font-semibold text-ink">Mover {aluno.nome}</h3>
      <p className="mb-3 text-sm text-ink-soft">Para qual turma?</p>
      <div className="space-y-2">
        {opcoesDestino.map((t) => {
          const corPonto = corTurma(t.id);
          return (
            <button
              key={t.id}
              onClick={() => setDestino(t)}
              className="flex w-full items-center gap-3 rounded-lg border border-line px-3 py-2.5 text-left text-sm font-medium hover:bg-cream"
            >
              <span className={"h-2.5 w-2.5 shrink-0 rounded-full " + PONTO_COR[corPonto]} />
              {t.dia.split("-")[0]} · {t.hora}
            </button>
          );
        })}
      </div>
      <button onClick={onClose} className="mt-4 w-full rounded-xl border border-line py-2.5 text-sm font-medium text-ink">
        Cancelar
      </button>
    </Modal>
  );
}
