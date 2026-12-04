"use client";

import { useEffect, useState } from "react";
import { usuarioAtual } from "@/lib/db";

// Secretária não vê o caixa (decisão de 04/12/2026). O banco já não deixa ela
// ler os lançamentos — sem este aviso a tela mostrava R$ 0 e parecia erro.
// Devolve null enquanto carrega o papel; true/false depois.
export function useVeCaixa(): boolean | null {
  const [ve, setVe] = useState<boolean | null>(null);
  useEffect(() => {
    let vivo = true;
    usuarioAtual().then((u) => {
      if (vivo) setVe(!u || u.papel !== "secretaria");
    });
    return () => {
      vivo = false;
    };
  }, []);
  return ve;
}

export default function SemAcessoCaixa() {
  return (
    <main className="page-content">
      <div className="card" style={{ maxWidth: 520, margin: "40px auto", textAlign: "center", padding: 28 }}>
        <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.7" style={{ width: 34, height: 34, color: "var(--text-muted)", marginBottom: 10 }}>
          <rect x="4" y="11" width="16" height="10" rx="2" />
          <path d="M8 11V7a4 4 0 0 1 8 0v4" />
        </svg>
        <h3 style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>Sem acesso ao caixa</h3>
        <p style={{ fontSize: 13.5, color: "var(--text-muted)", lineHeight: 1.5 }}>
          O caixa, os relatórios financeiros e as comissões são vistos só pela administração.
          Para registrar pagamento de paciente, use <a href="/admin/receber" style={{ color: "var(--primary)", fontWeight: 600 }}>A Receber</a>.
        </p>
      </div>
    </main>
  );
}
