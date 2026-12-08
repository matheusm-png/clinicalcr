"use client";

import { Anamnese } from "@/lib/types";
import { alertasDeSaude, anamneseMaisRecente } from "@/lib/alertasSaude";

// Faixa no topo do paciente: o que o dentista precisa saber antes de qualquer
// coisa, sem abrir a anamnese.
export default function AlertaSaude({ anamneses, onVerAnamnese }: { anamneses: Anamnese[]; onVerAnamnese?: () => void }) {
  const recente = anamneseMaisRecente(anamneses);

  if (!recente) {
    return (
      <div style={{ ...caixa, background: "var(--bg2)", borderColor: "var(--border-solid)", color: "var(--text-muted)" }}>
        <strong>Sem anamnese.</strong> Não há informação de saúde registrada para este paciente.
      </div>
    );
  }

  const alertas = alertasDeSaude(recente);
  const criticos = alertas.filter((a) => a.nivel === "critico");
  const atencao = alertas.filter((a) => a.nivel === "atencao");
  const quando = (recente.data || recente.criadoEm || "").slice(0, 10).split("-").reverse().join("/");

  if (alertas.length === 0) {
    return (
      <div style={{ ...caixa, background: "rgba(34,197,94,0.08)", borderColor: "rgba(34,197,94,0.35)" }}>
        <span style={{ color: "#15803d", fontWeight: 600 }}>✓ Sem alertas de saúde</span>
        <span style={{ color: "var(--text-muted)" }}> · conforme a anamnese de {quando}</span>
      </div>
    );
  }

  return (
    <div
      role="alert"
      style={{
        ...caixa,
        background: criticos.length ? "rgba(239,68,68,0.08)" : "rgba(245,158,11,0.10)",
        borderColor: criticos.length ? "rgba(239,68,68,0.45)" : "rgba(245,158,11,0.5)",
        flexDirection: "column",
        alignItems: "stretch",
        gap: 8,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <strong style={{ color: criticos.length ? "var(--danger)" : "#b45309" }}>
          {criticos.length ? "⚠ Atenção antes de atender" : "Informações de saúde importantes"}
        </strong>
        <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
          conforme a anamnese de {quando}
          {onVerAnamnese && (
            <>
              {" · "}
              <button onClick={onVerAnamnese} style={{ background: "none", border: "none", color: "var(--primary)", cursor: "pointer", padding: 0, fontSize: 12, fontWeight: 600 }}>
                ver anamnese
              </button>
            </>
          )}
        </span>
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {[...criticos, ...atencao].map((a) => (
          <span
            key={a.chave}
            title={a.detalhe ? `${a.rotulo}: ${a.detalhe}` : a.rotulo}
            style={{
              padding: "4px 10px",
              borderRadius: 999,
              fontSize: 12.5,
              fontWeight: 600,
              background: a.nivel === "critico" ? "var(--danger)" : "rgba(245,158,11,0.9)",
              color: "#fff",
            }}
          >
            {a.rotulo}
            {a.detalhe ? `: ${a.detalhe}` : ""}
          </span>
        ))}
      </div>
    </div>
  );
}

const caixa: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 6,
  flexWrap: "wrap",
  border: "1px solid",
  borderRadius: 10,
  padding: "10px 14px",
  fontSize: 13.5,
  marginBottom: 14,
};
