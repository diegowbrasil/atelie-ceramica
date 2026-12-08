// Avisos contra golpe (2026-12-08, pedido do Diego): ninguém deve acreditar
// em quem mandar mensagem dizendo ser do atelier ou a Hanna, e todo Pix
// deve ser conferido pelo nome de quem recebe. Textos num lugar só pra
// app, WhatsApp e mensagens de cobrança falarem a mesma coisa.

/** Nomes que aparecem como recebedor do Pix do atelier (informados pelo Diego). */
export const RECEBEDORES_PIX = "MTCST ou Hanna Motta Costa";

/** Vai junto de toda chave Pix mostrada no app. */
export const AVISO_RECEBEDOR_PIX = `Antes de confirmar o Pix, confira o nome de quem recebe: tem que ser ${RECEBEDORES_PIX}. Se aparecer outro nome, não pague e fale com a Hanna.`;

/** Versão pro WhatsApp (negrito com *). */
export const AVISO_RECEBEDOR_PIX_WHATSAPP = "⚠️ Antes de confirmar o Pix, confira quem recebe: só pague se aparecer *MTCST* ou *Hanna Motta Costa*.";

/** WhatsApp pessoal da Hanna, formatado pra leitura. */
export const HANNA_WHATSAPP_LEGIVEL = "(14) 99725-7052";
