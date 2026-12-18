"use client";

import { useEffect, useMemo, useState } from "react";
import { DB, nomeNormalizado } from "@/lib/db";
import { ContaReceber, Paciente, Parcela, TransacaoFinanceira } from "@/lib/types";
import { parcelasNoCaixa, situacaoParcela, parcelasValidas } from "@/lib/dinheiro";
import Topbar from "@/components/Topbar";
import EmptyState from "@/components/EmptyState";
import { useToast } from "@/components/Toast";
import SemAcessoCaixa, { useVeCaixa } from "@/components/SemAcessoCaixa";

// ─── Conciliação: pagamento da ficha × linha do caixa (planilha) ─────
// Em 2026 o mesmo pagamento aparece na planilha (caixa) e na ficha (parcela).
// Aqui cada pagamento de ficha sem par ganha sugestões de linha do caixa
// (mesmo valor, data próxima, nome parecido). Conciliar = "é o mesmo dinheiro":
// ele passa a contar UMA vez. Se não estiver na planilha, dá para lançar no caixa.

const brl = (v: number) => (v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataBR = (iso?: string) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "—");
const diasEntre = (a: string, b: string) =>
  Math.round(Math.abs(new Date(a + "T12:00:00").getTime() - new Date(b + "T12:00:00").getTime()) / 86400000);

type Pendente = { parcela: Parcela; conta: ContaReceber; paciente?: Paciente };
type Sugestao = { t: TransacaoFinanceira; pontos: number; motivo: string };

// Partes do nome que servem para casar com o texto da planilha ("ALÉCIO GAMA, RESTAURAÇÕES").
const partesNome = (nome?: string) =>
  nomeNormalizado(nome).split(" ").filter((p) => p.length >= 3 && !["dos", "das", "de", "da", "do"].includes(p));

// "Não é este": par parcela×linha recusado à mão (guardado nas preferências do usuário).
const chaveRecusa = (parcelaId: number, transacaoId: number) => `${parcelaId}:${transacaoId}`;

function sugestoes(pend: Pendente, livres: TransacaoFinanceira[], recusas: Set<string>): Sugestao[] {
  const dia = (pend.parcela.pagoEm || "").slice(0, 10);
  if (!dia) return [];
  const partes = partesNome(pend.paciente?.nome);
  return livres
    .filter((t) => !recusas.has(chaveRecusa(pend.parcela.id!, t.id!)))
    .filter((t) => Math.abs(t.valor - pend.parcela.valor) < 0.005 && diasEntre(t.data, dia) <= 3)
    .map((t) => {
      const desc = nomeNormalizado(t.descricao);
      const bateNome = partes.some((p) => desc.includes(p));
      const d = diasEntre(t.data, dia);
      const pontos = (d === 0 ? 2 : 0) + (bateNome ? 3 : 0) - d * 0.1;
      const motivo = [d === 0 ? "mesmo dia" : `${d} dia(s) de diferença`, "mesmo valor", bateNome ? "nome bate" : "nome não bate"].join(" · ");
      return { t, pontos, motivo };
    })
    .sort((a, b) => b.pontos - a.pontos);
}

export default function ConciliacaoPage() {
  const veCaixa = useVeCaixa();
  const { showToast, confirm } = useToast();
  const [caixa, setCaixa] = useState<TransacaoFinanceira[]>([]);
  const [contas, setContas] = useState<ContaReceber[]>([]);
  const [pacientes, setPacientes] = useState<Paciente[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [ocupado, setOcupado] = useState<number | "auto" | null>(null);
  const [escolha, setEscolha] = useState<Record<number, string>>({}); // parcelaId → transacaoId escolhida à mão
  const [recusas, setRecusas] = useState<Set<string>>(new Set());

  const load = async () => {
    const [t, c, p, prefs] = await Promise.all([
      DB.financeiro.list(),
      DB.contas.list(),
      DB.pacientes.list({ comLixeira: true }),
      DB.preferencias.get().catch(() => ({} as Record<string, unknown>)),
    ]);
    const r = prefs.conciliacao_nao_e;
    setRecusas(new Set(Array.isArray(r) ? r.map(String) : []));
    setCaixa(t);
    setContas(c);
    setPacientes(p);
    setCarregando(false);
  };
  useEffect(() => {
    load();
  }, []);

  const { pendentes, livres, conciliados } = useMemo(() => {
    const noCaixa = parcelasNoCaixa(caixa);
    const contaDe = new Map<number, ContaReceber>();
    contas.forEach((c) => (c.parcelas ?? []).forEach((p) => contaDe.set(p.id!, c)));
    const pacDe = (id: number) => pacientes.find((x) => x.id === id);
    const validas = new Set(parcelasValidas(contas).map((p) => p.id));
    const pendentes: Pendente[] = [];
    contas.forEach((c) =>
      (c.parcelas ?? []).forEach((p) => {
        if (validas.has(p.id) && situacaoParcela(p, noCaixa) === "a-conciliar") {
          pendentes.push({ parcela: p, conta: c, paciente: pacDe(c.pacienteId) });
        }
      }),
    );
    pendentes.sort((a, b) => (a.parcela.pagoEm || "").localeCompare(b.parcela.pagoEm || ""));
    const livres = caixa.filter((t) => t.tipo === "receita" && t.status === "pago" && t.parcelaId == null && t.parcelaConciliadaId == null);
    const conciliados = caixa
      .filter((t) => t.parcelaConciliadaId != null)
      .map((t) => {
        const conta = contaDe.get(t.parcelaConciliadaId!);
        return { t, conta, paciente: conta ? pacDe(conta.pacienteId) : undefined, parcela: conta?.parcelas?.find((p) => p.id === t.parcelaConciliadaId) };
      })
      .sort((a, b) => b.t.data.localeCompare(a.t.data));
    return { pendentes, livres, conciliados };
  }, [caixa, contas, pacientes]);

  // "Certos": uma única linha do mesmo dia, mesmo valor e com o nome batendo.
  const certos = useMemo(() => {
    const usadas = new Set<number>();
    const out: { parcelaId: number; transacaoId: number }[] = [];
    pendentes.forEach((pend) => {
      const s = sugestoes(pend, livres, recusas).filter((x) => x.pontos >= 5 && !usadas.has(x.t.id!));
      if (s.length === 1) {
        usadas.add(s[0].t.id!);
        out.push({ parcelaId: pend.parcela.id!, transacaoId: s[0].t.id! });
      }
    });
    return out;
  }, [pendentes, livres, recusas]);

  const conciliar = async (parcelaId: number, transacaoId: number) => {
    setOcupado(parcelaId);
    try {
      await DB.financeiro.conciliar(transacaoId, parcelaId);
      await load();
      showToast("Conciliado: agora esse pagamento conta uma vez só.", "success");
    } catch {
      showToast("Não foi possível conciliar.", "error");
    } finally {
      setOcupado(null);
    }
  };

  const salvarRecusas = async (novo: Set<string>, ok: string) => {
    const antes = recusas;
    setRecusas(novo);
    try {
      await DB.preferencias.salvar({ conciliacao_nao_e: [...novo] });
      showToast(ok, "success");
    } catch {
      setRecusas(antes);
      showToast("Não foi possível guardar. Tente de novo.", "error");
    }
  };
  const naoEEste = (parcelaId: number, transacaoId: number) =>
    salvarRecusas(new Set(recusas).add(chaveRecusa(parcelaId, transacaoId)), "Sugestão descartada para este pagamento.");
  const reverRecusas = (parcelaId: number) =>
    salvarRecusas(new Set([...recusas].filter((k) => !k.startsWith(`${parcelaId}:`))), "Sugestões descartadas voltaram.");

  const conciliarCertos = async () => {
    if (!(await confirm(`Conciliar automaticamente ${certos.length} pagamento(s) com par certo (mesmo dia, mesmo valor e nome do paciente na linha da planilha)?`, { okLabel: "Conciliar" }))) return;
    setOcupado("auto");
    let n = 0;
    try {
      for (const c of certos) {
        await DB.financeiro.conciliar(c.transacaoId, c.parcelaId);
        n++;
      }
      showToast(`${n} pagamento(s) conciliado(s).`, "success");
    } catch {
      showToast(`${n} de ${certos.length} conciliados; os outros deram erro — tente de novo.`, "error");
    } finally {
      await load();
      setOcupado(null);
    }
  };

  const lancarNoCaixa = async (pend: Pendente) => {
    const p = pend.parcela;
    if (!p.pagoEm) return showToast("Este pagamento não tem data. Informe a data antes de lançar no caixa.", "error");
    const nome = pend.paciente?.nome || "Paciente";
    if (!(await confirm(
      `Este pagamento NÃO está na planilha?\n\nLançar no caixa: ${brl(p.valor)} em ${dataBR(p.pagoEm)} — ${nome} (${pend.conta.descricao}).`,
      { okLabel: "Lançar no caixa" },
    ))) return;
    setOcupado(p.id!);
    try {
      await DB.financeiro.add({
        tipo: "receita",
        descricao: `${nome} — ${pend.conta.descricao}`.slice(0, 240),
        valor: p.valor,
        categoria: "Atendimentos",
        data: p.pagoEm.slice(0, 10),
        status: "pago",
        formaPagto: p.formaPagamento || undefined,
        parcelaConciliadaId: p.id,
      });
      await load();
      showToast("Lançado no caixa.", "success");
    } catch {
      showToast("Não foi possível lançar no caixa.", "error");
    } finally {
      setOcupado(null);
    }
  };

  const desfazer = async (t: TransacaoFinanceira) => {
    if (!(await confirm("Desfazer esta conciliação? O pagamento da ficha volta para a lista \"a conciliar\" (a linha do caixa continua).", { okLabel: "Desfazer" }))) return;
    try {
      await DB.financeiro.conciliar(t.id!, null);
      await load();
      showToast("Conciliação desfeita.", "success");
    } catch {
      showToast("Não foi possível desfazer.", "error");
    }
  };

  if (veCaixa === false) {
    return (
      <>
        <Topbar title="Conciliação" />
        <SemAcessoCaixa />
      </>
    );
  }

  const totalPend = pendentes.reduce((s, x) => s + x.parcela.valor, 0);

  return (
    <>
      <Topbar title="Conciliação">
        {certos.length > 0 && (
          <button className="btn btn-primary" onClick={conciliarCertos} disabled={ocupado !== null}>
            {ocupado === "auto" ? "Conciliando…" : `Conciliar ${certos.length} certo(s)`}
          </button>
        )}
      </Topbar>
      <main className="page-content">
        <div className="card mb-6" style={{ fontSize: 13.5, lineHeight: 1.55, color: "var(--text-muted)" }}>
          Pagamentos lançados nas <strong>fichas</strong> em 2026 que ainda não foram ligados a uma linha do{" "}
          <strong>caixa</strong> (a planilha). Enquanto não forem conciliados ficam <strong>fora dos totais</strong> —
          somar sem conferir contaria o mesmo dinheiro duas vezes. Para cada um: se a planilha tem a linha, concilie;
          se não tem, lance no caixa.
        </div>

        <div className="stats-grid" style={{ marginBottom: 20 }}>
          <div className="stat-card"><div><div className="stat-value" style={{ color: pendentes.length ? "var(--warning)" : "var(--success)" }}>{pendentes.length}</div><div className="stat-label">A conciliar · {brl(totalPend)}</div></div></div>
          <div className="stat-card"><div><div className="stat-value">{certos.length}</div><div className="stat-label">Com par certo (dá para conciliar de uma vez)</div></div></div>
          <div className="stat-card"><div><div className="stat-value" style={{ color: "var(--success)" }}>{conciliados.length}</div><div className="stat-label">Já conciliados</div></div></div>
        </div>

        <div className="card">
          <div className="card-header"><span className="card-title">A conciliar</span></div>
          {carregando ? (
            <div style={{ padding: 24, color: "var(--text-muted)" }}>Carregando…</div>
          ) : pendentes.length === 0 ? (
            <EmptyState compact title="Tudo conciliado" hint="Todo pagamento de ficha de 2026 está ligado a uma linha do caixa." />
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {pendentes.map((pend) => {
                const p = pend.parcela;
                const sug = sugestoes(pend, livres, recusas);
                const nRecusadas = [...recusas].filter((k) => k.startsWith(`${p.id}:`)).length;
                const mesmoMes = livres
                  .filter((t) => p.pagoEm && diasEntre(t.data, p.pagoEm.slice(0, 10)) <= 20)
                  .sort((a, b) => a.data.localeCompare(b.data));
                return (
                  <div key={p.id} style={{ border: "1px solid var(--border)", borderRadius: 10, padding: 14 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                      <div>
                        <strong>{pend.paciente?.nome ?? "Paciente"}</strong>{" "}
                        <span style={{ color: "var(--text-muted)", fontSize: 13 }}>· {pend.conta.descricao}</span>
                        <div style={{ fontSize: 13, marginTop: 2 }}>
                          {brl(p.valor)} pago em {dataBR(p.pagoEm)}{p.formaPagamento ? ` · ${p.formaPagamento}` : ""}
                        </div>
                      </div>
                      <button className="btn btn-outline btn-sm" disabled={ocupado !== null} onClick={() => lancarNoCaixa(pend)}>
                        Não está na planilha → lançar no caixa
                      </button>
                    </div>
                    <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 6 }}>
                      {sug.length === 0 ? (
                        <div style={{ fontSize: 12.5, color: "var(--text-muted)" }}>
                          {nRecusadas ? "Nenhuma outra sugestão." : "Nenhuma linha do caixa com o mesmo valor até 3 dias de diferença."}
                        </div>
                      ) : (
                        sug.slice(0, 3).map((s) => (
                          <div key={s.t.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, background: "var(--bg2)", borderRadius: 8, padding: "8px 10px", fontSize: 13 }}>
                            <span>
                              <strong>{dataBR(s.t.data)}</strong> · {s.t.descricao} · {brl(s.t.valor)}
                              <span style={{ color: "var(--text-muted)", fontSize: 12 }}> — {s.motivo}</span>
                            </span>
                            <span style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                              <button className="btn btn-outline btn-sm" disabled={ocupado !== null} onClick={() => naoEEste(p.id!, s.t.id!)}>
                                Não é este
                              </button>
                              <button className="btn btn-primary btn-sm" disabled={ocupado !== null} onClick={() => conciliar(p.id!, s.t.id!)}>
                                É este
                              </button>
                            </span>
                          </div>
                        ))
                      )}
                      {nRecusadas > 0 && (
                        <button type="button" style={{ alignSelf: "flex-start", fontSize: 12, padding: 0, background: "none", border: "none", color: "var(--primary)", textDecoration: "underline", cursor: "pointer" }} onClick={() => reverRecusas(p.id!)}>
                          Rever {nRecusadas} sugestão(ões) descartada(s)
                        </button>
                      )}
                      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", fontSize: 12.5 }}>
                        <span style={{ color: "var(--text-muted)" }}>Outra linha (até 20 dias):</span>
                        <select
                          className="form-control"
                          style={{ width: "auto", maxWidth: 420, fontSize: 12.5, padding: "4px 8px" }}
                          value={escolha[p.id!] ?? ""}
                          onChange={(e) => setEscolha((x) => ({ ...x, [p.id!]: e.target.value }))}
                        >
                          <option value="">Escolher…</option>
                          {mesmoMes.map((t) => (
                            <option key={t.id} value={t.id}>{dataBR(t.data)} · {t.descricao} · {brl(t.valor)}</option>
                          ))}
                        </select>
                        <button
                          className="btn btn-outline btn-sm"
                          disabled={!escolha[p.id!] || ocupado !== null}
                          onClick={() => conciliar(p.id!, Number(escolha[p.id!]))}
                        >
                          Conciliar
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {conciliados.length > 0 && (
          <div className="card" style={{ marginTop: 20 }}>
            <div className="card-header"><span className="card-title">Já conciliados</span></div>
            <div className="table-wrapper">
              <table>
                <thead><tr><th>Data (caixa)</th><th>Linha do caixa</th><th>Ficha</th><th>Valor</th><th /></tr></thead>
                <tbody>
                  {conciliados.map(({ t, conta, paciente, parcela }) => (
                    <tr key={t.id}>
                      <td>{dataBR(t.data)}</td>
                      <td>{t.descricao}</td>
                      <td>{paciente?.nome ?? "—"}{conta ? ` · ${conta.descricao}` : ""}{parcela?.pagoEm ? ` (${dataBR(parcela.pagoEm)})` : ""}</td>
                      <td>{brl(t.valor)}</td>
                      <td><button className="btn btn-outline btn-sm" onClick={() => desfazer(t)}>Desfazer</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>
    </>
  );
}
