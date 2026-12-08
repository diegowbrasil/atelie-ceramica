"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { FundoArgilaParallax } from "@/components/ui/FundoArgilaParallax";

// Verificação em duas etapas dos admins (2026-12-08, pedido do Diego).
// Primeira vez: cadastra o celular (QR code ou chave) num aplicativo
// autenticador. Depois: a cada login, digita o código de 6 números que o
// aplicativo mostra. O middleware só libera as telas de admin depois
// disso, e as ações/policies conferem o mesmo (ver src/lib/duasEtapas.ts).

type Estado =
  | { tipo: "carregando" }
  | { tipo: "codigo"; factorId: string }
  | { tipo: "cadastrar"; factorId: string; qr: string; chave: string; uri: string }
  | { tipo: "falha"; mensagem: string };

export default function VerificacaoPage() {
  const router = useRouter();
  const [estado, setEstado] = useState<Estado>({ tipo: "carregando" });
  const [codigo, setCodigo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const iniciou = useRef(false);

  useEffect(() => {
    // Em dev o React roda o efeito 2x; cadastrar 2 vezes deixaria um QR
    // velho na tela.
    if (iniciou.current) return;
    iniciou.current = true;
    (async () => {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return router.replace("/login");
      const { data: perfil } = await supabase.from("profiles").select("role").eq("auth_user_id", user.id).maybeSingle();
      if (perfil?.role !== "admin") return router.replace("/aluno");

      const { data: nivel } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (nivel?.currentLevel === "aal2") return router.replace("/dashboard");

      const { data: fatores, error } = await supabase.auth.mfa.listFactors();
      if (error) return setEstado({ tipo: "falha", mensagem: "Não deu pra carregar a verificação. Atualize a página." });
      const jaTem = fatores.totp.find((f) => f.status === "verified");
      if (jaTem) return setEstado({ tipo: "codigo", factorId: jaTem.id });

      // Cadastro que ficou pela metade (fechou a tela antes do código):
      // descarta e começa um novo.
      for (const f of fatores.all.filter((f) => f.status === "unverified")) await supabase.auth.mfa.unenroll({ factorId: f.id });
      const { data: novo, error: eNovo } = await supabase.auth.mfa.enroll({ factorType: "totp", issuer: "MTCST", friendlyName: `Celular ${new Date().toISOString().slice(0, 16)}` });
      if (eNovo || !novo) return setEstado({ tipo: "falha", mensagem: "Não deu pra preparar o cadastro do celular. Atualize a página." });
      setEstado({ tipo: "cadastrar", factorId: novo.id, qr: novo.totp.qr_code, chave: novo.totp.secret, uri: novo.totp.uri });
    })();
  }, [router]);

  async function confirmar(valor: string) {
    if (estado.tipo !== "codigo" && estado.tipo !== "cadastrar") return;
    if (!/^\d{6}$/.test(valor)) return setErro("O código tem 6 números.");
    setEnviando(true);
    setErro(null);
    const supabase = createClient();
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: estado.factorId, code: valor });
    if (error) {
      setEnviando(false);
      setCodigo("");
      return setErro("Código incorreto ou vencido. Confira no aplicativo e digite o que está aparecendo agora.");
    }
    router.replace("/dashboard");
    router.refresh();
  }

  async function sair() {
    await createClient().auth.signOut();
    router.replace("/login");
  }

  async function copiarChave(chave: string) {
    try {
      await navigator.clipboard.writeText(chave);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      // Sem permissão de área de transferência: a chave continua visível.
    }
  }

  const campoCodigo = (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        confirmar(codigo);
      }}
      className="space-y-3"
    >
      <label className="block">
        <span className="mb-1 block text-xs font-medium text-ink-soft">Código de 6 números</span>
        <input
          inputMode="numeric"
          autoComplete="one-time-code"
          autoFocus
          maxLength={6}
          value={codigo}
          onChange={(e) => {
            const v = e.target.value.replace(/\D/g, "").slice(0, 6);
            setCodigo(v);
            if (v.length === 6 && !enviando) confirmar(v);
          }}
          placeholder="000000"
          className="w-full rounded-xl border border-line bg-white px-3 py-2.5 text-center font-[family-name:var(--font-mono)] text-2xl tracking-[0.4em] outline-none focus:border-accent"
        />
      </label>
      {erro && <p className="text-sm text-rose-600">{erro}</p>}
      <Button type="submit" className="w-full" disabled={enviando || codigo.length !== 6}>
        {enviando ? "Conferindo..." : "Confirmar"}
      </Button>
    </form>
  );

  return (
    <div className="relative flex min-h-screen items-center justify-center px-4 py-10">
      <FundoArgilaParallax cor="carvao" />
      <Card className="relative w-full max-w-sm animate-fade-up overflow-hidden border-2 border-carvao/40 bg-white/55 p-6 backdrop-blur-md">
        <span className="mb-1 block font-display text-2xl uppercase leading-none tracking-normal text-ink">MTCST</span>

        {estado.tipo === "carregando" && <p className="py-6 text-sm text-ink-soft">Carregando…</p>}

        {estado.tipo === "falha" && <p className="py-4 text-sm text-rose-600">{estado.mensagem}</p>}

        {estado.tipo === "codigo" && (
          <>
            <p className="mb-5 text-sm text-ink-soft">Abra o aplicativo autenticador no seu celular e digite o código do MTCST.</p>
            {campoCodigo}
          </>
        )}

        {estado.tipo === "cadastrar" && (
          <>
            <p className="mb-4 text-sm text-ink-soft">
              Pra proteger a área do atelier, a cada entrada vamos pedir um código do seu celular. Isso é feito só uma vez.
            </p>
            <ol className="mb-5 space-y-3 text-sm text-ink">
              <li>
                <span className="font-semibold">1.</span> Instale o <span className="font-medium">Google Authenticator</span> (ou outro aplicativo
                autenticador) no celular.
              </li>
              <li>
                <span className="font-semibold">2.</span> No aplicativo, toque em <span className="font-medium">+</span> e leia este QR code:
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={estado.qr} alt="QR code pra cadastrar no aplicativo autenticador" className="mx-auto mt-2 h-44 w-44 rounded-xl bg-white p-2" />
                <span className="mt-2 block text-xs text-ink-soft">
                  Está no próprio celular?{" "}
                  <a href={estado.uri} className="font-medium text-accent underline">
                    Abrir no aplicativo
                  </a>{" "}
                  ou digite esta chave nele:
                </span>
                <button
                  type="button"
                  onClick={() => copiarChave(estado.chave)}
                  className="mt-1 w-full break-all rounded-lg border border-line bg-white px-2 py-1.5 text-left font-[family-name:var(--font-mono)] text-xs text-ink hover:bg-cream"
                  title="Copiar chave"
                >
                  {estado.chave}
                  <span className="ml-2 font-sans text-[11px] text-accent">{copiado ? "copiada!" : "copiar"}</span>
                </button>
              </li>
              <li>
                <span className="font-semibold">3.</span> Digite o código de 6 números que apareceu:
              </li>
            </ol>
            {campoCodigo}
          </>
        )}

        <button onClick={sair} className="mt-5 w-full text-center text-xs text-ink-soft underline hover:text-ink">
          Sair
        </button>
      </Card>
    </div>
  );
}
