// Compartilhado entre Alunos (AlunoDetalhe) e Pagamentos — extraído do demo
// (mensagemCobranca/abrirWhatsAppCobranca), mesma correção já aplicada lá:
// "valor: R$ {valor}" só entra na mensagem quando valor não é null (a leva
// de dados reais nunca informou valor, então isso saía "R$ null" antes).

import { telefoneParaWhatsApp } from "@/lib/lembretes";
import { RECEBEDORES_PIX } from "@/lib/antiGolpe";

/** Link wa.me com o telefone só em dígitos e com 55 — o wa.me não entende
 *  "(14) 99999-9999" do jeito que está no cadastro (2026-12-03: os botões
 *  "Cobrar"/"Convidar" usavam o telefone cru). Sem telefone válido, abre o
 *  WhatsApp pra escolher o contato. */
export function linkWhatsApp(telefone: string | null | undefined, texto: string) {
  return `https://wa.me/${telefoneParaWhatsApp(telefone) ?? ""}?text=${encodeURIComponent(texto)}`;
}

// Chave Pix vem de Configurações (atelie_config, 2026-10-08) — a que
// ficava fixa aqui era de exemplo, herdada do demo. Sem chave cadastrada,
// a mensagem sai sem ela em vez de mandar uma chave errada.
export function mensagemCobranca(nome: string, valor: number | null, pixChave: string | null) {
  const pix = pixChave ? ` Segue a chave Pix: ${pixChave}` : "";
  const confira = pixChave ? ` Antes de confirmar o Pix, confira se quem recebe é ${RECEBEDORES_PIX}.` : "";
  return `Oi ${nome.split(" ")[0]}! Vi que seu pacote de cerâmica foi finalizado 😊 Quer renovar?${pix}${valor != null ? ` — valor: R$ ${valor}` : ""}.${confira} Qualquer dúvida me chama por aqui!`;
}

export function abrirWhatsAppCobranca(telefone: string | null | undefined, nome: string, valor: number | null, pixChave: string | null) {
  window.open(linkWhatsApp(telefone, mensagemCobranca(nome, valor, pixChave)), "_blank");
}

// Número real do ateliê (2026-09-29, informado pelo Diego: "+55 14
// 99725-7052") — dígitos só, formato que o wa.me exige (código do país +
// DDD + número, sem símbolo nenhum).
export const ATELIE_WHATSAPP = "5514997257052";

/** Direção oposta de mensagemCobranca — aluno avisando o ateliê que já
 *  pagou. Manda pro número FIXO do ateliê (2026-09-29: "na verdade já
 *  vai mandar para o whatsapp predeterminado"), não mais um wa.me
 *  genérico sem número.
 *
 *  Limitação real da plataforma, sem contorno possível: um link wa.me só
 *  consegue pré-preencher TEXTO — não existe parâmetro de URL (nem API de
 *  navegador nenhuma) que anexe um ARQUIVO a uma conversa de um número
 *  específico. `navigator.share({files})` até anexa arquivo de verdade,
 *  mas só abrindo a folha de compartilhar do sistema, sem escolher o
 *  destinatário por código — as duas coisas (número fixo + anexo
 *  automático) não dão pra ter juntas a partir da web. Prioriza o número
 *  certo (pedido explícito do Diego); a pessoa anexa a foto na conversa
 *  que abre, um toque a mais dentro do próprio WhatsApp. */
export function mensagemComprovante(descricao: string | null, valor: number | null) {
  return `Olá! Fiz o pagamento${descricao ? ` — ${descricao}` : ""}${valor != null ? `, no valor de R$ ${valor}` : ""}. Segue o comprovante!`;
}

export function abrirWhatsAppComprovante(descricao: string | null, valor: number | null) {
  window.open(`https://wa.me/${ATELIE_WHATSAPP}?text=${encodeURIComponent(mensagemComprovante(descricao, valor))}`, "_blank");
}

/** Mensagem de "pacote fechou" (2026-10-08) — datas reais, situação do
 *  pagamento e, pedido do Diego, o Pix + preços pra pessoa renovar
 *  respondendo no WhatsApp mesmo, sem precisar abrir o app. */
export function mensagemPacoteFechado(
  r: { nome: string; totalAulas: number; aulasUsadas: number; datas: string[]; pendente: { valor: number | null } | null; usaOApp: boolean },
  config: { pixChave: string | null; precoPacote: number; precoAvulsa: number }
) {
  const reais = (v: number) => `R$ ${v.toLocaleString("pt-BR", { minimumFractionDigits: Number.isInteger(v) ? 0 : 2 })}`;
  const listar = (itens: string[]) => (itens.length <= 1 ? itens.join("") : `${itens.slice(0, -1).join(", ")} e ${itens[itens.length - 1]}`);

  const linhas = [`Oi, ${r.nome.split(" ")[0]}! Seu pacote de ${r.totalAulas} aula${r.totalAulas > 1 ? "s" : ""} fechou 🎉`];
  // Aula dada antes de o app guardar a data da presença fica de fora: o
  // modal avisa a Hanna (pedido do Diego) e ela completa a data no texto.
  if (r.aulasUsadas > 0) linhas.push(`Suas aulas: ${listar(r.datas)}`);
  linhas.push(r.pendente ? `Pagamento deste pacote: pendente${r.pendente.valor != null ? ` (${reais(r.pendente.valor)})` : ""}` : "Pagamento: pago ✅");
  linhas.push("");
  linhas.push("Pacote fechado! Vamos renovar?");
  linhas.push(`Pacote 4 aulas: ${reais(config.precoPacote)} · Aula avulsa: ${reais(config.precoAvulsa)}`);
  linhas.push(config.pixChave ? `Pix: ${config.pixChave}` : "Me chama aqui que te passo o Pix.");
  if (config.pixChave) linhas.push(`Antes de confirmar, confira se quem recebe é ${RECEBEDORES_PIX}.`);
  if (config.pixChave) linhas.push("É só mandar o comprovante aqui que eu já renovo.");
  if (r.usaOApp) linhas.push('Se preferir, dá pra renovar pelo app também, em "Renovar pacote".');
  return linhas.join("\n");
}
