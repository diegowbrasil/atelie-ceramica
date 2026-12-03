import { redirect } from "next/navigation";
import { getTurmaPorSlug, getRosterTurma, resolverDataAula } from "@/lib/actions/turmas";
import { TurmaDetalheClient } from "@/components/turmas/TurmaDetalheClient";
import { TURMAS_DIAS, type DiaId } from "@/lib/turmasDias";

// Server Component — busca o roster real (getRosterTurma) e a tradução
// slug→UUID (getTurmaPorSlug, ver comentário lá) antes de renderizar; a
// interatividade (tabs, modais, mutações) mora em TurmaDetalheClient.
// Referência de comportamento: demo/AtelieDemo.jsx (Turmas).
export default async function TurmaPage({
  params,
  searchParams,
}: {
  params: Promise<{ turmaId: string }>;
  searchParams: Promise<{ data?: string }>;
}) {
  const [{ turmaId }, { data: dataPedida }] = await Promise.all([params, searchParams]);
  const diaValido = TURMAS_DIAS.find((d) => d.turmas.some((t) => t.id === turmaId) && d.disponivel) ?? TURMAS_DIAS.find((d) => d.id === "ter")!;
  const turmaInfo = diaValido.turmas.find((t) => t.id === turmaId) ?? diaValido.turmas[0];

  // As 4 turmas de uma vez (não 3 ondas sequenciais) — a atual e as
  // outras 3 (pro modal de "mover aluno") vêm do mesmo lote, sem buscar
  // turmaInfo.id duas vezes (achado no pente-fino de performance,
  // 2026-09-25: essa 2ª busca sempre incluía a própria turma atual).
  const todosSlugs = TURMAS_DIAS.flatMap((d) => d.turmas.map((t) => t.id));
  const todasReais = await Promise.all(todosSlugs.map((slug) => getTurmaPorSlug(slug)));
  const turmasReais: Record<string, string> = {};
  todosSlugs.forEach((slug, i) => {
    const real = todasReais[i];
    if (real) turmasReais[slug] = real.id;
  });

  const turmaReal = todasReais[todosSlugs.indexOf(turmaInfo.id)];
  if (!turmaReal) {
    // Turma ainda não existe no banco (ex: schema acabou de ser resetado
    // e ninguém rodou o seed) — manda pro dashboard em vez de quebrar.
    redirect("/dashboard");
  }

  // `?data=` escolhe uma aula de semana anterior (marcar presença
  // atrasada); sem ele, ou inválido, é a aula desta semana.
  const [dataAula, dataDestaSemana] = await Promise.all([resolverDataAula(diaValido.id, dataPedida), resolverDataAula(diaValido.id)]);
  const vagas = await getRosterTurma(turmaReal.id, diaValido.id as DiaId, turmaReal.capacidade, dataAula);

  return (
    <TurmaDetalheClient
      // `key` força remount ao trocar de turma/dia (navegação pra uma
      // rota irmã não desmonta o client component sozinho — sem isso o
      // `useState(vagasIniciais)` local ficaria preso no roster antigo).
      key={`${turmaInfo.id}:${dataAula}`}
      slugAtual={turmaInfo.id}
      diaAtivo={diaValido.id as DiaId}
      turmaRealId={turmaReal.id}
      capacidade={turmaReal.capacidade}
      turmasReais={turmasReais}
      vagasIniciais={vagas}
      dataAula={dataAula}
      dataDestaSemana={dataDestaSemana}
    />
  );
}
