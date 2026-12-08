import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { revalidatePath } from "next/cache";
import { getConfigAtelie } from "@/lib/configAtelie";
import { RENOVACAO, precoDe, type TipoRenovacao } from "@/lib/pacotes";
import type { Resultado } from "@/lib/resultado";

// Núcleo da renovação de pacote, sem "use server" de propósito: é chamado
// pelas ações do app (actions/renovacao.ts, com a checagem de quem pode) e
// pela confirmação de renovação pedida pelo WhatsApp. Se morasse num
// arquivo "use server", viraria uma ação que qualquer navegador chamaria.

export type Banco = ReturnType<typeof createAdminClient> | Awaited<ReturnType<typeof createClient>>;
export type CobrancaCriada = { pagamento: { id: string; descricao: string; valor: number } };

export async function executarRenovacao(
  db: Banco,
  alunoId: string,
  tipo: TipoRenovacao,
  regras: { bloquearComPendente: boolean }
): Promise<Resultado<CobrancaCriada>> {
  // Só a matrícula FIXA (mesmo motivo de montarAlunoReal em alunos.ts).
  const { data: matricula, error: eMatricula } = await db
    .from("matriculas")
    .select("id, turma_id, pacote_id")
    .eq("aluno_id", alunoId)
    .eq("status", "confirmado")
    .eq("provisorio", false)
    .maybeSingle();
  if (eMatricula) return { ok: false, erro: `Não deu pra ler a matrícula: ${eMatricula.message}` };
  if (!matricula) return { ok: false, erro: "Sem turma fixa, não tem pacote pra renovar." };

  if (matricula.pacote_id) {
    const { data: atual } = await db.from("pacotes").select("aulas_usadas, total_aulas").eq("id", matricula.pacote_id).maybeSingle();
    if (atual && atual.aulas_usadas < atual.total_aulas) {
      const faltam = atual.total_aulas - atual.aulas_usadas;
      return { ok: false, erro: `O pacote atual ainda tem ${faltam} aula${faltam > 1 ? "s" : ""}. Dá pra renovar quando ele acabar.` };
    }
  }

  if (regras.bloquearComPendente) {
    const { count } = await db.from("pagamentos").select("id", { count: "exact", head: true }).eq("aluno_id", alunoId).eq("status", "pendente");
    if ((count ?? 0) > 0) return { ok: false, erro: "Você tem um pagamento pendente. Assim que o atelier confirmar, dá pra renovar." };
  }

  // Trava contra clique duplo / duas abas: só segue quem conseguir
  // encerrar o pacote atual (o segundo encontra ele já encerrado).
  if (matricula.pacote_id) {
    const { data: encerrado, error } = await db
      .from("pacotes")
      .update({ status: "encerrado", atualizado_em: new Date().toISOString() })
      .eq("id", matricula.pacote_id)
      .neq("status", "encerrado")
      .select("id");
    if (error) return { ok: false, erro: `Não deu pra encerrar o pacote atual: ${error.message}` };
    if (!encerrado?.length) return { ok: false, erro: "Esse pacote já foi renovado." };
  }

  const config = await getConfigAtelie();
  const opcao = RENOVACAO[tipo];
  const valor = precoDe(tipo, config);

  const { data: novo, error: ePacote } = await db
    .from("pacotes")
    .insert({ aluno_id: alunoId, turma_id: matricula.turma_id, total_aulas: opcao.aulas, aulas_usadas: 0, status: "ativo" })
    .select("id")
    .single();
  if (ePacote) {
    // Devolve o pacote antigo ao estado de antes, senão o aluno ficaria
    // sem poder tentar de novo ("já foi renovado").
    if (matricula.pacote_id) await db.from("pacotes").update({ status: "ultima_aula" }).eq("id", matricula.pacote_id);
    return { ok: false, erro: `Não deu pra criar o pacote novo: ${ePacote.message}` };
  }

  const { error: eVinculo } = await db.from("matriculas").update({ pacote_id: novo.id }).eq("id", matricula.id);
  if (eVinculo) return { ok: false, erro: `Não deu pra ligar o pacote novo à turma: ${eVinculo.message}` };

  const { data: pagamento, error: ePagamento } = await db
    .from("pagamentos")
    .insert({ aluno_id: alunoId, turma_id: matricula.turma_id, tipo, descricao: opcao.descricao, valor, status: "pendente" })
    .select("id")
    .single();
  if (ePagamento) return { ok: false, erro: `O pacote foi renovado, mas a cobrança não foi criada: ${ePagamento.message}` };

  revalidatePath("/aluno");
  revalidatePath("/aluno/historico");
  revalidatePath("/alunos");
  revalidatePath(`/alunos/${alunoId}`);
  revalidatePath("/turmas", "layout");
  revalidatePath("/pagamentos");
  revalidatePath("/dashboard");
  return { ok: true, pagamento: { id: pagamento.id, descricao: opcao.descricao, valor } };
}

