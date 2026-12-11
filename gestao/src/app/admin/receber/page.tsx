"use client";

import { useEffect, useMemo, useState } from "react";
import { FORMAS_PAGAMENTO, parcelasValidas } from "@/lib/dinheiro";
import { DB } from "@/lib/db";
import { ContaReceber, Paciente, Parcela } from "@/lib/types";
import Topbar from "@/components/Topbar";
import { useToast } from "@/components/Toast";
import EmptyState from "@/components/EmptyState";
import { hojeISO, vencimentosMensais } from "@/lib/datas";

const brl = (v: number) => (v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const hoje = hojeISO; // data da clínica (toISOString é UTC e vira o dia seguinte às 21h)
const isAtrasada = (p: Parcela) => !p.pago && !!p.vencimento && p.vencimento < hoje();

// Mesma lista do Financeiro e do prontuário.


const dataBR = (iso?: string) => (iso ? new Date(iso + "T00:00:00").toLocaleDateString("pt-BR") : "—");

const STATUS_BADGE: Record<string, string> = { aberta: "badge-info", quitada: "badge-success", cancelada: "badge-danger" };
const STATUS_LABEL: Record<string, string> = { aberta: "Aberta", quitada: "Quitada", cancelada: "Cancelada" };

export default function ReceberPage() {
  const { showToast, confirm } = useToast();
  const [contas, setContas] = useState<ContaReceber[]>([]);
  const [pacientes, setPacientes] = useState<Paciente[]>([]);

  // Modal nova cobrança
  const [novaOpen, setNovaOpen] = useState(false);
  const [pacienteId, setPacienteId] = useState("");
  const [descricao, setDescricao] = useState("");
  const [valor, setValor] = useState("");
  const [numParcelas, setNumParcelas] = useState("1");
  const [primeiroVenc, setPrimeiroVenc] = useState(hoje());

  // Modal detalhe da conta (parcelas)
  const [detalhe, setDetalhe] = useState<ContaReceber | null>(null);

  // Modal cobrança IA
  const [iaOpen, setIaOpen] = useState(false);
  const [iaTexto, setIaTexto] = useState("");
  const [iaLoading, setIaLoading] = useState(false);

  // Geração de link de pagamento InfinitePay
  const [gerandoLink, setGerandoLink] = useState<number | null>(null);

  // Baixa de parcela: pergunta COMO foi pago (antes gravava sem forma nenhuma,
  // e o relatório de formas de pagamento ficava vazio).
  const [baixa, setBaixa] = useState<{ conta: ContaReceber; parcela: Parcela } | null>(null);
  const [baixaForma, setBaixaForma] = useState("PIX");
  const [baixaData, setBaixaData] = useState(hoje());

  // Correção de parcela (valor/vencimento; se paga, data e forma do pagamento)
  const [editParc, setEditParc] = useState<{ conta: ContaReceber; parcela: Parcela } | null>(null);
  const [epValor, setEpValor] = useState("");
  const [epVenc, setEpVenc] = useState("");
  const [epPagoEm, setEpPagoEm] = useState("");
  const [epForma, setEpForma] = useState("");
  const [descEdit, setDescEdit] = useState("");
  const [baixando, setBaixando] = useState(false);

  // ?paciente=ID (vindo do prontuário) mostra só as cobranças desse paciente.
  const [filtroPac, setFiltroPac] = useState<number | null>(null);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("paciente");
    if (q && Number(q)) setFiltroPac(Number(q));
  }, []);

  useEffect(() => { load(); }, []);

  const load = async () => {
    const [cs, ps] = await Promise.all([DB.contas.list(), DB.pacientes.list({ comLixeira: true })]);
    setContas(cs);
    setPacientes(ps);
  };

  const nomePaciente = (id: number) => pacientes.find((p) => p.id === id)?.nome ?? "—";
  const contasVisiveis = filtroPac != null ? contas.filter((c) => c.pacienteId === filtroPac) : contas;

  // Regra única (lib/dinheiro.ts): paga conta sempre; em aberto só de cobrança não cancelada.
  const todasParcelas = useMemo(() => parcelasValidas(contas), [contas]);
  const totalAberto = todasParcelas.filter((p) => !p.pago).reduce((s, p) => s + p.valor, 0);
  const totalAtrasado = todasParcelas.filter(isAtrasada).reduce((s, p) => s + p.valor, 0);
  const totalRecebido = todasParcelas.filter((p) => p.pago).reduce((s, p) => s + p.valor, 0);

  const resumoConta = (c: ContaReceber) => {
    const ps = c.parcelas ?? [];
    const pagas = ps.filter((p) => p.pago).length;
    const prox = ps.filter((p) => !p.pago).sort((a, b) => (a.vencimento ?? "").localeCompare(b.vencimento ?? ""))[0];
    const atrasada = ps.some(isAtrasada);
    return { pagas, total: ps.length, prox, atrasada };
  };

  const abrirNova = () => {
    setPacienteId(""); setDescricao(""); setValor(""); setNumParcelas("1"); setPrimeiroVenc(hoje());
    setNovaOpen(true);
  };

  const criarCobranca = async () => {
    const total = parseFloat(valor);
    if (!pacienteId || !descricao || !total) return showToast("Preencha paciente, descrição e valor.", "error");
    const n = Math.max(1, parseInt(numParcelas) || 1);
    const base = Math.floor((total / n) * 100) / 100;
    const parcelas: Parcela[] = [];
    const vencs = vencimentosMensais(primeiroVenc, n); // 31/01 → 28/02, sem pular mês
    let acc = 0;
    for (let i = 1; i <= n; i++) {
      const v = i === n ? Math.round((total - acc) * 100) / 100 : base;
      acc += v;
      parcelas.push({ numero: i, valor: v, vencimento: vencs[i - 1], pago: false });
    }
    try {
      await DB.contas.criar(
        { pacienteId: Number(pacienteId), descricao, valorTotal: total, status: "aberta" },
        parcelas,
      );
      setNovaOpen(false);
      await load();
      showToast("Cobrança criada.", "success");
    } catch {
      showToast("Não foi possível criar a cobrança.", "error");
    }
  };

  // Cobrança gerada por procedimento pago: valor e pagamento se corrigem pelo
  // prontuário (lá a cobrança e o caixa acompanham o procedimento).
  const avisoProcedimento = (c: ContaReceber) => {
    if (c.procedimentoId == null) return false;
    showToast("Esta cobrança vem de um procedimento pago. Corrija valor/pagamento no prontuário do paciente (editar o procedimento).", "info");
    return true;
  };

  const abrirEditParcela = (conta: ContaReceber, parcela: Parcela) => {
    if (avisoProcedimento(conta)) return;
    setEpValor(String(parcela.valor));
    setEpVenc(parcela.vencimento || "");
    setEpPagoEm(parcela.pagoEm?.slice(0, 10) || "");
    setEpForma(parcela.formaPagamento || "");
    setEditParc({ conta, parcela });
  };

  const salvarEditParcela = async () => {
    if (!editParc) return;
    const valor = parseFloat(epValor);
    if (!valor || valor <= 0) return showToast("Informe um valor válido.", "error");
    if (editParc.parcela.pago && !epPagoEm) return showToast("Informe a data do pagamento.", "error");
    try {
      await DB.contas.editarParcela(editParc.parcela.id!, editParc.conta.id!, {
        valor,
        vencimento: epVenc,
        ...(editParc.parcela.pago ? { pagoEm: epPagoEm, formaPagamento: epForma } : {}),
      });
      setEditParc(null);
      await load();
      showToast("Parcela corrigida.", "success");
    } catch {
      showToast("Não foi possível corrigir a parcela.", "error");
    }
  };

  const desfazerBaixa = async (conta: ContaReceber, parcela: Parcela) => {
    if (avisoProcedimento(conta)) return;
    if (!(await confirm(
      `Desfazer o pagamento da parcela ${parcela.numero} (${brl(parcela.valor)}${parcela.pagoEm ? `, pago em ${dataBR(parcela.pagoEm.slice(0, 10))}` : ""})? ` +
        `Ela volta para "em aberto" e, se tinha entrado no caixa pela baixa, sai do caixa.`,
      { okLabel: "Desfazer pagamento", danger: true },
    ))) return;
    try {
      await DB.contas.desfazerBaixa(parcela.id!, conta.id!);
      await load();
      showToast("Pagamento desfeito.", "success");
    } catch {
      showToast("Não foi possível desfazer.", "error");
    }
  };

  const salvarDescricao = async (conta: ContaReceber) => {
    if (!descEdit.trim() || descEdit.trim() === conta.descricao) return;
    try {
      await DB.contas.editarConta(conta.id!, { descricao: descEdit.trim() });
      await load();
      showToast("Descrição atualizada.", "success");
    } catch {
      showToast("Não foi possível salvar.", "error");
    }
  };

  const reabrir = async (conta: ContaReceber) => {
    if (!(await confirm("Reabrir esta cobrança? As parcelas em aberto voltam a ser cobradas.", { okLabel: "Reabrir" }))) return;
    try {
      await DB.contas.reabrir(conta.id!);
      await load();
      showToast("Cobrança reaberta.", "success");
    } catch {
      showToast("Não foi possível reabrir.", "error");
    }
  };

  const abrirBaixa = (conta: ContaReceber, parcela: Parcela) => {
    setBaixaForma("PIX");
    setBaixaData(hoje());
    setBaixa({ conta, parcela });
  };

  const confirmarBaixa = async () => {
    if (!baixa) return;
    const { conta, parcela } = baixa;
    if (parcela.id == null || conta.id == null) return;
    setBaixando(true);
    try {
      await DB.contas.marcarParcela(parcela.id, conta.id, baixaForma, baixaData);
      setBaixa(null);
      await load(); // o modal de detalhe lê as parcelas direto de `contas`
      showToast(`Parcela registrada como paga em ${dataBR(baixaData)} (${baixaForma}).`, "success");
    } catch {
      showToast("Não foi possível registrar o pagamento.", "error");
    } finally {
      setBaixando(false);
    }
  };

  // NF é marcador por cobrança — alternável direto na lista.
  const alternarNf = async (conta: ContaReceber) => {
    try {
      await DB.contas.definirNf(conta.id!, !conta.nfEmitida);
      await load();
      showToast(conta.nfEmitida ? "NF desmarcada." : "NF marcada como emitida.", "success");
    } catch {
      showToast("Não foi possível atualizar a NF.", "error");
    }
  };

  const telPaciente = (id: number) => (pacientes.find((p) => p.id === id)?.tel ?? "").replace(/\D/g, "");

  // Gera (ou regenera) o link de pagamento InfinitePay da parcela.
  const gerarLink = async (parcela: Parcela): Promise<string | null> => {
    if (parcela.id == null) return null;
    setGerandoLink(parcela.id);
    try {
      const res = await fetch("/api/pagamentos/link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ parcelaId: parcela.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Falha ao gerar link.");
      await load();
      if (!data.configurado) {
        showToast("Link de DEMONSTRAÇÃO gerado. Cadastre a InfiniteTag em Configurações para cobrar de verdade.", "info");
      } else {
        showToast("Link de pagamento gerado.", "success");
      }
      return data.url as string;
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Falha ao gerar link.", "error");
      return null;
    } finally {
      setGerandoLink(null);
    }
  };

  // Gera o link (se preciso) e abre o WhatsApp do paciente com a mensagem + link.
  const enviarLinkWhatsApp = async (conta: ContaReceber, parcela: Parcela) => {
    const url = parcela.pagtoLink || (await gerarLink(parcela));
    if (!url) return;
    const tel = telPaciente(conta.pacienteId);
    if (!tel) return showToast("Paciente sem telefone cadastrado.", "error");
    const primeiro = nomePaciente(conta.pacienteId).split(" ")[0];
    const msg = `Olá ${primeiro}! Segue o link para o pagamento da parcela ${parcela.numero} (${brl(parcela.valor)}): ${url}`;
    const fone = tel.length >= 11 ? `55${tel}` : tel;
    window.open(`https://wa.me/${fone}?text=${encodeURIComponent(msg)}`, "_blank", "noopener,noreferrer");
  };

  const cancelar = async (c: ContaReceber) => {
    if (c.id == null) return;
    const pagas = (c.parcelas ?? []).filter((p) => p.pago).length;
    const aviso = pagas
      ? `Cancelar esta cobrança? As ${pagas} parcela(s) já paga(s) continuam como recebidas (o dinheiro entrou); só as em aberto deixam de ser cobradas.`
      : "Cancelar esta cobrança? As parcelas em aberto deixam de ser cobradas.";
    if (!(await confirm(aviso, { danger: true, okLabel: "Cancelar cobrança" }))) return;
    try {
      await DB.contas.cancelar(c.id);
      await load();
      showToast("Cobrança cancelada.", "success");
    } catch {
      showToast("Não foi possível cancelar.", "error");
    }
  };

  const cobrancaIA = async (c: ContaReceber) => {
    const r = resumoConta(c);
    setIaOpen(true); setIaLoading(true); setIaTexto("");
    try {
      const resp = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          task: "redigir-mensagem",
          input: {
            tipo: "lembrete de pagamento (cobrança gentil)",
            contexto: {
              paciente: nomePaciente(c.pacienteId),
              descricao: c.descricao,
              parcela_vencida: r.prox ? { valor: r.prox.valor, vencimento: r.prox.vencimento } : null,
              total: c.valorTotal,
            },
          },
        }),
      });
      const j = await resp.json();
      if (!resp.ok) throw new Error(j.error);
      setIaTexto(j.result || "");
    } catch (e) {
      setIaOpen(false);
      showToast(e instanceof Error ? e.message : "Falha na IA.", "error");
    } finally {
      setIaLoading(false);
    }
  };

  return (
    <>
      <Topbar title="Contas a Receber">
        <button className="btn btn-primary" onClick={abrirNova}>
          <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: 15, height: 15 }}>
            <path d="M12 5v14M5 12h14" />
          </svg>
          Nova Cobrança
        </button>
      </Topbar>

      <main className="page-content">
        <div className="stats-grid" style={{ marginBottom: 24 }}>
          <div className="stat-card">
            <div>
              <div className="stat-value">{brl(totalAberto)}</div>
              <div className="stat-label">Em aberto</div>
            </div>
          </div>
          <div className="stat-card">
            <div>
              <div className="stat-value" style={{ color: "var(--danger)" }}>{brl(totalAtrasado)}</div>
              <div className="stat-label">Em atraso</div>
            </div>
          </div>
          <div className="stat-card">
            <div>
              <div className="stat-value" style={{ color: "var(--success)" }}>{brl(totalRecebido)}</div>
              <div className="stat-label">Recebido (todo o histórico)</div>
            </div>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <span className="card-title">Cobranças</span>
            <span className="text-muted">{contasVisiveis.length} {filtroPac != null ? `de ${contas.length}` : "no total"}</span>
          </div>
          {filtroPac != null && (
            <div style={{ fontSize: 13, padding: "8px 14px", display: "flex", gap: 10, alignItems: "center" }}>
              Mostrando só as cobranças de <strong>{nomePaciente(filtroPac)}</strong>.
              <button className="btn btn-outline btn-sm" onClick={() => setFiltroPac(null)}>Ver todas</button>
            </div>
          )}

          {contasVisiveis.length === 0 ? (
            <EmptyState
              title="Nenhuma cobrança ainda"
              hint="Crie uma cobrança ou gere a partir de um orçamento aprovado."
              action={<button className="btn btn-primary btn-sm" onClick={abrirNova}>+ Nova cobrança</button>}
            />
          ) : (
            <div className="table-wrapper">
              <table>
                <thead>
                  <tr>
                    <th>Paciente</th>
                    <th>Descrição</th>
                    <th>Total</th>
                    <th>Parcelas</th>
                    <th>Próx. venc.</th>
                    <th>Status</th>
                    <th>Pagamento</th>
                    <th>NF</th>
                    <th>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {contasVisiveis.map((c) => {
                    const r = resumoConta(c);
                    return (
                      <tr key={c.id}>
                        <td><strong>{nomePaciente(c.pacienteId)}</strong></td>
                        <td style={{ color: "var(--text-muted)" }}>{c.descricao}</td>
                        <td><strong>{brl(c.valorTotal)}</strong></td>
                        <td>{r.pagas}/{r.total}</td>
                        <td>
                          {r.prox?.vencimento ? (
                            <span className={r.atrasada ? "badge badge-danger" : ""}>
                              {new Date(r.prox.vencimento + "T00:00:00").toLocaleDateString("pt-BR")}
                            </span>
                          ) : "—"}
                        </td>
                        <td><span className={`badge ${STATUS_BADGE[c.status]}`}>{STATUS_LABEL[c.status]}</span></td>
                        {/* Formas efetivamente usadas nas parcelas já pagas */}
                        <td style={{ fontSize: 12 }}>
                          {(() => {
                            const formas = Array.from(
                              new Set((c.parcelas ?? []).filter((p) => p.pago && p.formaPagamento).map((p) => p.formaPagamento!)),
                            );
                            if (formas.length === 0) {
                              return <span style={{ color: "var(--text-muted)" }}>{r.pagas > 0 ? "Não informada" : "—"}</span>;
                            }
                            return formas.join(" · ");
                          })()}
                        </td>
                        <td>
                          <button
                            className={`badge ${c.nfEmitida ? "badge-success" : "badge-warning"}`}
                            style={{ border: "none", cursor: "pointer" }}
                            title={c.nfEmitida ? "NF emitida — clique para desmarcar" : "Sem NF — clique para marcar como emitida"}
                            onClick={() => alternarNf(c)}
                          >
                            {c.nfEmitida ? "NF emitida" : "Sem NF"}
                          </button>
                        </td>
                        <td>
                          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                            <button className="btn btn-outline btn-sm" onClick={() => { setDetalhe(c); setDescEdit(c.descricao); }}>Parcelas</button>
                            <button className="btn btn-outline btn-sm" onClick={() => cobrancaIA(c)}>Cobrança (IA)</button>
                            {c.status !== "cancelada" && (
                              <button className="icon-btn danger" title="Cancelar" onClick={() => cancelar(c)}>
                                <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                                  <path d="M6 18L18 6M6 6l12 12" />
                                </svg>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Detalhe / parcelas */}
        {detalhe && (
          <div className="modal-overlay open" onClick={(e) => e.target === e.currentTarget && setDetalhe(null)}>
            <div className="modal" style={{ maxWidth: 520 }}>
              <div className="modal-header">
                <span className="modal-title">Parcelas — {nomePaciente(detalhe.pacienteId)}</span>
                <button className="modal-close" onClick={() => setDetalhe(null)}>×</button>
              </div>
              <div className="modal-body">
                <div style={{ display: "flex", gap: 8, alignItems: "flex-end", marginBottom: 14 }}>
                  <div className="form-group" style={{ flex: 1, marginBottom: 0 }}>
                    <label className="form-label">Descrição da cobrança</label>
                    <input className="form-control" value={descEdit} onChange={(e) => setDescEdit(e.target.value)} />
                  </div>
                  <button
                    className="btn btn-outline btn-sm"
                    disabled={!descEdit.trim() || descEdit.trim() === detalhe.descricao}
                    onClick={() => salvarDescricao(detalhe)}
                  >
                    Salvar
                  </button>
                </div>
                {detalhe.procedimentoId != null && (
                  <p style={{ fontSize: 12, color: "var(--text-muted)", margin: "-6px 0 12px" }}>
                    Cobrança de um procedimento pago: valor e pagamento se corrigem no prontuário, editando o procedimento.
                  </p>
                )}
                <div className="table-wrapper">
                  <table>
                    <thead>
                      <tr><th>#</th><th>Valor</th><th>Vencimento</th><th>Status</th><th>Pago em</th><th>Forma</th><th></th></tr>
                    </thead>
                    <tbody>
                      {(contas.find((c) => c.id === detalhe.id)?.parcelas ?? []).map((p) => (
                        <tr key={p.id}>
                          <td>{p.numero}</td>
                          <td><strong>{brl(p.valor)}</strong></td>
                          <td>{p.vencimento ? new Date(p.vencimento + "T00:00:00").toLocaleDateString("pt-BR") : "—"}</td>
                          <td>
                            {p.pago ? (
                              <span className="badge badge-success">Pago</span>
                            ) : isAtrasada(p) ? (
                              <span className="badge badge-danger">Atrasada</span>
                            ) : (
                              <span className="badge badge-info">A vencer</span>
                            )}
                          </td>
                          <td style={{ fontSize: 12.5 }}>{p.pago ? dataBR(p.pagoEm) : "—"}</td>
                          <td style={{ fontSize: 12.5 }}>
                            {p.pago
                              ? (p.formaPagamento || <span style={{ color: "var(--text-muted)" }}>Não informada</span>)
                              : "—"}
                          </td>
                          <td>
                            {p.pago && (
                              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
                                <button className="btn btn-outline btn-sm" onClick={() => abrirEditParcela(detalhe, p)}>Corrigir</button>
                                <button className="btn btn-outline btn-sm" onClick={() => desfazerBaixa(detalhe, p)}>Desfazer pagamento</button>
                              </div>
                            )}
                            {!p.pago && (
                              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
                                <button className="btn btn-outline btn-sm" onClick={() => abrirEditParcela(detalhe, p)}>Editar</button>
                                {p.pagtoLink ? (
                                  <>
                                    <button className="btn btn-outline btn-sm" title="Copiar link" onClick={() => { navigator.clipboard?.writeText(p.pagtoLink!); showToast("Link copiado.", "success"); }}>Copiar link</button>
                                    <button className="btn btn-sm" style={{ background: "#25D366", color: "#fff" }} title="Enviar no WhatsApp" onClick={() => enviarLinkWhatsApp(detalhe, p)}>WhatsApp</button>
                                  </>
                                ) : (
                                  <button className="btn btn-outline btn-sm" disabled={gerandoLink === p.id} onClick={() => gerarLink(p)}>
                                    {gerandoLink === p.id ? "Gerando…" : "Gerar link"}
                                  </button>
                                )}
                                <button className="btn btn-primary btn-sm" onClick={() => abrirBaixa(detalhe, p)}>
                                  Marcar pago
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              <div className="modal-footer">
                {contas.find((c) => c.id === detalhe.id)?.status === "cancelada" && (
                  <button className="btn btn-outline" onClick={() => reabrir(detalhe)}>Reabrir cobrança</button>
                )}
                <button className="btn btn-primary" onClick={() => setDetalhe(null)}>Fechar</button>
              </div>
            </div>
          </div>
        )}

        {/* Baixa de parcela — pergunta a forma de pagamento */}
        {baixa && (
          <div className="modal-overlay open" onClick={(e) => e.target === e.currentTarget && setBaixa(null)}>
            <div className="modal" style={{ maxWidth: 420 }}>
              <div className="modal-header">
                <span className="modal-title">Registrar pagamento</span>
                <button className="modal-close" onClick={() => setBaixa(null)}>&times;</button>
              </div>
              <div className="modal-body">
                <p style={{ fontSize: 13, marginBottom: 14 }}>
                  Parcela <strong>{baixa.parcela.numero}</strong> — <strong>{brl(baixa.parcela.valor)}</strong>
                  {baixa.parcela.vencimento ? ` · venc. ${dataBR(baixa.parcela.vencimento)}` : ""}
                </p>
                <div className="form-group">
                  <label className="form-label">Data do pagamento *</label>
                  <input type="date" className="form-control" value={baixaData} max={hoje()} onChange={(e) => setBaixaData(e.target.value)} />
                  <span style={{ fontSize: 11, color: "var(--text-muted)" }}>Se pagou outro dia, coloque o dia em que o dinheiro entrou.</span>
                </div>
                <div className="form-group">
                  <label className="form-label">Forma de pagamento *</label>
                  <select className="form-control" value={baixaForma} onChange={(e) => setBaixaForma(e.target.value)}>
                    {FORMAS_PAGAMENTO.map((f) => (
                      <option key={f} value={f}>{f}</option>
                    ))}
                  </select>
                  <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
                    Fica registrada na parcela e alimenta o relatório de formas de pagamento.
                  </span>
                </div>
              </div>
              <div className="modal-footer">
                <button className="btn btn-outline" onClick={() => setBaixa(null)}>Cancelar</button>
                <button className="btn btn-primary" onClick={confirmarBaixa} disabled={baixando}>
                  {baixando ? "Registrando…" : "Registrar pago"}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Corrigir parcela */}
        {editParc && (
          <div className="modal-overlay open" onClick={(e) => e.target === e.currentTarget && setEditParc(null)}>
            <div className="modal" style={{ maxWidth: 420 }}>
              <div className="modal-header">
                <span className="modal-title">{editParc.parcela.pago ? "Corrigir pagamento" : "Editar parcela"} {editParc.parcela.numero}</span>
                <button className="modal-close" onClick={() => setEditParc(null)}>&times;</button>
              </div>
              <div className="modal-body">
                <div className="form-row form-row-2">
                  <div className="form-group">
                    <label className="form-label">Valor (R$) *</label>
                    <input type="number" step="0.01" className="form-control" value={epValor} onChange={(e) => setEpValor(e.target.value)} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Vencimento</label>
                    <input type="date" className="form-control" value={epVenc} onChange={(e) => setEpVenc(e.target.value)} />
                  </div>
                </div>
                {editParc.parcela.pago && (
                  <div className="form-row form-row-2">
                    <div className="form-group">
                      <label className="form-label">Data do pagamento *</label>
                      <input type="date" className="form-control" value={epPagoEm} max={hoje()} onChange={(e) => setEpPagoEm(e.target.value)} />
                    </div>
                    <div className="form-group">
                      <label className="form-label">Forma</label>
                      <select className="form-control" value={epForma} onChange={(e) => setEpForma(e.target.value)}>
                        <option value="">Não informada</option>
                        {FORMAS_PAGAMENTO.map((f) => <option key={f} value={f}>{f}</option>)}
                      </select>
                    </div>
                  </div>
                )}
                <p style={{ fontSize: 12, color: "var(--text-muted)" }}>O total da cobrança é recalculado pela soma das parcelas.</p>
              </div>
              <div className="modal-footer">
                <button className="btn btn-outline" onClick={() => setEditParc(null)}>Cancelar</button>
                <button className="btn btn-primary" onClick={salvarEditParcela}>Salvar</button>
              </div>
            </div>
          </div>
        )}

        {/* Nova cobrança */}
        {novaOpen && (
          <div className="modal-overlay open" onClick={(e) => e.target === e.currentTarget && setNovaOpen(false)}>
            <div className="modal" style={{ maxWidth: 460 }}>
              <div className="modal-header">
                <span className="modal-title">Nova Cobrança</span>
                <button className="modal-close" onClick={() => setNovaOpen(false)}>×</button>
              </div>
              <div className="modal-body">
                <div className="form-group">
                  <label className="form-label">Paciente *</label>
                  <select className="form-control" value={pacienteId} onChange={(e) => setPacienteId(e.target.value)}>
                    <option value="">Selecione…</option>
                    {pacientes.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">Descrição *</label>
                  <input className="form-control" value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="Ex.: Tratamento ortodôntico" />
                </div>
                <div className="form-row form-row-3">
                  <div className="form-group">
                    <label className="form-label">Valor total (R$) *</label>
                    <input type="number" step="0.01" className="form-control" value={valor} onChange={(e) => setValor(e.target.value)} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Parcelas</label>
                    <input type="number" min={1} className="form-control" value={numParcelas} onChange={(e) => setNumParcelas(e.target.value)} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">1º vencimento</label>
                    <input type="date" className="form-control" value={primeiroVenc} onChange={(e) => setPrimeiroVenc(e.target.value)} />
                  </div>
                </div>
              </div>
              <div className="modal-footer">
                <button className="btn btn-outline" onClick={() => setNovaOpen(false)}>Cancelar</button>
                <button className="btn btn-primary" onClick={criarCobranca}>Criar</button>
              </div>
            </div>
          </div>
        )}

        {/* Cobrança IA */}
        {iaOpen && (
          <div className="modal-overlay open" onClick={(e) => e.target === e.currentTarget && setIaOpen(false)}>
            <div className="modal" style={{ maxWidth: 480 }}>
              <div className="modal-header">
                <span className="modal-title">Mensagem de cobrança (IA)</span>
                <button className="modal-close" onClick={() => setIaOpen(false)}>×</button>
              </div>
              <div className="modal-body">
                {iaLoading ? (
                  <div style={{ color: "var(--text-muted)" }}>Gerando mensagem…</div>
                ) : (
                  <div style={{ whiteSpace: "pre-wrap", fontSize: 14, lineHeight: 1.55 }}>{iaTexto}</div>
                )}
              </div>
              <div className="modal-footer">
                {!iaLoading && iaTexto && (
                  <button className="btn btn-outline" onClick={() => { navigator.clipboard?.writeText(iaTexto); showToast("Copiado.", "success"); }}>Copiar</button>
                )}
                <button className="btn btn-primary" onClick={() => setIaOpen(false)}>Fechar</button>
              </div>
            </div>
          </div>
        )}
      </main>
    </>
  );
}
