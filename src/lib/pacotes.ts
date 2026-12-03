// Opções de renovação e configuração do ateliê (preços, chave Pix) —
// módulo puro, usado tanto no servidor quanto no navegador.

export type TipoRenovacao = "pacote" | "avulsa";

export const RENOVACAO: Record<TipoRenovacao, { aulas: number; descricao: string }> = {
  pacote: { aulas: 4, descricao: "Pacote 4 aulas" },
  avulsa: { aulas: 1, descricao: "Aula avulsa" },
};

export function ehTipoRenovacao(v: unknown): v is TipoRenovacao {
  return v === "pacote" || v === "avulsa";
}

export interface ConfigAtelie {
  /** false = a tabela atelie_config ainda não foi criada no banco. */
  instalado: boolean;
  /** null = ainda não cadastrada — a tela manda pedir pelo WhatsApp. */
  pixChave: string | null;
  precoPacote: number;
  precoAvulsa: number;
  /** Textos do menu do WhatsApp (2026-12-03) que a Hanna escreve em
   *  Configurações; null = a opção não aparece no menu. */
  textos: TextosMenu;
}

export interface TextosMenu {
  turmasComoFunciona: string | null;
  turmasOQueLevar: string | null;
  oficinasComoFunciona: string | null;
  oficinasOQueLevar: string | null;
  encomendasComoFunciona: string | null;
}

export const TEXTOS_VAZIOS: TextosMenu = {
  turmasComoFunciona: null, turmasOQueLevar: null, oficinasComoFunciona: null, oficinasOQueLevar: null, encomendasComoFunciona: null,
};

// Valores passados pelo Diego (2026-10-08) — só valem até a tabela existir.
export const CONFIG_PADRAO: ConfigAtelie = { instalado: false, pixChave: null, precoPacote: 460, precoAvulsa: 160, textos: TEXTOS_VAZIOS };

export function precoDe(tipo: TipoRenovacao, config: ConfigAtelie): number {
  return tipo === "pacote" ? config.precoPacote : config.precoAvulsa;
}

export function formatarReais(valor: number): string {
  return valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: Number.isInteger(valor) ? 0 : 2 });
}

/** O que o ateliê vende de fato (2026-12-03): pacote de 4 aulas ou aula
 *  avulsa (1). Os seletores mostravam 4/8/12, que nunca existiram. */
export const OPCOES_PACOTE: { total: number; rotulo: string }[] = [
  { total: 4, rotulo: "4 aulas" },
  { total: 1, rotulo: "Avulsa" },
];

/** Opções do seletor; um total antigo fora da lista (ex: 8) continua
 *  aparecendo pra não sumir da tela de quem já tem. */
export function opcoesPacoteCom(totalAtual?: number) {
  return totalAtual && !OPCOES_PACOTE.some((o) => o.total === totalAtual) ? [...OPCOES_PACOTE, { total: totalAtual, rotulo: `${totalAtual} aulas` }] : OPCOES_PACOTE;
}

export function descricaoPacote(total: number) {
  return total === 1 ? "Aula avulsa" : `Pacote ${total} aulas`;
}

/** Preço de uma cobrança nova pelo tamanho do pacote — null quando não
 *  há preço configurado pra esse tamanho. */
export function precoPorTotal(total: number, config: ConfigAtelie): number | null {
  return total === 4 ? config.precoPacote : total === 1 ? config.precoAvulsa : null;
}
