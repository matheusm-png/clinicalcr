"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { DB, usuarioAtual } from "@/lib/db";
import { Agendamento, Marcador, Profissional } from "@/lib/types";
import { minutosEntre, valorSugerido, arredondaBloco, PrecosSub } from "@/lib/sublocacao";
import Topbar from "@/components/Topbar";
import { useToast } from "@/components/Toast";
import EmptyState from "@/components/EmptyState";

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const somaDias = (d: string, n: number) => {
  const [y, m, dd] = d.split("-").map(Number);
  return ymd(new Date(y, m - 1, dd + n));
};
const segundaDe = (d: Date) => {
  const x = new Date(d);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return ymd(x);
};
const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataBR = (d: string) => d.split("-").reverse().join("/");
const DIAS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
const MOD_LABEL: Record<string, string> = { hora: "Por hora", turno: "Turno", diaria: "Diária" };
const num = (s: string) => {
  const v = parseFloat(s.replace(",", "."));
  return isNaN(v) ? undefined : v;
};

type Aba = "panorama" | "hoje" | "parceiros";

const estadoDe = (a: Agendamento) => (a.checkoutEm ? "finalizado" : a.checkinEm ? "em uso" : "aguardando");
const inicioMin = (a: Agendamento) => a.hora * 60 + a.min;

export default function SublocacaoPage() {
  const { showToast, confirm } = useToast();
  const [aba, setAba] = useState<Aba>("hoje");
  const [papel, setPapel] = useState<string>("");
  const [parceiros, setParceiros] = useState<Profissional[]>([]);
  const [salas, setSalas] = useState<Marcador[]>([]);
  const [semana, setSemana] = useState(segundaDe(new Date()));
  const [reservas, setReservas] = useState<Agendamento[]>([]);
  const hoje = ymd(new Date());

  // Secretária faz check-in/out, mas não mexe em preço (decisão desta sprint).
  const podeEditarPreco = papel !== "secretaria";

  useEffect(() => {
    usuarioAtual().then((u) => setPapel(u?.papel ?? ""));
    (async () => {
      const [profs, marcs] = await Promise.all([DB.profissionais.list(), DB.marcadores.list()]);
      setParceiros(profs.filter((p) => p.tipo === "sublocatario"));
      setSalas(marcs.filter((m) => m.ativo !== false));
    })();
  }, []);

  // Reservas da semana exibida e de hoje (a aba "Hoje" sempre mostra o dia de hoje).
  const carregar = async () => {
    try {
      const de = semana < hoje ? semana : hoje;
      const ate = somaDias(semana, 6) > hoje ? somaDias(semana, 6) : hoje;
      const todas = await DB.agendamentos.doPeriodo(de, ate);
      setReservas(todas.filter((a) => a.status === "sublocacao" && !a.cancelado));
    } catch {
      showToast("Não foi possível carregar as reservas.", "error");
    }
  };
  useEffect(() => {
    carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [semana]);

  const parceiro = (id?: number) => parceiros.find((p) => p.id === id);
  const sala = (id?: number) => salas.find((s) => s.id === id);

  /* ---------- Hoje ---------- */
  const doDia = useMemo(
    () => reservas.filter((a) => a.data === hoje).sort((a, b) => inicioMin(a) - inicioMin(b)),
    [reservas, hoje],
  );

  const checkIn = async (a: Agendamento) => {
    try {
      await DB.agendamentos.registrarUso(a.id!, { checkinEm: new Date().toISOString() });
      await carregar();
      showToast(`Check-in de ${parceiro(a.profissionalId)?.nome ?? "parceiro"} registrado.`, "success");
    } catch {
      showToast("Não foi possível registrar o check-in.", "error");
    }
  };
  const desfazerCheckIn = async (a: Agendamento) => {
    if (!(await confirm("Desfazer o check-in desta reserva?", { okLabel: "Desfazer" }))) return;
    try {
      await DB.agendamentos.registrarUso(a.id!, { checkinEm: null });
      await carregar();
    } catch {
      showToast("Não foi possível desfazer.", "error");
    }
  };

  // Check-in sem reserva: cria a reserva agora (hora, 1h provisória).
  const [semReserva, setSemReserva] = useState(false);
  const [srParceiro, setSrParceiro] = useState("");
  const [srSala, setSrSala] = useState("");
  const abrirSemReserva = () => {
    setSrParceiro("");
    setSrSala(salas.length === 1 ? String(salas[0].id) : "");
    setSemReserva(true);
  };
  const confirmarSemReserva = async () => {
    if (!srParceiro) return showToast("Escolha o parceiro.", "error");
    if (salas.length > 0 && !srSala) return showToast("Escolha a sala.", "error");
    const agora = new Date();
    const ini = agora.getHours() * 60 + agora.getMinutes();
    const salaId = srSala ? Number(srSala) : undefined;
    try {
      const doDiaTodos = await DB.agendamentos.doPeriodo(hoje, hoje);
      const batem = doDiaTodos.filter((x) => {
        if (x.cancelado || salaId == null || x.marcadorId !== salaId) return false;
        return inicioMin(x) < ini + 60 && inicioMin(x) + x.dur > ini;
      });
      if (batem.length > 0) {
        const lista = batem.map((x) => `${hhmm(inicioMin(x))}–${hhmm(inicioMin(x) + x.dur)} · ${x.status === "sublocacao" ? parceiro(x.profissionalId)?.nome ?? "Sublocação" : x.paciente || "Consulta"}`).join("\n");
        if (!(await confirm(`Essa sala já tem reserva nesse horário:\n${lista}\n\nFazer check-in mesmo assim?`, { okLabel: "Fazer check-in" }))) return;
      }
      const nova = await DB.agendamentos.save({
        paciente: "",
        proc: "Por hora",
        data: hoje,
        hora: agora.getHours(),
        min: agora.getMinutes(),
        dur: 60,
        status: "sublocacao",
        sublocacaoModalidade: "hora",
        profissionalId: Number(srParceiro),
        marcadorId: salaId,
        presenca: "agendado",
        obs: "Check-in sem reserva prévia",
      });
      await DB.agendamentos.registrarUso(nova.id!, { checkinEm: agora.toISOString() });
      setSemReserva(false);
      await carregar();
      showToast("Reserva criada e check-in registrado.", "success");
    } catch {
      showToast("Não foi possível criar o check-in.", "error");
    }
  };

  // Check-out: tempo real, valor sugerido (editável).
  const [saindo, setSaindo] = useState<Agendamento | null>(null);
  const [valorTxt, setValorTxt] = useState("");
  const [salvando, setSalvando] = useState(false);
  const minutosReais = (a: Agendamento) => minutosEntre(a.checkinEm!, new Date().toISOString());
  const sugestao = (a: Agendamento) => {
    const p = parceiro(a.profissionalId);
    const precos: PrecosSub = { hora: p?.precoHora, turno: p?.precoTurno, diaria: p?.precoDiaria };
    return valorSugerido({
      modalidade: a.sublocacaoModalidade ?? "hora",
      precos,
      minutosUsados: minutosReais(a),
      minutosReservados: a.dur,
    });
  };
  const abrirCheckOut = (a: Agendamento) => {
    const s = sugestao(a);
    setValorTxt(s.valor != null ? String(s.valor).replace(".", ",") : "");
    setSaindo(a);
  };
  const confirmarCheckOut = async () => {
    if (!saindo) return;
    const valor = num(valorTxt);
    if (valor == null || valor < 0) return showToast("Informe o valor do uso (pode ser 0).", "error");
    setSalvando(true);
    try {
      const usados = minutosReais(saindo);
      const porHora = (saindo.sublocacaoModalidade ?? "hora") === "hora";
      await DB.agendamentos.registrarUso(saindo.id!, {
        checkoutEm: new Date().toISOString(),
        sublocacaoValor: valor,
        // Por hora, a reserva passa a durar o tempo real (em blocos de 30 min); turno/diária mantêm a janela.
        ...(porHora ? { dur: arredondaBloco(usados) } : {}),
      });
      setSaindo(null);
      await carregar();
      showToast("Check-out registrado.", "success");
    } catch {
      showToast("Não foi possível registrar o check-out.", "error");
    } finally {
      setSalvando(false);
    }
  };

  /* ---------- Parceiros ---------- */
  const [edit, setEdit] = useState<Profissional | null>(null);
  const [fNome, setFNome] = useState("");
  const [fTel, setFTel] = useState("");
  const [fCor, setFCor] = useState("#0f766e");
  const [fHora, setFHora] = useState("");
  const [fTurno, setFTurno] = useState("");
  const [fDiaria, setFDiaria] = useState("");
  const [fAtivo, setFAtivo] = useState(true);
  const abrirParceiro = (p?: Profissional) => {
    setEdit(p ?? { nome: "", cor: "#0f766e", ativo: true, tipo: "sublocatario" });
    setFNome(p?.nome ?? "");
    setFTel(p?.telefone ?? "");
    setFCor(p?.cor ?? "#0f766e");
    setFHora(p?.precoHora != null ? String(p.precoHora).replace(".", ",") : "");
    setFTurno(p?.precoTurno != null ? String(p.precoTurno).replace(".", ",") : "");
    setFDiaria(p?.precoDiaria != null ? String(p.precoDiaria).replace(".", ",") : "");
    setFAtivo(p?.ativo ?? true);
  };
  const salvarParceiro = async () => {
    if (!edit) return;
    if (!fNome.trim()) return showToast("Informe o nome do parceiro.", "error");
    const [h, t, d] = [num(fHora), num(fTurno), num(fDiaria)];
    if ([h, t, d].some((v) => v != null && v < 0)) return showToast("Preço não pode ser negativo.", "error");
    try {
      await DB.profissionais.save({
        ...edit,
        nome: fNome.trim(),
        telefone: fTel.trim(),
        cor: fCor,
        ativo: fAtivo,
        tipo: "sublocatario",
        comissaoPercentual: 0,
        // Secretária não altera preço: mantém o que já estava.
        precoHora: podeEditarPreco ? h : edit.precoHora,
        precoTurno: podeEditarPreco ? t : edit.precoTurno,
        precoDiaria: podeEditarPreco ? d : edit.precoDiaria,
      });
      setEdit(null);
      const profs = await DB.profissionais.list();
      setParceiros(profs.filter((p) => p.tipo === "sublocatario"));
      showToast("Parceiro salvo.", "success");
    } catch {
      showToast("Não foi possível salvar o parceiro.", "error");
    }
  };

  /* ---------- Panorama ---------- */
  const dias = Array.from({ length: 7 }, (_, i) => somaDias(semana, i));
  const linhasSala: { id?: number; nome: string }[] = salas.length > 0 ? salas.map((s) => ({ id: s.id, nome: s.nome })) : [{ id: undefined, nome: "Sem sala definida" }];
  const doDiaSala = (data: string, salaId?: number) =>
    reservas.filter((a) => a.data === data && (salas.length === 0 || a.marcadorId === salaId)).sort((a, b) => inicioMin(a) - inicioMin(b));
  const semSala = reservas.filter((a) => salas.length > 0 && (a.marcadorId == null || !sala(a.marcadorId)) && dias.includes(a.data));

  const chip = (a: Agendamento) => {
    const p = parceiro(a.profissionalId);
    const uso = a.checkoutEm ? "✓ " : a.checkinEm ? "● " : "";
    return (
      <Link
        key={a.id}
        href={`/admin/agenda?data=${a.data}`}
        title={`${p?.nome ?? "Parceiro"} · ${MOD_LABEL[a.sublocacaoModalidade ?? "hora"]} · ${hhmm(inicioMin(a))}–${hhmm(inicioMin(a) + a.dur)}`}
        style={{
          display: "block", fontSize: 11, padding: "3px 6px", marginBottom: 3, borderRadius: 6,
          borderLeft: `4px solid ${p?.cor ?? "#0f766e"}`, background: "var(--bg2)", color: "var(--text)", textDecoration: "none",
        }}
      >
        <strong>{uso}{p?.nome ?? "Parceiro"}</strong>
        <br />
        {hhmm(inicioMin(a))}–{hhmm(inicioMin(a) + a.dur)}
      </Link>
    );
  };

  return (
    <>
      <Topbar title="Sublocação de salas" />
      <main className="page-content">
        <div style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap" }}>
          {([["hoje", "Reservas de hoje"], ["panorama", "Panorama da semana"], ["parceiros", "Profissionais parceiros"]] as [Aba, string][]).map(([k, label]) => (
            <button key={k} className={`btn ${aba === k ? "btn-primary" : "btn-outline"}`} onClick={() => setAba(k)}>{label}</button>
          ))}
        </div>

        {aba === "hoje" && (
          <div className="card">
            <div className="card-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span className="card-title">Hoje, {dataBR(hoje)}</span>
              <button className="btn btn-primary btn-sm" onClick={abrirSemReserva} disabled={parceiros.filter((p) => p.ativo).length === 0}>
                Check-in sem reserva
              </button>
            </div>
            {doDia.length === 0 ? (
              <EmptyState title="Nenhuma reserva de sala hoje" hint="Reserve na Agenda (Nova reserva de sala) ou faça um check-in sem reserva." />
            ) : (
              <div className="table-wrapper">
                <table>
                  <thead>
                    <tr><th>Horário</th><th>Parceiro</th><th>Sala</th><th>Modalidade</th><th>Situação</th><th>Valor</th><th>Ações</th></tr>
                  </thead>
                  <tbody>
                    {doDia.map((a) => {
                      const st = estadoDe(a);
                      return (
                        <tr key={a.id}>
                          <td>{hhmm(inicioMin(a))}–{hhmm(inicioMin(a) + a.dur)}</td>
                          <td><strong>{parceiro(a.profissionalId)?.nome ?? "—"}</strong></td>
                          <td>{sala(a.marcadorId)?.nome ?? "—"}</td>
                          <td>{MOD_LABEL[a.sublocacaoModalidade ?? "hora"]}</td>
                          <td>
                            <span className={`badge ${st === "em uso" ? "badge-success" : st === "finalizado" ? "badge-info" : "badge-warning"}`}>
                              {st === "em uso" ? "● em uso" : st}
                            </span>
                          </td>
                          <td>{a.sublocacaoValor != null ? brl(a.sublocacaoValor) : "—"}</td>
                          <td>
                            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                              {st === "aguardando" && <button className="btn btn-primary btn-sm" onClick={() => checkIn(a)}>Check-in</button>}
                              {st === "em uso" && (
                                <>
                                  <button className="btn btn-primary btn-sm" onClick={() => abrirCheckOut(a)}>Check-out</button>
                                  <button className="btn btn-outline btn-sm" onClick={() => desfazerCheckIn(a)}>Desfazer</button>
                                </>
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
            <p style={{ fontSize: 12, color: "var(--text-muted)", padding: "10px 14px 14px" }}>
              Cobrança (link, QR Code e WhatsApp) e baixa no caixa chegam na próxima etapa. O valor do uso fica guardado no check-out.
            </p>
          </div>
        )}

        {aba === "panorama" && (
          <div className="card">
            <div className="card-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
              <span className="card-title">{dataBR(dias[0])} a {dataBR(dias[6])}</span>
              <div style={{ display: "flex", gap: 6 }}>
                <button className="btn btn-outline btn-sm" onClick={() => setSemana(somaDias(semana, -7))}>‹ Semana anterior</button>
                <button className="btn btn-outline btn-sm" onClick={() => setSemana(segundaDe(new Date()))}>Hoje</button>
                <button className="btn btn-outline btn-sm" onClick={() => setSemana(somaDias(semana, 7))}>Próxima ›</button>
              </div>
            </div>
            <div className="table-wrapper">
              <table>
                <thead>
                  <tr>
                    <th>Sala</th>
                    {dias.map((d, i) => (<th key={d} style={d === hoje ? { color: "var(--primary)" } : undefined}>{DIAS[i]} {dataBR(d).slice(0, 5)}</th>))}
                  </tr>
                </thead>
                <tbody>
                  {linhasSala.map((l) => (
                    <tr key={l.id ?? "sem"}>
                      <td style={{ fontWeight: 600 }}>{l.nome}</td>
                      {dias.map((d) => (<td key={d} style={{ verticalAlign: "top", minWidth: 110 }}>{doDiaSala(d, l.id).map(chip)}</td>))}
                    </tr>
                  ))}
                  {semSala.length > 0 && (
                    <tr>
                      <td style={{ fontWeight: 600 }}>Sem sala</td>
                      {dias.map((d) => (<td key={d} style={{ verticalAlign: "top" }}>{semSala.filter((a) => a.data === d).map(chip)}</td>))}
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <p style={{ fontSize: 12, color: "var(--text-muted)", padding: "10px 14px 14px" }}>Clique numa reserva para abrir a semana dela na Agenda. ● em uso · ✓ finalizado.</p>
          </div>
        )}

        {aba === "parceiros" && (
          <div className="card">
            <div className="card-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span className="card-title">Profissionais parceiros</span>
              <button className="btn btn-primary btn-sm" onClick={() => abrirParceiro()}>+ Novo parceiro</button>
            </div>
            {parceiros.length === 0 ? (
              <EmptyState title="Nenhum parceiro cadastrado" hint="Cadastre o dentista que aluga sala, com telefone e preços." />
            ) : (
              <div className="table-wrapper">
                <table>
                  <thead>
                    <tr><th>Nome</th><th>Telefone</th><th>Hora</th><th>Turno</th><th>Diária</th><th>Situação</th><th></th></tr>
                  </thead>
                  <tbody>
                    {parceiros.map((p) => (
                      <tr key={p.id}>
                        <td><span style={{ display: "inline-block", width: 10, height: 10, borderRadius: "50%", background: p.cor, marginRight: 8 }} /><strong>{p.nome}</strong></td>
                        <td>{p.telefone || "—"}</td>
                        <td>{p.precoHora != null ? brl(p.precoHora) : "—"}</td>
                        <td>{p.precoTurno != null ? brl(p.precoTurno) : "—"}</td>
                        <td>{p.precoDiaria != null ? brl(p.precoDiaria) : "—"}</td>
                        <td><span className={`badge ${p.ativo ? "badge-success" : "badge-warning"}`}>{p.ativo ? "Ativo" : "Inativo"}</span></td>
                        <td><button className="btn btn-outline btn-sm" onClick={() => abrirParceiro(p)}>Editar</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Check-in sem reserva */}
        {semReserva && (
          <div className="modal-overlay open" onClick={(e) => e.target === e.currentTarget && setSemReserva(false)}>
            <div className="modal" style={{ maxWidth: 440 }}>
              <div className="modal-header">
                <span className="modal-title">Check-in sem reserva</span>
                <button className="modal-close" onClick={() => setSemReserva(false)}>×</button>
              </div>
              <div className="modal-body">
                <p style={{ fontSize: 13, color: "var(--text-muted)", marginBottom: 12 }}>Cria a reserva agora (por hora, 1h provisória) e já registra a entrada. O tempo real vale no check-out.</p>
                <div className="form-group">
                  <label className="form-label">Parceiro *</label>
                  <select className="form-control" value={srParceiro} onChange={(e) => setSrParceiro(e.target.value)}>
                    <option value="">Escolha…</option>
                    {parceiros.filter((p) => p.ativo).map((p) => (<option key={p.id} value={p.id}>{p.nome}</option>))}
                  </select>
                </div>
                {salas.length > 0 && (
                  <div className="form-group">
                    <label className="form-label">Sala *</label>
                    <select className="form-control" value={srSala} onChange={(e) => setSrSala(e.target.value)}>
                      <option value="">Escolha…</option>
                      {salas.map((s) => (<option key={s.id} value={s.id}>{s.nome}</option>))}
                    </select>
                  </div>
                )}
              </div>
              <div className="modal-footer">
                <button className="btn btn-outline" onClick={() => setSemReserva(false)}>Cancelar</button>
                <button className="btn btn-primary" onClick={confirmarSemReserva}>Fazer check-in</button>
              </div>
            </div>
          </div>
        )}

        {/* Check-out */}
        {saindo && (() => {
          const s = sugestao(saindo);
          const usados = minutosReais(saindo);
          return (
            <div className="modal-overlay open" onClick={(e) => e.target === e.currentTarget && setSaindo(null)}>
              <div className="modal" style={{ maxWidth: 440 }}>
                <div className="modal-header">
                  <span className="modal-title">Check-out — {parceiro(saindo.profissionalId)?.nome}</span>
                  <button className="modal-close" onClick={() => setSaindo(null)}>×</button>
                </div>
                <div className="modal-body">
                  <p style={{ fontSize: 13, marginBottom: 6 }}>
                    Tempo de uso: <strong>{Math.floor(usados / 60)}h{String(usados % 60).padStart(2, "0")}</strong> · {MOD_LABEL[saindo.sublocacaoModalidade ?? "hora"]} · sala {sala(saindo.marcadorId)?.nome ?? "—"}
                  </p>
                  <p style={{ fontSize: 13, color: "var(--text-muted)", marginBottom: 12 }}>
                    {s.valor != null ? `Sugestão: ${brl(s.valor)} (${s.detalhe}).` : s.detalhe} Tempo cobrado em blocos de 30 min.
                  </p>
                  <div className="form-group">
                    <label className="form-label">Valor do uso (R$) *</label>
                    <input className="form-control" inputMode="decimal" value={valorTxt} onChange={(e) => setValorTxt(e.target.value)} placeholder="0,00" />
                  </div>
                </div>
                <div className="modal-footer">
                  <button className="btn btn-outline" onClick={() => setSaindo(null)}>Cancelar</button>
                  <button className="btn btn-primary" onClick={confirmarCheckOut} disabled={salvando}>Registrar check-out</button>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Parceiro */}
        {edit && (
          <div className="modal-overlay open" onClick={(e) => e.target === e.currentTarget && setEdit(null)}>
            <div className="modal" style={{ maxWidth: 480 }}>
              <div className="modal-header">
                <span className="modal-title">{edit.id ? "Editar parceiro" : "Novo parceiro"}</span>
                <button className="modal-close" onClick={() => setEdit(null)}>×</button>
              </div>
              <div className="modal-body">
                <div className="form-group">
                  <label className="form-label">Nome *</label>
                  <input className="form-control" value={fNome} onChange={(e) => setFNome(e.target.value)} />
                </div>
                <div className="form-row form-row-2">
                  <div className="form-group">
                    <label className="form-label">Telefone (WhatsApp)</label>
                    <input className="form-control" value={fTel} onChange={(e) => setFTel(e.target.value)} placeholder="(00) 00000-0000" />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Cor na agenda</label>
                    <input type="color" className="form-control" value={fCor} onChange={(e) => setFCor(e.target.value)} />
                  </div>
                </div>
                {podeEditarPreco ? (
                  <div className="form-row form-row-3" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10 }}>
                    <div className="form-group"><label className="form-label">Hora (R$)</label><input className="form-control" inputMode="decimal" value={fHora} onChange={(e) => setFHora(e.target.value)} /></div>
                    <div className="form-group"><label className="form-label">Turno (R$)</label><input className="form-control" inputMode="decimal" value={fTurno} onChange={(e) => setFTurno(e.target.value)} /></div>
                    <div className="form-group"><label className="form-label">Diária (R$)</label><input className="form-control" inputMode="decimal" value={fDiaria} onChange={(e) => setFDiaria(e.target.value)} /></div>
                  </div>
                ) : (
                  <p style={{ fontSize: 12, color: "var(--text-muted)" }}>Preços só podem ser alterados pela administração.</p>
                )}
                <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13 }}>
                  <input type="checkbox" checked={fAtivo} onChange={(e) => setFAtivo(e.target.checked)} /> Ativo (aparece nas reservas)
                </label>
              </div>
              <div className="modal-footer">
                <button className="btn btn-outline" onClick={() => setEdit(null)}>Cancelar</button>
                <button className="btn btn-primary" onClick={salvarParceiro}>Salvar</button>
              </div>
            </div>
          </div>
        )}
      </main>
    </>
  );
}
