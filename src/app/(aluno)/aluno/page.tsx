import { redirect } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getAlunoReal } from "@/lib/actions/alunos";
import { getPagamentoPendente } from "@/lib/actions/alunoPortal";
import { sair } from "@/lib/actions/auth";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ProgressRing } from "@/components/ui/ProgressRing";
import { BadgePagamentoPendente } from "@/components/aluno/BadgePagamentoPendente";
import { RenovarPacoteAluno } from "@/components/aluno/RenovarPacoteAluno";
import { FundoArgilaParallax } from "@/components/ui/FundoArgilaParallax";
import { TURMA_LABEL_COR, type CorIdentidade } from "@/lib/alunos";
import { HANNA_WHATSAPP_LEGIVEL, RECEBEDORES_PIX } from "@/lib/antiGolpe";
import { ShieldAlert } from "lucide-react";

const COR_HEX: Record<CorIdentidade, string> = {
  sienna: "rgb(var(--sienna))", ardosia: "rgb(var(--ardosia))", musgo: "rgb(var(--musgo))", cafe: "rgb(var(--cafe))", ocre: "rgb(var(--ocre))",
};
const COR_TRACK: Record<CorIdentidade, string> = {
  sienna: "rgb(var(--sienna) / 0.18)", ardosia: "rgb(var(--ardosia) / 0.18)", musgo: "rgb(var(--musgo) / 0.18)", cafe: "rgb(var(--cafe) / 0.18)", ocre: "rgb(var(--ocre) / 0.18)",
};

// Primeira fatia real da Área do Aluno (2026-09-24) — só o Início, lendo
// os próprios dados via RLS (aluno_id = current_profile_id() nas tabelas
// de matriculas/pacotes/pagamentos, mesma política que já protegia essas
// tabelas desde a Fase 1, nunca antes exercida por uma sessão de aluno de
// verdade). Reaproveita getAlunoReal (mesma função que a tela admin de
// Alunos usa) — o aluno só enxerga a própria linha, não precisa de uma
// versão paralela da query.
//
// "Minha Turma" é o enquadramento da própria página, não só um card no
// meio dela (pedido do Diego, 2026-09-25): a turma + o painel de pacote
// (aula X de Y, pagamento) formam um bloco só, com a cor de identidade
// da turma — sempre e só a matrícula do próprio aluno logado, nunca uma
// lista. Sem turma vinculada (`aluno.turmaId === null`) vira estado
// vazio com CTA pra Turmas, em vez de mostrar um anel de pacote 0/0 sem
// sentido.
export default async function AlunoHomePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: perfil } = await supabase.from("profiles").select("id").eq("auth_user_id", user.id).maybeSingle();
  if (!perfil) redirect("/login");

  const [aluno, pagamentoPendente] = await Promise.all([getAlunoReal(perfil.id), getPagamentoPendente()]);
  if (!aluno) redirect("/login");

  const temTurma = !!aluno.turmaId;
  const corBruta = TURMA_LABEL_COR[aluno.turma] ?? "sienna";
  // "cafe" (Quinta 18:30) não tem foto própria ainda — mesma solução já
  // usada em outros lugares do app, cai no musgo (Quinta 14:30).
  const corFundo = corBruta === "cafe" ? "musgo" : corBruta;
  const cor = corBruta;
  const pct = aluno.total ? (aluno.aula / aluno.total) * 100 : 0;
  // Pacote acabou e não tem cobrança em aberto (com cobrança pendente a
  // renovação é bloqueada no servidor também — ver actions/renovacao.ts).
  const podeRenovar = temTurma && aluno.aula >= aluno.total && aluno.status !== "pendente";

  return (
    <div className="relative">
      <FundoArgilaParallax cor={temTurma ? corFundo : null} />
      <div className="relative mx-auto max-w-md px-4 pb-24 pt-8">
      <div className="mb-6 flex items-center justify-between">
        <span className="font-display text-xl uppercase leading-none tracking-normal text-ink">MTCST</span>
        <form action={sair}>
          <Button type="submit" variant="ghost" size="sm">Sair</Button>
        </form>
      </div>

      <p className="mb-1 text-center text-sm text-ink-soft">Olá, {aluno.nome.split(" ")[0]}!</p>
      <h1 className="mb-5 text-center font-display text-2xl uppercase tracking-wide text-ink">Minha Turma</h1>

      {temTurma ? (
        <Card
          className="mb-4 overflow-hidden border-2 bg-white/55 p-5 backdrop-blur-md"
          style={{ borderColor: COR_HEX[cor] }}
        >
            <div className="mb-3 flex items-center gap-2">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: COR_HEX[cor] }} />
              <span className="text-sm font-semibold text-ink">{aluno.turma}</span>
            </div>
            <div className="flex items-center gap-4">
              <div className="relative shrink-0">
                <ProgressRing percentual={pct} size={72} stroke={7} color={COR_HEX[cor]} trackColor={COR_TRACK[cor]} />
                <span className="absolute inset-0 flex items-center justify-center text-sm font-semibold" style={{ color: COR_HEX[cor] }}>
                  {aluno.aula}/{aluno.total}
                </span>
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-ink">Seu pacote</div>
                <div className="text-sm text-ink-soft">Aula {aluno.aula} de {aluno.total}</div>
                <div className="mt-1.5">
                  {aluno.status === "pendente" && pagamentoPendente ? (
                    <BadgePagamentoPendente pagamento={pagamentoPendente} />
                  ) : aluno.status === "pendente" ? (
                    <Badge tone="warning">Pagamento pendente</Badge>
                  ) : aluno.status === "ultima" ? (
                    <Badge tone="danger">Hora de renovar</Badge>
                  ) : (
                    <Badge tone="success">Pagamento em dia</Badge>
                  )}
                </div>
              </div>
            </div>
            <RenovarPacoteAluno podeRenovar={podeRenovar} />
        </Card>
      ) : (
        <Card className="mb-4 p-5 text-center">
          <p className="mb-3 text-sm text-ink-soft">Você ainda não está em nenhuma turma fixa.</p>
          <Link
            href="/aluno/turmas"
            className="inline-flex h-10 items-center justify-center rounded-xl bg-accent px-4 text-sm font-medium text-white shadow-soft transition-colors hover:bg-accent-hover"
          >
            Solicitar uma vaga
          </Link>
        </Card>
      )}

      {/* Contra golpe (2026-12-08, pedido do Diego): ninguém deve acreditar
         em quem diz ser do atelier ou a Hanna por outro número. */}
      <Card className="border border-amber-300 bg-amber-50/90 p-4 backdrop-blur-md">
        <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-amber-900">
          <ShieldAlert size={16} aria-hidden="true" /> Cuidado com golpes
        </p>
        <ul className="space-y-1.5 text-xs leading-relaxed text-amber-900">
          <li>
            • O atelier só fala com você pelo WhatsApp da Hanna, <span className="font-semibold">{HANNA_WHATSAPP_LEGIVEL}</span>, e pelo número de avisos
            (o mesmo que manda os lembretes das aulas).
          </li>
          <li>
            • No Pix, confira quem recebe: só pague se aparecer <span className="font-semibold">{RECEBEDORES_PIX}</span>.
          </li>
          <li>• Nunca pedimos senha, código que chega por SMS ou dados de cartão.</li>
          <li>• Recebeu algo estranho em nome do atelier? Não pague e fale com a Hanna antes.</li>
        </ul>
      </Card>
      </div>
    </div>
  );
}
