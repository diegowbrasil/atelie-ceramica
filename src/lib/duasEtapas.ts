import type { SupabaseClient } from "@supabase/supabase-js";

// Verificação em duas etapas dos admins (2026-12-08, pedido do Diego).
// Depois da senha, o admin digita o código de 6 números do aplicativo
// autenticador; só aí a sessão vira "aal2". Toda ação de admin que usa a
// service_role confere isto além do papel — senão quem descobrisse só a
// senha chamaria a ação direto, sem passar pela tela do código. As
// policies do banco conferem o mesmo pelo is_admin() (schema.sql).
// Arquivo comum (sem "use server"): é só uma checagem, não uma ação.

export const ERRO_DUAS_ETAPAS = "Confirme o código de verificação pra continuar.";

export async function duasEtapasOk(supabase: Pick<SupabaseClient, "auth">): Promise<boolean> {
  const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  return data?.currentLevel === "aal2";
}
