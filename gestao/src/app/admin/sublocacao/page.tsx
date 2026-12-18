"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { DB, usuarioAtual } from "@/lib/db";
import { Agendamento, CobrancaSublocacao, Marcador, Profissional } from "@/lib/types";
import { FORMAS_PAGAMENTO } from "@/lib/dinheiro";
import QRCode from "qrcode";
import { minutosEntre, valorSugerido, tempoCobrado, PrecosSub, PRECO_PADRAO } from "@/lib/sublocacao";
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

type Aba = "panorama" | "hoje" | "parceiros" | "historico";

type Estado = "aguardando" | "em uso" | "finalizado" | "cobrado" | "pago";
const estadoDe = (a: Agendamento, cob?: CobrancaSublocacao): Estado =>
  cob?.status === "paga" ? "pago" : cob?.status === "aberta" ? "cobrado" : a.checkoutEm ? "finalizado" : a.checkinEm ? "em uso" : "aguardando";
const BADGE: Record<Estado, string> = {
  aguardando: "badge-warning", "em uso": "badge-success", finalizado: "badge-info", cobrado: "badge-warning", pago: "badge-success",
};
const inicioMin = (a: Agendamento) => a.hora * 60 + a.min;

export default function SublocacaoPage() {
  const { showToast, confirm } = useToast();
  const [aba, setAba] = useState<Aba>("hoje");
  const [papel, setPapel] = useState<string>("");
  const [parceiros, setParceiros] = useState<Profissional[]>([]);
  const [salas, setSalas] = useState<Marcador[]>([]);
  const [semana, setSemana] = useState(segundaDe(new Date()));
  const [reservas, setReservas] = useState<Agendamento[]>([]);
  const [cobrancas, setCobrancas] = useState<CobrancaSublocacao[]>([]);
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
      // Semana exibida + últimos 60 dias (usos finalizados ainda sem pagamento).
      const ini60 = somaDias(hoje, -60);
      const de = semana < ini60 ? semana : ini60;
      const ate = somaDias(semana, 6) > hoje ? somaDias(semana, 6) : hoje;
      const todas = (await DB.agendamentos.doPeriodo(de, ate)).filter((a) => a.status === "sublocacao" && !a.cancelado);
      const cobs = await DB.cobrancasSub.porAgendamentos(todas.map((a) => a.id!).filter(Boolean));
      setReservas(todas);
      setCobrancas(cobs);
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

  // Cobrança vigente (não cancelada) de cada uso.
  const cobDe = (a: Agendamento) => cobrancas.find((c) => c.agendamentoId === a.id && c.status !== "cancelada");

  /* ---------- Hoje ---------- */
  const doDia = useMemo(
    () => reservas.filter((a) => a.data === hoje).sort((a, b) => inicioMin(a) - inicioMin(b)),
    [reservas, hoje],
  );
  // Dias anteriores: usos finalizados ainda não pagos (não deixar cobrança esquecida).
  const pendentesAnteriores = reservas
    .filter((a) => a.data < hoje && a.checkoutEm && cobDe(a)?.status !== "paga")
    .sort((a, b) => (a.data + hhmm(inicioMin(a))).localeCompare(b.data + hhmm(inicioMin(a))));

  /* ---------- Cobrança ---------- */
  const [cobrando, setCobrando] = useState<Agendamento | null>(null);
  const [cobValorTxt, setCobValorTxt] = useState("");
  const [linkAberto, setLinkAberto] = useState<{ cob: CobrancaSublocacao; url: string; mock: boolean; qr: string } | null>(null);
  const [pagando, setPagando] = useState<{ a: Agendamento; cob?: CobrancaSublocacao } | null>(null);
  const [pgForma, setPgForma] = useState("PIX");
  const [pgData, setPgData] = useState(hoje);
  const descricaoUso = (a: Agendamento) =>
    `Sublocação ${sala(a.marcadorId)?.nome ?? "sala"} ${dataBR(a.data).slice(0, 5)} — ${parceiro(a.profissionalId)?.nome ?? "parceiro"}`;

  const abrirCobrar = (a: Agendamento) => {
    setCobValorTxt(a.sublocacaoValor != null ? String(a.sublocacaoValor).replace(".", ",") : "");
    setCobrando(a);
  };
  // Cria a cobrança (uma por uso; o banco recusa a 2ª).
  const criarCobranca = async (a: Agendamento, valor: number): Promise<CobrancaSublocacao | null> => {
    try {
      return await DB.cobrancasSub.criar({ agendamentoId: a.id!, profissionalId: a.profissionalId, valor, descricao: descricaoUso(a) });
    } catch (e) {
      const dup = (e as { code?: string })?.code === "23505";
      showToast(dup ? "Este uso já tem cobrança." : "Não foi possível criar a cobrança.", "error");
      await carregar();
      return null;
    }
  };
  const mostrarLink = async (cob: CobrancaSublocacao, url: string, mock: boolean) => {
    let qr = "";
    try { qr = await QRCode.toDataURL(url, { width: 260, margin: 1 }); } catch { qr = ""; }
    setLinkAberto({ cob, url, mock, qr });
  };
  const gerarLink = async (cob: CobrancaSublocacao) => {
    if (cob.pagtoLink) return mostrarLink(cob, cob.pagtoLink, cob.pagtoLink.includes("/demo?"));
    try {
      const res = await fetch("/api/pagamentos/link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cobrancaSubId: cob.id }),
      });
      const j = await res.json();
      if (!res.ok || !j.url) return showToast(j.error || "Não foi possível gerar o link.", "error");
      await carregar();
      await mostrarLink({ ...cob, pagtoLink: j.url }, j.url, !!j.mock);
    } catch {
      showToast("Não foi possível gerar o link.", "error");
    }
  };
  const confirmarCobrar = async (modo: "link" | "pago") => {
    if (!cobrando) return;
    const valor = num(cobValorTxt);
    if (valor == null || valor < 0) return showToast("Informe o valor.", "error");
    if (modo === "link" && valor === 0) return showToast("Valor zero não gera link de pagamento.", "error");
    const a = cobrando;
    const cob = await criarCobranca(a, valor);
    setCobrando(null);
    if (!cob) return;
    await carregar();
    if (modo === "link") await gerarLink(cob);
    else { setPgForma("PIX"); setPgData(hoje); setPagando({ a, cob }); }
  };
  const whatsapp = (a: Agendamento, cob: CobrancaSublocacao, url?: string) => {
    const tel = (parceiro(a.profissionalId)?.telefone ?? "").replace(/\D/g, "");
    if (!tel) return showToast("Parceiro sem telefone. Cadastre na aba Profissionais parceiros.", "error");
    const primeiro = (parceiro(a.profissionalId)?.nome ?? "").split(" ").filter((x) => !/^dr/i.test(x))[0] ?? "";
    const link = url ?? cob.pagtoLink;
    const msg = `Olá${primeiro ? " " + primeiro : ""}! Segue o valor do uso da sala em ${dataBR(a.data)}: ${brl(cob.valor)}.${link ? ` Link para pagamento (Pix ou cartão): ${link}` : ""}`;
    const fone = tel.length <= 11 ? `55${tel}` : tel;
    window.open(`https://wa.me/${fone}?text=${encodeURIComponent(msg)}`, "_blank", "noopener,noreferrer");
  };
  const abrirPagar = (a: Agendamento) => {
    setPgForma("PIX");
    setPgData(hoje);
    setPagando({ a, cob: cobDe(a) });
  };
  const confirmarPagar = async () => {
    if (!pagando) return;
    if (!pgData) return showToast("Informe a data do pagamento.", "error");
    try {
      let cob = pagando.cob;
      if (!cob) {
        cob = (await criarCobranca(pagando.a, pagando.a.sublocacaoValor ?? 0)) ?? undefined;
        if (!cob) return;
      }
      await DB.cobrancasSub.marcarPaga(cob.id!, pgData, pgForma);
      setPagando(null);
      setLinkAberto(null);
      await carregar();
      showToast("Pagamento registrado. A receita entrou no caixa.", "success");
    } catch {
      showToast("Não foi possível registrar o pagamento.", "error");
    }
  };
  const desfazerPago = async (a: Agendamento) => {
    const cob = cobDe(a);
    if (!cob?.id) return;
    if (!(await confirm("Desfazer o pagamento? A receita sai do caixa e a cobrança volta a ficar em aberto.", { okLabel: "Desfazer" }))) return;
    try { await DB.cobrancasSub.desfazerPagamento(cob.id); await carregar(); showToast("Pagamento desfeito.", "success"); }
    catch { showToast("Não foi possível desfazer.", "error"); }
  };
  const cancelarCob = async (a: Agendamento) => {
    const cob = cobDe(a);
    if (!cob?.id) return;
    if (!(await confirm("Cancelar esta cobrança? O link deixa de valer para o controle (avise o parceiro).", { danger: true, okLabel: "Cancelar cobrança" }))) return;
    try { await DB.cobrancasSub.cancelar(cob.id); await carregar(); showToast("Cobrança cancelada.", "success"); }
    catch { showToast("Não foi possível cancelar.", "error"); }
  };

  // Botões por estado (aba de hoje e pendentes anteriores).
  const acoes = (a: Agendamento) => {
    const cob = cobDe(a);
    const st = estadoDe(a, cob);
    return (
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {st === "aguardando" && <button className="btn btn-primary btn-sm" onClick={() => checkIn(a)}>Check-in</button>}
        {st === "em uso" && (
          <>
            <button className="btn btn-primary btn-sm" onClick={() => abrirCheckOut(a)}>Check-out</button>
            <button className="btn btn-outline btn-sm" onClick={() => desfazerCheckIn(a)}>Desfazer</button>
          </>
        )}
        {st === "finalizado" && (
          <>
            <button className="btn btn-primary btn-sm" onClick={() => abrirCobrar(a)}>Cobrar</button>
            <button className="btn btn-outline btn-sm" onClick={() => abrirPagar(a)}>Marcar como pago</button>
          </>
        )}
        {st === "cobrado" && cob && (
          <>
            <button className="btn btn-outline btn-sm" onClick={() => gerarLink(cob)}>{cob.pagtoLink ? "Link / QR" : "Gerar link"}</button>
            <button className="btn btn-sm" style={{ background: "#25D366", color: "#fff" }} onClick={() => whatsapp(a, cob)}>WhatsApp</button>
            <button className="btn btn-primary btn-sm" onClick={() => abrirPagar(a)}>Marcar como pago</button>
            <button className="btn btn-outline btn-sm" onClick={() => cancelarCob(a)}>Cancelar</button>
          </>
        )}
        {st === "pago" && podeEditarPreco && <button className="btn btn-outline btn-sm" onClick={() => desfazerPago(a)}>Desfazer pagamento</button>}
      </div>
    );
  };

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
    setValorTxt(String(s.valor).replace(".", ","));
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
        // Por hora, a reserva passa a durar o tempo cobrado (exato, mín. 1 h); turno/diária mantêm a janela.
        ...(porHora ? { dur: tempoCobrado(usados) } : {}),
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

  /* ---------- Histórico de faturamento (não aparece para a secretária) ---------- */
  const [mes, setMes] = useState(hoje.slice(0, 7));
  const [hist, setHist] = useState<{ usos: Agendamento[]; cobs: CobrancaSublocacao[] } | null>(null);
  useEffect(() => {
    if (aba !== "historico") return;
    (async () => {
      try {
        const [y, m] = mes.split("-").map(Number);
        const fim = ymd(new Date(y, m, 0));
        const usos = (await DB.agendamentos.doPeriodo(`${mes}-01`, fim)).filter((a) => a.status === "sublocacao" && !a.cancelado);
        const cobs = await DB.cobrancasSub.porAgendamentos(usos.map((a) => a.id!).filter(Boolean));
        setHist({ usos, cobs });
      } catch {
        showToast("Não foi possível carregar o histórico.", "error");
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aba, mes]);
  const linhasHist = useMemo(() => {
    if (!hist) return [];
    const porProf = new Map<number, { nome: string; usos: number; minutos: number; cobrado: number; pago: number; aberto: number; semCobranca: number }>();
    for (const a of hist.usos) {
      if (!a.checkoutEm) continue;
      const id = a.profissionalId ?? 0;
      const l = porProf.get(id) ?? { nome: parceiro(a.profissionalId)?.nome ?? "Sem parceiro", usos: 0, minutos: 0, cobrado: 0, pago: 0, aberto: 0, semCobranca: 0 };
      l.usos += 1;
      l.minutos += a.dur;
      const cob = hist.cobs.find((c) => c.agendamentoId === a.id && c.status !== "cancelada");
      if (cob) {
        l.cobrado += cob.valor;
        if (cob.status === "paga") l.pago += cob.valor; else l.aberto += cob.valor;
      } else {
        l.semCobranca += a.sublocacaoValor ?? 0;
      }
      porProf.set(id, l);
    }
    return [...porProf.values()].sort((a, b) => a.nome.localeCompare(b.nome));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hist, parceiros]);
  const exportarCSV = () => {
    const cab = ["Parceiro", "Usos", "Horas", "Cobrado", "Pago", "Em aberto", "Sem cobrança"];
    const f = (v: number) => v.toFixed(2).replace(".", ",");
    const linhas = linhasHist.map((l) => [l.nome, String(l.usos), (l.minutos / 60).toFixed(1).replace(".", ","), f(l.cobrado), f(l.pago), f(l.aberto), f(l.semCobranca)]);
    const csv = [cab, ...linhas].map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(";")).join("\n");
    const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const el = document.createElement("a");
    el.href = url;
    el.download = `sublocacao-${mes}.csv`;
    el.click();
    URL.revokeObjectURL(url);
  };

  /* ---------- Panorama ---------- */
  const dias = Array.from({ length: 7 }, (_, i) => somaDias(semana, i));
  const linhasSala: { id?: number; nome: string }[] = salas.length > 0 ? salas.map((s) => ({ id: s.id, nome: s.nome })) : [{ id: undefined, nome: "Sem sala definida" }];
  const doDiaSala = (data: string, salaId?: number) =>
    reservas.filter((a) => a.data === data && (salas.length === 0 || a.marcadorId === salaId)).sort((a, b) => inicioMin(a) - inicioMin(b));
  const semSala = reservas.filter((a) => salas.length > 0 && (a.marcadorId == null || !sala(a.marcadorId)) && dias.includes(a.data));

  const chip = (a: Agendamento) => {
    const p = parceiro(a.profissionalId);
    const st = estadoDe(a, cobDe(a));
    const uso = st === "pago" ? "$ " : a.checkoutEm ? "✓ " : a.checkinEm ? "● " : "";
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
          {([["hoje", "Reservas de hoje"], ["panorama", "Panorama da semana"], ["parceiros", "Profissionais parceiros"], ...(podeEditarPreco && papel ? [["historico", "Histórico de faturamento"]] : [])] as [Aba, string][]).map(([k, label]) => (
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
                      const cob = cobDe(a);
                      const st = estadoDe(a, cob);
                      return (
                        <tr key={a.id}>
                          <td>{hhmm(inicioMin(a))}–{hhmm(inicioMin(a) + a.dur)}</td>
                          <td><strong>{parceiro(a.profissionalId)?.nome ?? "—"}</strong></td>
                          <td>{sala(a.marcadorId)?.nome ?? "—"}</td>
                          <td>{MOD_LABEL[a.sublocacaoModalidade ?? "hora"]}</td>
                          <td><span className={`badge ${BADGE[st]}`}>{st === "em uso" ? "● em uso" : st}</span></td>
                          <td>{cob ? brl(cob.valor) : a.sublocacaoValor != null ? brl(a.sublocacaoValor) : "—"}</td>
                          <td>{acoes(a)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {aba === "hoje" && pendentesAnteriores.length > 0 && (
          <div className="card" style={{ marginTop: 16 }}>
            <div className="card-header"><span className="card-title">Dias anteriores sem pagamento</span></div>
            <div className="table-wrapper">
              <table>
                <thead><tr><th>Data</th><th>Parceiro</th><th>Sala</th><th>Situação</th><th>Valor</th><th>Ações</th></tr></thead>
                <tbody>
                  {pendentesAnteriores.map((a) => {
                    const cob = cobDe(a);
                    const st = estadoDe(a, cob);
                    return (
                      <tr key={a.id}>
                        <td>{dataBR(a.data)} {hhmm(inicioMin(a))}</td>
                        <td><strong>{parceiro(a.profissionalId)?.nome ?? "—"}</strong></td>
                        <td>{sala(a.marcadorId)?.nome ?? "—"}</td>
                        <td><span className={`badge ${BADGE[st]}`}>{st}</span></td>
                        <td>{cob ? brl(cob.valor) : a.sublocacaoValor != null ? brl(a.sublocacaoValor) : "—"}</td>
                        <td>{acoes(a)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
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
            <p style={{ fontSize: 12, color: "var(--text-muted)", padding: "10px 14px 14px" }}>Clique numa reserva para abrir a semana dela na Agenda. ● em uso · ✓ finalizado · $ pago.</p>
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
                        <td>{brl(p.precoHora ?? PRECO_PADRAO.hora)}{p.precoHora == null && <small style={{ color: "var(--text-muted)" }}> padrão</small>}</td>
                        <td>{brl(p.precoTurno ?? PRECO_PADRAO.turno)}{p.precoTurno == null && <small style={{ color: "var(--text-muted)" }}> padrão</small>}</td>
                        <td>{brl(p.precoDiaria ?? PRECO_PADRAO.diaria)}{p.precoDiaria == null && <small style={{ color: "var(--text-muted)" }}> padrão</small>}</td>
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

        {aba === "historico" && podeEditarPreco && (
          <div className="card">
            <div className="card-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
              <span className="card-title">Faturamento por parceiro</span>
              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <input type="month" className="form-control" style={{ width: 160 }} value={mes} onChange={(e) => e.target.value && setMes(e.target.value)} />
                <button className="btn btn-outline btn-sm" onClick={exportarCSV} disabled={linhasHist.length === 0}>Exportar CSV</button>
                <button className="btn btn-outline btn-sm" onClick={() => window.print()} disabled={linhasHist.length === 0}>Imprimir / PDF</button>
              </div>
            </div>
            {!hist ? (
              <p style={{ padding: 14, color: "var(--text-muted)" }}>Carregando…</p>
            ) : linhasHist.length === 0 ? (
              <EmptyState title="Nenhum uso finalizado neste mês" hint="Só entram usos com check-out registrado." />
            ) : (
              <div className="table-wrapper">
                <table>
                  <thead><tr><th>Parceiro</th><th>Usos</th><th>Horas</th><th>Cobrado</th><th>Pago</th><th>Em aberto</th><th>Sem cobrança</th></tr></thead>
                  <tbody>
                    {linhasHist.map((l) => (
                      <tr key={l.nome}>
                        <td><strong>{l.nome}</strong></td>
                        <td>{l.usos}</td>
                        <td>{(l.minutos / 60).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}h</td>
                        <td>{brl(l.cobrado)}</td>
                        <td>{brl(l.pago)}</td>
                        <td style={l.aberto > 0 ? { color: "var(--danger, #dc2626)", fontWeight: 600 } : undefined}>{brl(l.aberto)}</td>
                        <td>{brl(l.semCobranca)}</td>
                      </tr>
                    ))}
                    <tr style={{ fontWeight: 700 }}>
                      <td>Total</td>
                      <td>{linhasHist.reduce((s2, l) => s2 + l.usos, 0)}</td>
                      <td>{(linhasHist.reduce((s2, l) => s2 + l.minutos, 0) / 60).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}h</td>
                      <td>{brl(linhasHist.reduce((s2, l) => s2 + l.cobrado, 0))}</td>
                      <td>{brl(linhasHist.reduce((s2, l) => s2 + l.pago, 0))}</td>
                      <td>{brl(linhasHist.reduce((s2, l) => s2 + l.aberto, 0))}</td>
                      <td>{brl(linhasHist.reduce((s2, l) => s2 + l.semCobranca, 0))}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
            <p style={{ fontSize: 12, color: "var(--text-muted)", padding: "10px 14px 14px" }}>
              Mês pela data do uso. &quot;Pago&quot; já está no caixa (categoria Sublocação), lançado uma única vez. &quot;Sem cobrança&quot; = valor do check-out ainda não cobrado.
            </p>
          </div>
        )}

        {/* Cobrar */}
        {cobrando && (
          <div className="modal-overlay open" onClick={(e) => e.target === e.currentTarget && setCobrando(null)}>
            <div className="modal" style={{ maxWidth: 440 }}>
              <div className="modal-header">
                <span className="modal-title">Cobrar — {parceiro(cobrando.profissionalId)?.nome}</span>
                <button className="modal-close" onClick={() => setCobrando(null)}>×</button>
              </div>
              <div className="modal-body">
                <p style={{ fontSize: 13, color: "var(--text-muted)", marginBottom: 12 }}>{descricaoUso(cobrando)}</p>
                <div className="form-group">
                  <label className="form-label">Valor (R$) *</label>
                  <input className="form-control" inputMode="decimal" value={cobValorTxt} onChange={(e) => setCobValorTxt(e.target.value)} />
                </div>
                <p style={{ fontSize: 12, color: "var(--text-muted)" }}>&quot;Gerar link e QR&quot; cria o link de pagamento (Pix ou cartão). Se ele já pagou na hora, use &quot;Já pagou&quot;.</p>
              </div>
              <div className="modal-footer">
                <button className="btn btn-outline" onClick={() => confirmarCobrar("pago")}>Já pagou</button>
                <button className="btn btn-primary" onClick={() => confirmarCobrar("link")}>Gerar link e QR</button>
              </div>
            </div>
          </div>
        )}

        {/* Link + QR */}
        {linkAberto && (() => {
          const a = reservas.find((r) => r.id === linkAberto.cob.agendamentoId);
          return (
            <div className="modal-overlay open" onClick={(e) => e.target === e.currentTarget && setLinkAberto(null)}>
              <div className="modal" style={{ maxWidth: 420 }}>
                <div className="modal-header">
                  <span className="modal-title">Pagamento — {brl(linkAberto.cob.valor)}</span>
                  <button className="modal-close" onClick={() => setLinkAberto(null)}>×</button>
                </div>
                <div className="modal-body" style={{ textAlign: "center" }}>
                  {linkAberto.mock && (
                    <div style={{ fontSize: 12, background: "#fef3c7", color: "#92400e", borderRadius: 8, padding: "8px 10px", marginBottom: 12, textAlign: "left" }}>
                      Modo demonstração: a InfiniteTag não está cadastrada em Configurações › Minha Clínica. Este link não cobra nada.
                    </div>
                  )}
                  {linkAberto.qr ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={linkAberto.qr} alt="QR Code do pagamento" width={240} height={240} style={{ margin: "0 auto 10px" }} />
                  ) : (
                    <p style={{ color: "var(--text-muted)" }}>Não foi possível gerar o QR Code.</p>
                  )}
                  <p style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 8 }}>O parceiro aponta a câmera e escolhe Pix ou cartão.</p>
                  <input className="form-control" readOnly value={linkAberto.url} onFocus={(e) => e.target.select()} />
                </div>
                <div className="modal-footer" style={{ flexWrap: "wrap" }}>
                  <button className="btn btn-outline" onClick={() => { navigator.clipboard?.writeText(linkAberto.url); showToast("Link copiado.", "success"); }}>Copiar link</button>
                  {a && <button className="btn" style={{ background: "#25D366", color: "#fff" }} onClick={() => whatsapp(a, linkAberto.cob, linkAberto.url)}>WhatsApp</button>}
                  {a && <button className="btn btn-primary" onClick={() => { setLinkAberto(null); abrirPagar(a); }}>Marcar como pago</button>}
                </div>
              </div>
            </div>
          );
        })()}

        {/* Marcar como pago */}
        {pagando && (
          <div className="modal-overlay open" onClick={(e) => e.target === e.currentTarget && setPagando(null)}>
            <div className="modal" style={{ maxWidth: 420 }}>
              <div className="modal-header">
                <span className="modal-title">Registrar pagamento</span>
                <button className="modal-close" onClick={() => setPagando(null)}>×</button>
              </div>
              <div className="modal-body">
                <p style={{ fontSize: 13, marginBottom: 12 }}>
                  {descricaoUso(pagando.a)} · <strong>{brl(pagando.cob?.valor ?? pagando.a.sublocacaoValor ?? 0)}</strong>
                </p>
                <div className="form-row form-row-2">
                  <div className="form-group">
                    <label className="form-label">Forma</label>
                    <select className="form-control" value={pgForma} onChange={(e) => setPgForma(e.target.value)}>
                      {FORMAS_PAGAMENTO.map((f) => (<option key={f} value={f}>{f}</option>))}
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Data do pagamento</label>
                    <input type="date" className="form-control" value={pgData} max={hoje} onChange={(e) => setPgData(e.target.value)} />
                  </div>
                </div>
                <p style={{ fontSize: 12, color: "var(--text-muted)" }}>A receita entra no caixa (categoria Sublocação) nesta data.</p>
              </div>
              <div className="modal-footer">
                <button className="btn btn-outline" onClick={() => setPagando(null)}>Cancelar</button>
                <button className="btn btn-primary" onClick={confirmarPagar}>Confirmar pagamento</button>
              </div>
            </div>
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
                    Sugestão: {brl(s.valor)} ({s.detalhe}). Cobrado pelo tempo exato, mínimo de 1 hora.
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
                    <div className="form-group"><label className="form-label">Hora (R$)</label><input className="form-control" inputMode="decimal" value={fHora} onChange={(e) => setFHora(e.target.value)} placeholder={`padrão ${PRECO_PADRAO.hora}`} /></div>
                    <div className="form-group"><label className="form-label">Turno (R$)</label><input className="form-control" inputMode="decimal" value={fTurno} onChange={(e) => setFTurno(e.target.value)} placeholder={`padrão ${PRECO_PADRAO.turno}`} /></div>
                    <div className="form-group"><label className="form-label">Diária (R$)</label><input className="form-control" inputMode="decimal" value={fDiaria} onChange={(e) => setFDiaria(e.target.value)} placeholder={`padrão ${PRECO_PADRAO.diaria}`} /></div>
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
