"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { DB, usuarioAtual } from "@/lib/db";
import { hojeISO } from "@/lib/datas";
import { BlocoResumo, carregarResumo } from "@/lib/resumoDoDia";

// Pop-up ao abrir o sistema com o que importa hoje. Cada usuário liga/desliga o
// SEU em Configurações › Minhas preferências (preferência `resumo_ao_abrir`, no
// perfil). Abre sozinho uma vez por dia por navegador; o botão "Resumo do dia"
// (Dashboard) abre quando quiser.
export const ABRIR_RESUMO_EVENT = "lcr:abrir-resumo";

export default function ResumoDoDia() {
  const [aberto, setAberto] = useState(false);
  const [carregando, setCarregando] = useState(false);
  const [blocos, setBlocos] = useState<BlocoResumo[]>([]);
  const [nome, setNome] = useState("");

  const carregar = useCallback(async (veCaixa: boolean) => {
    setCarregando(true);
    try {
      setBlocos(await carregarResumo({ veCaixa }));
    } finally {
      setCarregando(false);
    }
  }, []);

  // Abertura automática (1x por dia por usuário/navegador), se a preferência estiver ligada.
  useEffect(() => {
    let vivo = true;
    (async () => {
      const u = await usuarioAtual();
      if (!u || !vivo) return;
      setNome(u.nome.split(" ")[0] || "");
      const prefs = await DB.preferencias.get();
      if (prefs.resumo_ao_abrir === false) return; // padrão: ligado
      const chave = `lcr-resumo-dia:${u.id}`;
      let jaViu = false;
      try { jaViu = localStorage.getItem(chave) === hojeISO(); } catch {}
      if (jaViu) return;
      const lista = await carregarResumo({ veCaixa: u.papel !== "secretaria" });
      if (!vivo || lista.length === 0) return; // nada a dizer → não incomoda
      setBlocos(lista);
      setAberto(true);
      try { localStorage.setItem(chave, hojeISO()); } catch {}
    })();
    return () => {
      vivo = false;
    };
  }, []);

  // Abertura manual (botão do Dashboard).
  useEffect(() => {
    const abrir = async () => {
      const u = await usuarioAtual();
      setAberto(true);
      await carregar(!u || u.papel !== "secretaria");
    };
    window.addEventListener(ABRIR_RESUMO_EVENT, abrir);
    return () => window.removeEventListener(ABRIR_RESUMO_EVENT, abrir);
  }, [carregar]);

  if (!aberto) return null;

  return (
    <div className="modal-overlay open" onClick={(e) => e.target === e.currentTarget && setAberto(false)}>
      <div className="modal" style={{ maxWidth: 560 }}>
        <div className="modal-header">
          <span className="modal-title">
            {nome ? `Bom dia, ${nome}` : "Resumo do dia"} · {new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long" })}
          </span>
          <button className="modal-close" onClick={() => setAberto(false)}>&times;</button>
        </div>
        <div className="modal-body" style={{ maxHeight: "65vh", overflowY: "auto" }}>
          {carregando ? (
            <div style={{ textAlign: "center", padding: 24, color: "var(--text-muted)" }}>Carregando…</div>
          ) : blocos.length === 0 ? (
            <div style={{ textAlign: "center", padding: 24, color: "var(--text-muted)" }}>
              <span style={{ fontSize: 22 }} aria-hidden>✅</span>
              <div style={{ marginTop: 6 }}>Tudo em dia — nada pendente por aqui.</div>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {blocos.map((b) => (
                <div key={b.chave} style={{ borderLeft: `4px solid ${b.cor}`, background: "var(--bg2)", borderRadius: 8, padding: "10px 14px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 4 }}>
                    <strong style={{ fontSize: 13.5 }}>
                      {b.titulo} <span style={{ color: "var(--text-muted)", fontWeight: 500 }}>({b.total})</span>
                    </strong>
                    <Link href={b.href} onClick={() => setAberto(false)} style={{ fontSize: 12, color: "var(--primary)", fontWeight: 600 }}>
                      Abrir
                    </Link>
                  </div>
                  <ul style={{ margin: 0, paddingLeft: 16, fontSize: 13, lineHeight: 1.5 }}>
                    {b.itens.map((it, i) => (
                      <li key={i}>
                        {it.texto}
                        {it.sub && <span style={{ color: "var(--text-muted)" }}> — {it.sub}</span>}
                      </li>
                    ))}
                    {b.total > b.itens.length && (
                      <li style={{ color: "var(--text-muted)" }}>…e mais {b.total - b.itens.length}</li>
                    )}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="modal-footer" style={{ justifyContent: "space-between" }}>
          <Link href="/admin/config?aba=preferencias" onClick={() => setAberto(false)} style={{ fontSize: 12, color: "var(--text-muted)" }}>
            Não quero ver ao abrir
          </Link>
          <button className="btn btn-primary" onClick={() => setAberto(false)}>Entendi</button>
        </div>
      </div>
    </div>
  );
}
