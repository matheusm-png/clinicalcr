"use client";

import { useEffect, useRef, useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { FORMAS_PAGAMENTO, parcelasValidas } from "@/lib/dinheiro";
import { DB, usuarioAtual, dataProcedimento, nomeNormalizado, camposAlterados } from "@/lib/db";
import { Paciente, Procedimento, Anamnese, Profissional, ModeloAnamnese, ProcedimentoCatalogo, Orcamento, ContaReceber, Agendamento } from "@/lib/types";
import Topbar from "@/components/Topbar";
import Odontograma, { catProc } from "@/components/Odontograma";
import FacesDente from "@/components/FacesDente";
import { Face, FacesPorDente, dentesDoTexto, denteValido, denteComFaces, limparFaces, rotuloFaces } from "@/lib/faces";
import { useToast } from "@/components/Toast";
import { exportarPaciente, baixarJson } from "@/lib/lgpd/exportar";
import AnaliseRiscoIA from "@/components/AnaliseRiscoIA";
import AlertaSaude from "@/components/AlertaSaude";
import AnamneseViewModal from "@/components/AnamneseViewModal";
import EnviarLinkPacienteModal from "@/components/EnviarLinkPacienteModal";
import EvolucoesTab from "@/components/EvolucoesTab";
import AnexosTab from "@/components/AnexosTab";
import DocumentosTab from "@/components/DocumentosTab";
import { hojeISO } from "@/lib/datas";

const hojeLocalISO = hojeISO; // data da clínica (fuso de Brasília)

// Data ISO (ou timestamp) → dd/mm/aaaa. O "T00:00:00" força leitura no fuso
// local: sem ele o ISO puro é lido como UTC e a data volta um dia.
// Idade em anos completos a partir da data de nascimento (yyyy-mm-dd).
// Só serve para SUGERIR a dentição do odontograma.
const idadeEmAnos = (nascimento?: string): number | undefined => {
  if (!nascimento) return undefined;
  const n = new Date(nascimento + "T00:00:00");
  if (isNaN(n.getTime())) return undefined;
  const hoje = new Date();
  let anos = hoje.getFullYear() - n.getFullYear();
  const m = hoje.getMonth() - n.getMonth();
  if (m < 0 || (m === 0 && hoje.getDate() < n.getDate())) anos--;
  return anos >= 0 ? anos : undefined;
};

const dataBR = (iso?: string) => {
  if (!iso) return "—";
  const d = new Date(iso.length <= 10 ? iso + "T00:00:00" : iso);
  return isNaN(d.getTime()) ? "—" : d.toLocaleDateString("pt-BR");
};

// Formas de pagamento aceitas na clínica (mesma lista do Financeiro).


// Um item do formulário de procedimento. Num atendimento com várias coisas
// (ex.: três restaurações no mesmo dia) cada item vira um registro próprio,
// com seus dentes, faces e valor; data, estado, profissional e pagamento são
// comuns a todos.
type ItemProc = { nome: string; dente: string; faces: FacesPorDente; custo: string; mostrarFaces: boolean };
const itemVazio = (dente = ""): ItemProc => ({ nome: "", dente, faces: {}, custo: "", mostrarFaces: false });

function ProntuarioContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { showToast, confirm } = useToast();

  const [paciente, setPaciente] = useState<Paciente | null>(null);
  // "carregando" | "ok" | "nao-encontrado" | "nenhum" — nunca cair em outro paciente.
  const [estadoCarga, setEstadoCarga] = useState<"carregando" | "ok" | "nao-encontrado" | "nenhum">("carregando");
  const acessoLogadoRef = useRef<number | null>(null); // evita registrar acesso repetido ao mesmo prontuário
  const [exportando, setExportando] = useState(false);
  const [procedimentos, setProcedimentos] = useState<Procedimento[]>([]);
  const [anamneses, setAnamneses] = useState<Anamnese[]>([]);
  const [profissionais, setProfissionais] = useState<Profissional[]>([]);
  const [catalogo, setCatalogo] = useState<ProcedimentoCatalogo[]>([]);
  const [autorAtual, setAutorAtual] = useState("");
  const [modelosAnamnese, setModelosAnamnese] = useState<ModeloAnamnese[]>([]);
  const [anamneseView, setAnamneseView] = useState<Anamnese | null>(null);
  const [selectedTeeth, setSelectedTeeth] = useState<Set<string>>(new Set());

  // Dados das abas do paciente (Orçamentos/Financeiro/Consultas)
  const [orcamentosPac, setOrcamentosPac] = useState<Orcamento[]>([]);
  const [contasPac, setContasPac] = useState<ContaReceber[]>([]);
  const [consultasPac, setConsultasPac] = useState<Agendamento[]>([]);

  // Troca de paciente (busca dentro do prontuário)
  const [todosPacientes, setTodosPacientes] = useState<Paciente[]>([]);
  const [buscaPaciente, setBuscaPaciente] = useState("");
  const [switcherOpen, setSwitcherOpen] = useState(false);

  // Active Tab state
  const [activeTab, setActiveTab] = useState<"ficha" | "anamnese" | "evolucoes" | "orcamentos" | "financeiro" | "documentos" | "arquivos" | "consultas">("ficha");

  // Modals state
  const [isProcModalOpen, setIsProcModalOpen] = useState(false);
  const [isFichaDenteOpen, setIsFichaDenteOpen] = useState(false);
  const [isEditProfileOpen, setIsEditProfileOpen] = useState(false);

  // Ficha Dente state
  const [selectedDenteNum, setSelectedDenteNum] = useState<string>("");

  // Proc Form State
  const [editProcId, setEditProcId] = useState<number | null>(null);
  const [procItens, setProcItens] = useState<ItemProc[]>([itemVazio()]);
  const [procEstado, setProcEstado] = useState<"a-realizar" | "realizado" | "pre-existente">("a-realizar");
  // Link pro paciente assinar no celular (orçamento e/ou anamnese + uso de imagem)
  const [linkPaciente, setLinkPaciente] = useState<{ orcamentoId?: number } | null>(null);
  const [procProfId, setProcProfId] = useState<string>("");
  const [procObs, setProcObs] = useState("");
  // Data em que o procedimento foi EXECUTADO (não a data da digitação).
  const [procData, setProcData] = useState<string>(hojeLocalISO());
  const [procFormaPagto, setProcFormaPagto] = useState("");
  const [procPago, setProcPago] = useState(false);
  const [procNf, setProcNf] = useState(false);
  const [procRetornoEm, setProcRetornoEm] = useState("");
  const [procRetornoObs, setProcRetornoObs] = useState("");

  // Profile Edit Form State
  const [editNome, setEditNome] = useState("");
  const [editTel, setEditTel] = useState("");
  const [editPlano, setEditPlano] = useState("");
  const [editCpf, setEditCpf] = useState("");
  const [editNascimento, setEditNascimento] = useState("");

  useEffect(() => {
    loadPaciente();
  }, [searchParams]);

  useEffect(() => {
    (async () => {
      setProfissionais((await DB.profissionais.list(true)).filter((p) => p.tipo !== "sublocatario"));
      setCatalogo(await DB.catalogo.list(true));
      setTodosPacientes(await DB.pacientes.list());
      const u = await usuarioAtual();
      if (u?.nome) setAutorAtual(u.nome);
    })();
  }, []);

  const loadPaciente = async () => {
    const idParam = searchParams.get("id");
    let currentPaciente: Paciente | null = null;

    // Sempre o paciente PEDIDO. Antes, se não achasse, abria o primeiro da
    // lista como se fosse o certo — dava para lançar coisa no paciente errado.
    let idPedido: number | null = idParam ? Number(idParam) : null;
    if (idPedido == null) {
      try {
        const cached = localStorage.getItem("lcr-selected-paciente");
        if (cached) idPedido = Number(JSON.parse(cached).id) || null;
      } catch {}
    }
    if (idPedido == null) {
      setPaciente(null);
      setEstadoCarga("nenhum");
      return;
    }
    // Trocou de paciente: limpa a tela antes de carregar (não mostra dados do anterior).
    if (paciente?.id !== idPedido) {
      setPaciente(null);
      setEstadoCarga("carregando");
    }
    currentPaciente = await DB.pacientes.get(idPedido);
    if (!currentPaciente) {
      try { localStorage.removeItem("lcr-selected-paciente"); } catch {}
      setPaciente(null);
      setEstadoCarga("nao-encontrado");
      return;
    }

    if (currentPaciente) {
      setEstadoCarga("ok");
      setPaciente(currentPaciente);
      // LGPD: registra o acesso ao prontuário (uma vez por paciente aberto).
      if (currentPaciente.id && acessoLogadoRef.current !== currentPaciente.id) {
        acessoLogadoRef.current = currentPaciente.id;
        DB.auditoria.registrar("acesso", "paciente", currentPaciente.id, currentPaciente.nome);
      }
      const [procs, anms, mods, orcs, contas, agends] = await Promise.all([
        DB.procedimentos.list(currentPaciente.id),
        DB.anamneses.list(currentPaciente.id),
        DB.modelosAnamnese.list(),
        DB.orcamentos.list(currentPaciente.id),
        DB.contas.list(currentPaciente.id),
        DB.agendamentos.list(),
      ]);
      setProcedimentos(procs);
      setAnamneses(anms);
      setModelosAnamnese(mods.filter((m) => m.ativo !== false));
      // A lista não traz os itens: busca um a um (poucos por paciente) para a coluna "Itens".
      const orcsComItens = await Promise.all(orcs.map(async (o) => (o.id != null ? (await DB.orcamentos.get(o.id)) ?? o : o)));
      setOrcamentosPac(orcsComItens);
      setContasPac(contas);
      // Casa por id e, como rede de segurança, por nome: agendamento criado
      // antes do cadastro existir nasce sem paciente_id e sumia do histórico.
      const alvoNome = nomeNormalizado(currentPaciente!.nome);
      setConsultasPac(
        agends.filter(
          (a) =>
            a.pacienteId === currentPaciente!.id ||
            (a.pacienteId == null && !!alvoNome && nomeNormalizado(a.paciente) === alvoNome),
        ),
      );
      localStorage.setItem("lcr-selected-paciente", JSON.stringify(currentPaciente));

      // Prefill Profile Edit
      setEditNome(currentPaciente.nome);
      setEditTel(currentPaciente.tel);
      setEditPlano(currentPaciente.plano);
      setEditCpf(currentPaciente.cpf);
      setEditNascimento(currentPaciente.nascimento || "");
    }
  };

  if (!paciente) {
    if (estadoCarga === "carregando") {
      return <div className="page-content" style={{ textAlign: "center", padding: "40px", color: "var(--text-muted)" }}>Carregando paciente…</div>;
    }
    return (
      <div className="page-content" style={{ textAlign: "center", padding: "40px" }}>
        <h3>{estadoCarga === "nao-encontrado" ? "Paciente não encontrado" : "Nenhum paciente selecionado"}</h3>
        {estadoCarga === "nao-encontrado" && (
          <p style={{ color: "var(--text-muted)", fontSize: 13.5, marginTop: 6 }}>
            Ele pode estar na lixeira (Pacientes › Lixeira) ou ter sido mesclado com outro cadastro. Escolha o paciente na lista.
          </p>
        )}
        <Link href="/admin/pacientes" className="btn btn-primary" style={{ marginTop: "16px" }}>
          Ir para Pacientes
        </Link>
      </div>
    );
  }

  const iniciais = (nomeCompleto: string) => {
    const partes = nomeCompleto.trim().split(" ");
    return partes.length >= 2
      ? partes[0][0].toUpperCase() + partes[partes.length - 1][0].toUpperCase()
      : partes[0][0].toUpperCase();
  };

  const handleOpenProcModal = (denteNum?: string) => {
    setEditProcId(null);
    setProcObs("");
    setProcEstado("a-realizar");
    setProcProfId(profissionais.length === 1 ? String(profissionais[0].id) : "");
    setProcData(hojeLocalISO());
    setProcFormaPagto("");
    setProcPago(false);
    setProcNf(false);
    setProcRetornoEm("");
    setProcRetornoObs("");

    if (denteNum) {
      setProcItens([itemVazio(denteNum)]);
    } else if (selectedTeeth.size > 0) {
      setProcItens([itemVazio(Array.from(selectedTeeth).sort().join(", "))]);
    } else {
      setProcItens([itemVazio()]);
    }

    setIsProcModalOpen(true);
  };

  const handleSaveProcedimento = async () => {
    const semNome = procItens.findIndex((it) => !it.nome);
    if (semNome >= 0) {
      showToast(procItens.length > 1 ? `Selecione o procedimento ${semNome + 1}.` : "Selecione um procedimento.", "error");
      return;
    }

    const comuns = {
      pacienteId: paciente.id!,
      status: (procEstado === "realizado" ? "Concluído" : procEstado === "a-realizar" ? "Pendente" : "Cancelado") as Procedimento["status"],
      profissionalId: procProfId ? Number(procProfId) : undefined,
      obs: procObs,
      data: procData || undefined,
      formaPagto: procFormaPagto || undefined,
      pago: procPago,
      nfEmitida: procNf,
      retornoEm: procRetornoEm || undefined,
      retornoObs: procRetornoObs || undefined,
    };
    const registros: Procedimento[] = procItens.map((it, i) => ({
      ...comuns,
      // Edição é sempre de um item só: o primeiro mantém o id do registro.
      ...(editProcId && i === 0 ? { id: editProcId } : {}),
      procedimento: it.nome,
      dente: it.dente.trim(),
      faces: limparFaces(it.faces, dentesDoTexto(it.dente)),
      custo: it.custo ? Number(it.custo) : 0,
    }));

    // Procedimento pago tem a SUA cobrança quitada (ligada a ele, migration 0041):
    // marcar pago cria, mudar valor/data/forma atualiza, desmarcar apaga — e o
    // caixa acompanha. O de orçamento não gera (é cobrado pelas parcelas dele).
    const anterior = editProcId ? procedimentos.find((p) => p.id === editProcId) : undefined;

    let salvos = 0;
    try {
      // Em sequência (não Promise.all) para a lista sair na ordem digitada.
      for (const r of registros) {
        const salvo = await DB.procedimentos.save(anterior?.orcamentoId && r.id ? { ...r, orcamentoId: anterior.orcamentoId } : r);
        await DB.contas.sincronizarDoProcedimento({ ...salvo, orcamentoId: anterior?.orcamentoId ?? salvo.orcamentoId });
        salvos++;
      }

      // O retorno marcado no procedimento alimenta a tela Retornos, que trabalha
      // com UMA data por paciente: vale sempre o retorno mais próximo ainda no
      // futuro. Nunca empurra para frente uma data já combinada manualmente.
      if (procRetornoEm) {
        const hoje = hojeLocalISO();
        const atual = paciente.proximaRevisao || "";
        const ehFuturo = procRetornoEm >= hoje;
        if (ehFuturo && (!atual || procRetornoEm < atual)) {
          await DB.pacientes.atualizar(paciente.id!, { proximaRevisao: procRetornoEm });
        }
      }

      setIsProcModalOpen(false);
      setSelectedTeeth(new Set());
      await loadPaciente();
      showToast(registros.length > 1 ? `${registros.length} procedimentos salvos.` : "Procedimento salvo.", "success");
    } catch {
      if (salvos > 0) {
        // Tira do formulário o que já foi gravado, para "Salvar" de novo não duplicar.
        setProcItens((its) => its.slice(salvos));
        await loadPaciente();
        showToast(`${salvos} de ${registros.length} salvos. Os que faltam continuam no formulário — tente de novo.`, "error");
      } else {
        showToast("Não foi possível salvar o procedimento.", "error");
      }
    }
  };

  const handleEditProc = (p: any) => {
    setEditProcId(p.id);
    setProcItens([{
      nome: p.nome || p.procedimento,
      dente: String(p.dente ?? ""),
      faces: p.faces ?? {},
      custo: p.custo != null ? String(p.custo) : "",
      mostrarFaces: !!p.faces && Object.keys(p.faces).length > 0,
    }]);
    // Pré-existente é gravado como "Cancelado" (ver Odontograma): sem este caso,
    // abrir para editar mostrava "A realizar" e salvar mudava o dente.
    setProcEstado(p.status === "Concluído" ? "realizado" : p.status === "Cancelado" ? "pre-existente" : "a-realizar");
    setProcProfId(p.profissionalId ? String(p.profissionalId) : "");
    setProcObs(p.obs || "");
    setProcData(p.data || (p.criadoEm ? String(p.criadoEm).slice(0, 10) : hojeLocalISO()));
    setProcFormaPagto(p.formaPagto || "");
    setProcPago(!!p.pago);
    setProcNf(!!p.nfEmitida);
    setProcRetornoEm(p.retornoEm || "");
    setProcRetornoObs(p.retornoObs || "");
    setIsFichaDenteOpen(false);
    setIsProcModalOpen(true);
  };

  // ── Itens do formulário de procedimento ─────────────────────
  const setItem = (i: number, patch: Partial<ItemProc>) =>
    setProcItens((its) => its.map((it, idx) => (idx === i ? { ...it, ...patch } : it)));

  const toggleFace = (i: number, dente: string, face: Face) =>
    setProcItens((its) =>
      its.map((it, idx) => {
        if (idx !== i) return it;
        const atuais = it.faces[dente] ?? [];
        const novas = atuais.includes(face) ? atuais.filter((f) => f !== face) : [...atuais, face];
        return { ...it, faces: { ...it.faces, [dente]: novas } };
      }),
    );

  // "16, 15, 14" num item só → um item por dente (cada um com sua face e valor).
  const separarPorDente = (i: number) =>
    setProcItens((its) =>
      its.flatMap((it, idx) =>
        idx !== i
          ? [it]
          : dentesDoTexto(it.dente).map((d) => ({
              ...it,
              dente: d,
              faces: it.faces[d] ? { [d]: it.faces[d] } : {},
            })),
      ),
    );

  const handleRemoveProcedimento = async (id?: number) => {
    if (id == null) return;
    const cobranca = await DB.contas.doProcedimento(id);
    const msg = cobranca
      ? `Este procedimento tem pagamento registrado (${brl(cobranca.valorTotal)}). Remover o procedimento remove também o pagamento ` +
        `(sai de A Receber e do caixa). Continuar?`
      : "Deseja remover este procedimento?";
    if (await confirm(msg, { danger: true, okLabel: cobranca ? "Remover os dois" : "Remover" })) {
      try {
        if (cobranca) await DB.contas.remove(cobranca.id);
        await DB.procedimentos.remove(id);
        setIsFichaDenteOpen(false);
        await loadPaciente();
        showToast("Procedimento removido.", "success");
      } catch {
        showToast("Não foi possível remover o procedimento.", "error");
      }
    }
  };

  // Ação em massa: aplica um estado aos procedimentos dos dentes selecionados.
  const aplicarStatusMassa = async (estado: "a-realizar" | "realizado" | "pre-existente") => {
    const status = estado === "realizado" ? "Concluído" : estado === "a-realizar" ? "Pendente" : "Cancelado";
    const alvo = procedimentos.filter((p: any) => {
      const dentes = dentesDoTexto(p.dente);
      return dentes.some((d: string) => selectedTeeth.has(d));
    });
    if (alvo.length === 0) {
      showToast("Nenhum procedimento registrado nos dentes selecionados. Use “+ Novo procedimento”.", "error");
      return;
    }
    try {
      for (const p of alvo) {
        const salvo = await DB.procedimentos.save({ ...p, status });
        await DB.contas.sincronizarDoProcedimento({ ...salvo, orcamentoId: p.orcamentoId });
      }
      setSelectedTeeth(new Set());
      await loadPaciente();
      showToast(`${alvo.length} procedimento(s) atualizado(s).`, "success");
    } catch {
      showToast("Não foi possível atualizar os procedimentos.", "error");
    }
  };

  const handleDenteClick = (num: string, hasProcs: boolean) => {
    setSelectedDenteNum(num);
    const procsDente = procedimentos.filter((p: any) => {
      const dentes = dentesDoTexto(p.dente);
      return dentes.includes(num);
    });

    if (hasProcs) {
      setIsFichaDenteOpen(true);
    } else {
      setSelectedTeeth(new Set([num]));
      handleOpenProcModal(num);
    }
  };

  const handleSaveProfile = async () => {
    if (!editNome || !editTel) {
      showToast("Preencha os campos obrigatórios (Nome e Telefone).", "error");
      return;
    }

    const updatedPaciente: Paciente = {
      ...paciente,
      nome: editNome,
      tel: editTel,
      plano: editPlano,
      cpf: editCpf,
      nascimento: editNascimento,
    };

    try {
      await DB.pacientes.atualizar(paciente.id!, camposAlterados(paciente, updatedPaciente));
      setIsEditProfileOpen(false);
      await loadPaciente();
      showToast("Dados do paciente atualizados.", "success");
    } catch {
      showToast("Não foi possível salvar os dados do paciente.", "error");
    }
  };

  // Filtrar procedimentos do dente selecionado para exibir no modal de ficha do dente
  const procsDenteSelecionado = procedimentos.filter((p: any) => {
    const dentes = dentesDoTexto(p.dente);
    return dentes.includes(selectedDenteNum);
  });

  // Financeiro do paciente (derivado das parcelas das contas a receber)
  const brl = (v: number) => (v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const hojeISO = hojeLocalISO(); // data local (toISOString é UTC e vira o dia seguinte à noite)
  // Mesma regra de A Receber: paga conta sempre; em aberto só de cobrança não cancelada.
  const parcelasPac = parcelasValidas(contasPac);
  const finRecebido = parcelasPac.filter((p) => p.pago).reduce((s, p) => s + p.valor, 0);
  const finAberto = parcelasPac.filter((p) => !p.pago).reduce((s, p) => s + p.valor, 0);
  const finAtrasado = parcelasPac
    .filter((p) => !p.pago && p.vencimento && p.vencimento < hojeISO)
    .reduce((s, p) => s + p.valor, 0);

  // Lista de pacientes filtrada para o seletor de troca
  const pacientesFiltrados = buscaPaciente.trim()
    ? todosPacientes.filter((p) => p.nome.toLowerCase().includes(buscaPaciente.trim().toLowerCase()))
    : todosPacientes;

  const trocarPaciente = (id?: number) => {
    if (id == null) return;
    setSwitcherOpen(false);
    setBuscaPaciente("");
    setActiveTab("ficha");
    router.push(`/admin/prontuario?id=${id}`);
  };

  const STATUS_ORC: Record<string, string> = {
    rascunho: "badge-warning", enviado: "badge-info", aprovado: "badge-success", recusado: "badge-danger",
  };

  return (
    <>
      <Topbar title="Prontuário">
        <button
          className="btn btn-outline btn-sm"
          disabled={exportando || !paciente?.id}
          onClick={async () => {
            if (!paciente?.id) return;
            setExportando(true);
            try {
              const dados = await exportarPaciente(paciente.id);
              const slug = paciente.nome.trim().toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/[^a-z0-9]+/g, "-");
              baixarJson(dados, `dados-${slug}-${new Date().toISOString().slice(0, 10)}.json`);
              DB.auditoria.registrar("exportacao", "paciente", paciente.id, paciente.nome);
              showToast("Dados do paciente exportados.", "success");
            } catch {
              showToast("Não foi possível exportar os dados.", "error");
            } finally {
              setExportando(false);
            }
          }}
        >
          <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: 15, height: 15 }}>
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" />
          </svg>
          {exportando ? "Exportando…" : "Exportar dados (LGPD)"}
        </button>
        <button className="btn btn-outline btn-sm" onClick={() => setIsEditProfileOpen(true)}>
          <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: 15, height: 15 }}>
            <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
            <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
          </svg>
          Editar Perfil
        </button>
      </Topbar>

      <main className="page-content">
        {/* Seletor de paciente (trocar sem sair do prontuário) */}
        <div style={{ position: "relative", marginBottom: 12, maxWidth: 420 }}>
          <div style={{ position: "relative" }}>
            <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"
              style={{ width: 15, height: 15, position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)", pointerEvents: "none" }}>
              <circle cx="11" cy="11" r="8" /><path d="M21 21l-4.35-4.35" />
            </svg>
            <input
              className="form-control"
              style={{ paddingLeft: 34 }}
              placeholder="Trocar de paciente…"
              value={buscaPaciente}
              onFocus={() => setSwitcherOpen(true)}
              onChange={(e) => { setBuscaPaciente(e.target.value); setSwitcherOpen(true); }}
            />
          </div>
          {switcherOpen && (
            <>
              <div style={{ position: "fixed", inset: 0, zIndex: 40 }} onClick={() => { setSwitcherOpen(false); setBuscaPaciente(""); }} />
              <div
                style={{
                  position: "absolute", top: "calc(100% + 4px)", left: 0, right: 0, zIndex: 50,
                  background: "var(--card, #fff)", border: "1px solid var(--border)", borderRadius: "var(--radius)",
                  boxShadow: "var(--shadow-lg, var(--shadow))", maxHeight: 320, overflowY: "auto",
                }}
              >
                {pacientesFiltrados.length === 0 ? (
                  <div style={{ padding: "12px 14px", fontSize: 13, color: "var(--text-muted)" }}>Nenhum paciente encontrado.</div>
                ) : (
                  pacientesFiltrados.slice(0, 50).map((p) => (
                    <button
                      key={p.id}
                      onClick={() => trocarPaciente(p.id)}
                      style={{
                        display: "flex", width: "100%", alignItems: "center", gap: 10, padding: "9px 14px",
                        background: p.id === paciente.id ? "var(--primary-light)" : "transparent",
                        border: "none", borderBottom: "1px solid var(--border)", cursor: "pointer", textAlign: "left",
                      }}
                    >
                      <span style={{ fontSize: 13, fontWeight: 600, color: "var(--text)" }}>{p.nome}</span>
                      <span style={{ fontSize: 11, color: "var(--text-muted)", marginLeft: "auto" }}>{p.tel}</span>
                    </button>
                  ))
                )}
              </div>
            </>
          )}
        </div>

        {/* Header do Paciente */}
        <div
          className="card"
          style={{
            borderRadius: "var(--radius-lg)",
            boxShadow: "var(--shadow)",
            padding: "20px 24px",
            marginBottom: "20px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
            <div
              style={{
                width: 64,
                height: 64,
                borderRadius: "50%",
                background: "var(--primary-light)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 22,
                fontWeight: 700,
                color: "var(--primary-darker)",
                flexShrink: 0,
              }}
            >
              {iniciais(paciente.nome)}
            </div>
            <div style={{ flex: 1, minWidth: 160 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <span style={{ fontSize: 20, fontWeight: 700, color: "var(--text)" }}>{paciente.nome}</span>
                <span className={`badge ${paciente.status === "Ativo" ? "badge-success" : "badge-danger"}`}>
                  {paciente.status}
                </span>
              </div>
              <div className="patient-meta" style={{ display: "flex", gap: 16, flexWrap: "wrap", marginTop: 4, fontSize: 13, color: "var(--text-muted)" }}>
                <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: 13, height: 13 }}>
                    <rect x="3" y="4" width="18" height="18" rx="2" />
                    <path d="M16 2v4M8 2v4M3 10h18" />
                  </svg>
                  {/* "T00:00:00" força leitura no fuso local — sem isso o ISO puro é lido
                      como UTC e a data volta um dia (15/03 aparecia como 14/03). */}
                  {paciente.nascimento ? new Date(paciente.nascimento + "T00:00:00").toLocaleDateString("pt-BR") : "Nascimento não cadastrado"}
                </span>
                <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: 13, height: 13 }}>
                    <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 12 19.79 19.79 0 0 1 1.62 3.38 2 2 0 0 1 3.6 1.21h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L7.91 8.36a16 16 0 0 0 6 6l.94-.94a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 21.73 16z" />
                  </svg>
                  {paciente.tel}
                </span>
                <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: 13, height: 13 }}>
                    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                    <circle cx="12" cy="7" r="4" />
                  </svg>
                  CPF: {paciente.cpf}
                </span>
                {/* Número próprio da clínica — NÃO o id do banco (que pula a cada
                    cadastro apagado). Sem número ainda = "a definir"; a numeração
                    definitiva sai por data da anamnese quando o retroativo fechar. */}
                <span>
                  {paciente.plano} ·{" "}
                  {paciente.prontuario
                    ? `Prontuário #${paciente.prontuario}`
                    : "Prontuário nº a definir"}
                </span>
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, marginLeft: "auto" }}>
              <Link href="/admin/agenda" className="btn btn-primary btn-sm">
                <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: 13, height: 13 }}>
                  <path d="M12 5v14M5 12h14" />
                </svg>
                Agendar
              </Link>
            </div>
          </div>

          <div className="patient-fin-cards">
            <div className="fin-mini" style={{ borderColor: "#EF4444", background: "#FEF2F2" }}>
              <div className="fin-mini-label" style={{ fontSize: 11, color: "var(--text-muted)", textTransform: "uppercase" }}>Total Atrasado</div>
              <div className="fin-mini-val" style={{ fontSize: 18, fontWeight: 700, marginTop: 2, color: "#EF4444" }}>{brl(finAtrasado)}</div>
            </div>
            <div className="fin-mini" style={{ borderColor: "#F59E0B", background: "#FFFBEB" }}>
              <div className="fin-mini-label" style={{ fontSize: 11, color: "var(--text-muted)", textTransform: "uppercase" }}>A Receber</div>
              <div className="fin-mini-val" style={{ fontSize: 18, fontWeight: 700, marginTop: 2, color: "#F59E0B" }}>{brl(finAberto)}</div>
            </div>
            <div className="fin-mini" style={{ borderColor: "#22C55E", background: "#F0FDF4" }}>
              <div className="fin-mini-label" style={{ fontSize: 11, color: "var(--text-muted)", textTransform: "uppercase" }}>Total Recebido</div>
              <div className="fin-mini-val" style={{ fontSize: 18, fontWeight: 700, marginTop: 2, color: "#22C55E" }}>{brl(finRecebido)}</div>
            </div>
          </div>
        </div>

        {/* Alertas de saúde (da anamnese mais recente): alergia, anestesia, condições */}
        {anamneses.length > 0 && <AlertaSaude anamneses={anamneses} onVerAnamnese={() => setActiveTab("anamnese")} />}

        {/* Alerta anamnese */}
        {anamneses.length === 0 && (
          <div className="alert-banner">
            <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: 18, height: 18, flexShrink: 0 }}>
              <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
              <line x1="12" y1="9" x2="12" y2="13" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
            Nenhuma anamnese realizada para este paciente.
            <Link
              href={`/admin/anamnese?id=${paciente.id}`}
              className="btn btn-sm"
              style={{ background: "#F59E0B", color: "#fff", marginLeft: "auto" }}
            >
              + Nova Anamnese
            </Link>
          </div>
        )}

        {/* Abas principais */}
        <div className="card">
          <div className="tabs" style={{ marginBottom: 24 }}>
            <button className={`tab-btn ${activeTab === "ficha" ? "active" : ""}`} onClick={() => setActiveTab("ficha")}>
              Ficha Clínica
            </button>
            <button className={`tab-btn ${activeTab === "anamnese" ? "active" : ""}`} onClick={() => setActiveTab("anamnese")}>
              Anamnese
            </button>
            <button className={`tab-btn ${activeTab === "evolucoes" ? "active" : ""}`} onClick={() => setActiveTab("evolucoes")}>
              Evoluções
            </button>
            <button className={`tab-btn ${activeTab === "orcamentos" ? "active" : ""}`} onClick={() => setActiveTab("orcamentos")}>
              Orçamentos
            </button>
            <button className={`tab-btn ${activeTab === "financeiro" ? "active" : ""}`} onClick={() => setActiveTab("financeiro")}>
              Financeiro
            </button>
            <button className={`tab-btn ${activeTab === "documentos" ? "active" : ""}`} onClick={() => setActiveTab("documentos")}>
              Documentos
            </button>
            <button className={`tab-btn ${activeTab === "arquivos" ? "active" : ""}`} onClick={() => setActiveTab("arquivos")}>
              Arquivos
            </button>
            <button className={`tab-btn ${activeTab === "consultas" ? "active" : ""}`} onClick={() => setActiveTab("consultas")}>
              Consultas
            </button>
          </div>

          {activeTab === "evolucoes" && (
            <div className="tab-panel active">
              <EvolucoesTab pacienteId={paciente.id!} autor={autorAtual} />
            </div>
          )}

          {activeTab === "arquivos" && (
            <div className="tab-panel active">
              <AnexosTab pacienteId={paciente.id!} autor={autorAtual} />
            </div>
          )}

          {activeTab === "documentos" && (
            <div className="tab-panel active">
              <DocumentosTab paciente={paciente} autor={autorAtual} />
            </div>
          )}

          {/* Orçamentos do paciente */}
          {activeTab === "orcamentos" && (
            <div className="tab-panel active">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
                <span style={{ fontSize: 14, fontWeight: 600 }}>Orçamentos do paciente</span>
                <Link href={`/admin/orcamentos?paciente=${paciente.id}`} className="btn btn-primary btn-sm">+ Novo orçamento</Link>
              </div>
              {orcamentosPac.length === 0 ? (
                <div style={{ textAlign: "center", padding: "40px 20px", color: "var(--text-muted)" }}>
                  Nenhum orçamento para este paciente.
                </div>
              ) : (
                <div className="table-wrapper">
                  <table>
                    <thead>
                      <tr><th>Data</th><th>Itens</th><th>Total</th><th>Status</th><th>Ações</th></tr>
                    </thead>
                    <tbody>
                      {orcamentosPac.map((o) => (
                        <tr key={o.id}>
                          <td>{o.criadoEm ? new Date(o.criadoEm).toLocaleDateString("pt-BR") : "—"}</td>
                          <td>{o.itens?.length ?? "—"}</td>
                          <td><strong>{brl(o.total)}</strong></td>
                          <td><span className={`badge ${STATUS_ORC[o.status]}`}>{o.status}</span></td>
                          <td>
                            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                              <Link href={`/admin/orcamentos?abrir=${o.id}`} className="btn btn-outline btn-sm">Abrir</Link>
                              {(o.status === "rascunho" || o.status === "enviado") && (
                                <button className="btn btn-outline btn-sm" onClick={() => setLinkPaciente({ orcamentoId: o.id })}>
                                  Enviar ao paciente
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* Financeiro do paciente */}
          {activeTab === "financeiro" && (
            <div className="tab-panel active">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
                <span style={{ fontSize: 14, fontWeight: 600 }}>Contas e parcelas</span>
                <Link href={`/admin/receber?paciente=${paciente.id}`} className="btn btn-primary btn-sm">Ver em A Receber</Link>
              </div>
              {contasPac.length === 0 ? (
                <div style={{ textAlign: "center", padding: "40px 20px", color: "var(--text-muted)" }}>
                  Nenhuma cobrança para este paciente.
                </div>
              ) : (
                contasPac.map((c) => (
                  <div key={c.id} className="card" style={{ padding: 14, border: "1px solid var(--border)", marginBottom: 12 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, flexWrap: "wrap", gap: 6 }}>
                      <strong style={{ fontSize: 14 }}>{c.descricao}</strong>
                      <span className={`badge ${c.status === "quitada" ? "badge-success" : c.status === "cancelada" ? "badge-danger" : "badge-warning"}`}>{c.status}</span>
                    </div>
                    <div style={{ fontSize: 13, color: "var(--text-muted)", marginBottom: 8 }}>Total: <strong style={{ color: "var(--text)" }}>{brl(c.valorTotal)}</strong></div>
                    <div className="table-wrapper">
                      <table>
                        <thead><tr><th>Parcela</th><th>Vencimento</th><th>Valor</th><th>Situação</th></tr></thead>
                        <tbody>
                          {(c.parcelas ?? []).map((pc) => {
                            const atrasada = !pc.pago && pc.vencimento && pc.vencimento < hojeISO;
                            return (
                              <tr key={pc.id}>
                                <td>{pc.numero}</td>
                                <td>{pc.vencimento ? new Date(pc.vencimento + "T00:00:00").toLocaleDateString("pt-BR") : "—"}</td>
                                <td>{brl(pc.valor)}</td>
                                <td>
                                  <span className={`badge ${pc.pago ? "badge-success" : atrasada ? "badge-danger" : "badge-warning"}`}>
                                    {pc.pago ? "Pago" : atrasada ? "Atrasada" : "Em aberto"}
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* Consultas do paciente (histórico da agenda) */}
          {activeTab === "consultas" && (
            <div className="tab-panel active">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
                <span style={{ fontSize: 14, fontWeight: 600 }}>Histórico de consultas</span>
                <Link href="/admin/agenda" className="btn btn-primary btn-sm">Ir para a Agenda</Link>
              </div>
              {consultasPac.length === 0 ? (
                <div style={{ textAlign: "center", padding: "40px 20px", color: "var(--text-muted)" }}>
                  Nenhuma consulta registrada para este paciente.
                </div>
              ) : (
                <div className="table-wrapper">
                  <table>
                    <thead>
                      <tr><th>Data</th><th>Hora</th><th>Procedimento</th><th>Situação</th></tr>
                    </thead>
                    <tbody>
                      {[...consultasPac]
                        .sort((a, b) => (b.data + String(b.hora).padStart(2, "0")).localeCompare(a.data + String(a.hora).padStart(2, "0")))
                        .map((a) => {
                          const presencaBadge = a.cancelado
                            ? { cls: "badge-danger", txt: "Desmarcada" }
                            : a.presenca === "compareceu"
                            ? { cls: "badge-success", txt: "Compareceu" }
                            : a.presenca === "faltou"
                            ? { cls: "badge-danger", txt: "Faltou" }
                            : { cls: "badge-info", txt: "Agendada" };
                          return (
                            <tr key={a.id}>
                              <td>
                                {a.data ? (
                                  <Link href={`/admin/agenda?data=${a.data}`} title="Abrir na agenda">
                                    {new Date(a.data + "T00:00:00").toLocaleDateString("pt-BR")}
                                  </Link>
                                ) : "—"}
                              </td>
                              <td>{String(a.hora).padStart(2, "0")}:{String(a.min).padStart(2, "0")}</td>
                              <td>{a.proc || "—"}</td>
                              <td><span className={`badge ${presencaBadge.cls}`}>{presencaBadge.txt}</span></td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* Ficha Clínica */}
          {activeTab === "ficha" && (
            <div className="tab-panel active">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 16 }}>
                <span style={{ fontSize: 14, fontWeight: 600 }}>Odontograma</span>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button className="btn btn-primary btn-sm" onClick={() => handleOpenProcModal()}>
                    + Novo Procedimento
                  </button>
                </div>
              </div>

              {/* Odontograma Component */}
              <Odontograma
                procedimentos={procedimentos}
                selectedTeeth={selectedTeeth}
                onSelectTeeth={setSelectedTeeth}
                onDenteClick={handleDenteClick}
                idadePaciente={idadeEmAnos(paciente.nascimento)}
              />

              {/* Barra de ação em massa (dentes selecionados) */}
              {selectedTeeth.size > 0 && (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    flexWrap: "wrap",
                    marginTop: 12,
                    padding: "10px 14px",
                    background: "var(--primary-light)",
                    border: "1px solid var(--primary)",
                    borderRadius: "var(--radius)",
                  }}
                >
                  <strong style={{ fontSize: 13, color: "var(--primary-darker)" }}>
                    {selectedTeeth.size} dente(s) selecionado(s)
                  </strong>
                  <button className="btn btn-primary btn-sm" onClick={() => handleOpenProcModal()}>
                    + Novo procedimento
                  </button>
                  <span style={{ fontSize: 12, color: "var(--text-muted)", marginLeft: 6 }}>Marcar procedimentos como:</span>
                  <button className="btn btn-outline btn-sm" onClick={() => aplicarStatusMassa("realizado")}>Realizado</button>
                  <button className="btn btn-outline btn-sm" onClick={() => aplicarStatusMassa("a-realizar")}>A realizar</button>
                  <button className="btn btn-outline btn-sm" onClick={() => aplicarStatusMassa("pre-existente")}>Pré-existente</button>
                  <button className="btn btn-outline btn-sm" style={{ marginLeft: "auto" }} onClick={() => setSelectedTeeth(new Set())}>
                    Limpar seleção
                  </button>
                </div>
              )}

              {/* Legendas Odontograma */}
              <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginTop: 12, fontSize: 11, alignItems: "center" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                  <span style={{ width: 10, height: 10, borderRadius: 2, background: "#3B82F6" }} /> A Realizar
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                  <span style={{ width: 10, height: 10, borderRadius: 2, background: "#22C55E" }} /> Realizado
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                  <span style={{ width: 10, height: 10, borderRadius: 2, background: "#F59E0B" }} /> Pré-existente
                </div>
              </div>

              {/* Tabela de Procedimentos */}
              <div className="proc-table-wrap table-wrapper" style={{ marginTop: 24 }}>
                <table>
                  <thead>
                    <tr>
                      <th>Data</th>
                      <th>Procedimento</th>
                      <th>Dente</th>
                      <th>Estado</th>
                      <th>Valor</th>
                      <th>Pagamento</th>
                      <th>Retorno</th>
                      <th>Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {procedimentos.length === 0 ? (
                      <tr>
                        <td colSpan={8} style={{ textAlign: "center", padding: "20px", color: "var(--text-muted)" }}>
                          Nenhum procedimento registrado.
                        </td>
                      </tr>
                    ) : (
                      [...procedimentos]
                        .sort((a, b) => (dataProcedimento(b) ?? "").localeCompare(dataProcedimento(a) ?? ""))
                        .map((p: any) => (
                        <tr key={p.id}>
                          <td>{dataBR(dataProcedimento(p))}</td>
                          <td>{p.nome || p.procedimento}</td>
                          <td>{denteComFaces(p.dente, p.faces) || "—"}</td>
                          <td>
                            <span
                              className={`badge badge-${
                                p.estado === "realizado" ? "success" : p.estado === "a-realizar" ? "info" : "warning"
                              }`}
                            >
                              {p.estado || p.status}
                            </span>
                          </td>
                          <td>{p.custo ? brl(p.custo) : "—"}</td>
                          {/* Pago / NF / forma sempre à vista — não dá pra descobrir isso abrindo o registro */}
                          <td>
                            <div style={{ display: "flex", flexWrap: "wrap", gap: 4, alignItems: "center" }}>
                              <span className={`badge ${p.pago ? "badge-success" : "badge-warning"}`}>
                                {p.pago ? "Pago" : "Em aberto"}
                              </span>
                              {p.nfEmitida && <span className="badge badge-info">NF</span>}
                              {p.formaPagto && (
                                <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{p.formaPagto}</span>
                              )}
                            </div>
                          </td>
                          <td>
                            {p.retornoEm ? (
                              <span title={p.retornoObs || undefined}>{dataBR(p.retornoEm)}</span>
                            ) : (
                              "—"
                            )}
                          </td>
                          <td>
                            <div style={{ display: "flex", gap: 6 }}>
                              <button className="btn btn-outline btn-sm" onClick={() => handleEditProc(p)}>
                                Editar
                              </button>
                              <button className="btn btn-outline btn-sm" onClick={() => handleRemoveProcedimento(p.id)}>
                                Remover
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Ficha Anamnese */}
          {activeTab === "anamnese" && (
            <div className="tab-panel active">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
                <span style={{ fontSize: 14, fontWeight: 600 }}>Histórico de Anamneses</span>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  {modelosAnamnese.length > 0 && (
                    <select
                      className="form-control"
                      style={{ width: "auto", padding: "6px 10px", fontSize: 13 }}
                      defaultValue=""
                      onChange={(e) => { if (e.target.value) router.push(`/admin/anamnese/modelo?modelo=${e.target.value}&id=${paciente.id}`); }}
                    >
                      <option value="">Usar modelo…</option>
                      {modelosAnamnese.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}
                    </select>
                  )}
                  {anamneses.length > 0 && (
                    <button className="btn btn-outline btn-sm" onClick={() => setLinkPaciente({})} title="Link para o paciente assinar no celular">
                      Enviar para assinar
                    </button>
                  )}
                  <Link href={`/admin/anamnese?id=${paciente.id}`} className="btn btn-primary btn-sm">
                    + Nova Anamnese
                  </Link>
                </div>
              </div>
              <div style={{ fontSize: 12.5, color: "var(--text-muted)", margin: "-10px 0 16px" }}>
                Fotos e divulgação nas redes sociais:{" "}
                {paciente.autorizaImagem === true ? (
                  <strong style={{ color: "var(--success, #16A34A)" }}>autoriza</strong>
                ) : paciente.autorizaImagem === false ? (
                  <strong style={{ color: "var(--danger)" }}>não autoriza</strong>
                ) : (
                  <span>não respondido no link</span>
                )}
                {paciente.autorizaImagemEm && ` (em ${new Date(paciente.autorizaImagemEm).toLocaleDateString("pt-BR")})`}
              </div>

              {anamneses.length === 0 ? (
                <div style={{ textAlign: "center", padding: "40px 20px", color: "var(--text-muted)" }}>
                  <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5" style={{ width: 48, height: 48, margin: "0 auto 12px", display: "block", color: "var(--border)" }}>
                    <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" />
                    <rect x="9" y="3" width="6" height="4" rx="1" />
                    <path d="M9 14l2 2 4-4" />
                  </svg>
                  Nenhuma anamnese realizada para este paciente.
                </div>
              ) : (
                <div className="table-wrapper">
                  <table>
                    <thead>
                      <tr>
                        <th>Data</th>
                        <th>Modelo</th>
                        <th>Dentista</th>
                        <th>Ações</th>
                      </tr>
                    </thead>
                    <tbody>
                      {anamneses.map((a: any) => (
                        <tr key={a.id} onClick={() => setAnamneseView(a)} style={{ cursor: "pointer" }}>
                          {/* Data da ficha (no retroativo é a data do papel, não a da digitação). */}
                          <td>{dataBR(a.data || a.criadoEm)}</td>
                          <td>{a.respostas?._modelo || "Anamnese Odontológica Padrão"}</td>
                          <td>{a.respostas?._autor || a.autor || "—"}</td>
                          <td onClick={(e) => e.stopPropagation()}>
                            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                              <button className="btn btn-primary btn-sm" onClick={() => setAnamneseView(a)}>
                                Ver
                              </button>
                              <AnaliseRiscoIA respostas={a.respostas} pacienteNome={paciente.nome} />
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>

        {linkPaciente && paciente.id != null && (
          <EnviarLinkPacienteModal
            pacienteId={paciente.id}
            pacienteNome={paciente.nome}
            pacienteTel={paciente.tel}
            orcamentoId={linkPaciente.orcamentoId}
            onClose={() => { setLinkPaciente(null); loadPaciente(); }}
          />
        )}

        {/* Modal Visualizar Anamnese */}
        {anamneseView && (
          <AnamneseViewModal
            anamnese={anamneseView}
            pacienteNome={paciente.nome}
            onClose={() => setAnamneseView(null)}
            onEditar={() =>
              router.push(`/admin/anamnese?id=${paciente.id}&anamnese=${anamneseView.id}`)
            }
          />
        )}

        {/* Modal Procedimento (Novo / Editar) */}
        {isProcModalOpen && (
          <div className="modal-overlay open" onClick={(e) => e.target === e.currentTarget && setIsProcModalOpen(false)}>
            <div className="modal">
              <div className="modal-header">
                <span className="modal-title">{editProcId ? "Editar Procedimento" : "Novo Procedimento"}</span>
                <button className="modal-close" onClick={() => setIsProcModalOpen(false)}>
                  &times;
                </button>
              </div>
              <div className="modal-body">
                <div className="form-row form-row-2">
                  <div className="form-group">
                    <label className="form-label">Data de execução *</label>
                    <input
                      type="date"
                      className="form-control"
                      value={procData}
                      onChange={(e) => setProcData(e.target.value)}
                    />
                    <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
                      Ficha antiga: use a data real do atendimento. É ela que vale em relatórios e comissões.
                    </span>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Estado</label>
                    <select
                      className="form-control"
                      value={procEstado}
                      onChange={(e) => setProcEstado(e.target.value as any)}
                    >
                      <option value="a-realizar">A realizar</option>
                      <option value="realizado">Realizado</option>
                      <option value="pre-existente">Pré-existente</option>
                    </select>
                  </div>
                </div>

                {/* ── Itens: um por procedimento feito no atendimento ── */}
                <div style={{ display: "flex", flexDirection: "column", gap: 12, marginBottom: 16 }}>
                  {procItens.map((it, i) => {
                    const dentesOk = dentesDoTexto(it.dente).filter(denteValido);
                    const facesAbertas =
                      dentesOk.length > 0 &&
                      (it.mostrarFaces || catProc(it.nome) === "restauracao" || Object.values(it.faces).some((f) => f.length));
                    return (
                      <div
                        key={i}
                        style={{ border: "1px solid var(--border)", borderRadius: "var(--radius)", padding: 12, background: "var(--bg2)" }}
                      >
                        {procItens.length > 1 && (
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                            <strong style={{ fontSize: 12, color: "var(--text-muted)" }}>Procedimento {i + 1}</strong>
                            <button
                              type="button"
                              title="Remover este item"
                              onClick={() => setProcItens((its) => its.filter((_, idx) => idx !== i))}
                              style={{ border: "none", background: "transparent", color: "var(--danger)", cursor: "pointer", fontSize: 18, lineHeight: 1 }}
                            >
                              ×
                            </button>
                          </div>
                        )}
                        <div className="form-group">
                          <label className="form-label">Procedimento *</label>
                          <select
                            className="form-control"
                            value={it.nome}
                            onChange={(e) => {
                              const nome = e.target.value;
                              const item = catalogo.find((c) => c.nome === nome);
                              setItem(i, { nome, ...(item ? { custo: String(item.preco) } : {}) });
                            }}
                          >
                            <option value="">Selecionar...</option>
                            {/* preserva valor legado que não esteja no catálogo (ao editar) */}
                            {it.nome && !catalogo.some((c) => c.nome === it.nome) && (
                              <option value={it.nome}>{it.nome}</option>
                            )}
                            {catalogo.length > 0
                              ? catalogo.map((c) => (
                                  <option key={c.id} value={c.nome}>
                                    {c.nome}
                                    {c.preco ? ` — R$ ${c.preco.toLocaleString("pt-BR")}` : ""}
                                  </option>
                                ))
                              : ["Restauração", "Extração", "Canal (Endodontia)", "Implante", "Ortodontia", "Prótese", "Clareamento"].map(
                                  (n) => (
                                    <option key={n} value={n}>
                                      {n}
                                    </option>
                                  ),
                                )}
                          </select>
                          {catalogo.length === 0 && i === 0 && (
                            <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
                              Importe o catálogo padrão em Catálogo para ter preços sugeridos.
                            </span>
                          )}
                        </div>
                        <div className="form-row form-row-2">
                          <div className="form-group">
                            <label className="form-label">Dentes</label>
                            <input
                              type="text"
                              className="form-control"
                              placeholder="Ex: 16, 21, 45…"
                              value={it.dente}
                              onChange={(e) => setItem(i, { dente: e.target.value })}
                            />
                          </div>
                          <div className="form-group">
                            <label className="form-label">Valor (R$)</label>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              className="form-control"
                              placeholder="0,00"
                              value={it.custo}
                              onChange={(e) => setItem(i, { custo: e.target.value })}
                            />
                          </div>
                        </div>

                        {/* Faces do dente — o quadradinho do odontograma de papel */}
                        {dentesOk.length > 0 && !facesAbertas && (
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            onClick={() => setItem(i, { mostrarFaces: true })}
                          >
                            Marcar faces do dente
                          </button>
                        )}
                        {facesAbertas && (
                          <div>
                            <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>
                              Faces{" "}
                              <span style={{ fontWeight: 400, color: "var(--text-muted)" }}>
                                · clique na face tratada · faixa tracejada = cervical
                              </span>
                            </div>
                            <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
                              {dentesOk.map((d) => (
                                <div key={d} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
                                  <strong style={{ fontSize: 12 }}>{d}</strong>
                                  <FacesDente
                                    dente={d}
                                    faces={it.faces[d] ?? []}
                                    size={64}
                                    mostrarLetras
                                    onToggle={(f) => toggleFace(i, d, f)}
                                  />
                                  <button
                                    type="button"
                                    onClick={() => toggleFace(i, d, "C")}
                                    style={{
                                      fontSize: 11, padding: "2px 8px", borderRadius: 4, cursor: "pointer",
                                      border: `1px solid ${it.faces[d]?.includes("C") ? "var(--primary)" : "var(--border)"}`,
                                      background: it.faces[d]?.includes("C") ? "var(--primary-light)" : "transparent",
                                      color: it.faces[d]?.includes("C") ? "var(--primary-darker)" : "var(--text-muted)",
                                    }}
                                  >
                                    Cervical
                                  </button>
                                  <span style={{ fontSize: 12, fontWeight: 700, minHeight: 16 }}>
                                    {rotuloFaces(d, limparFaces(it.faces, [d])[d]) || "—"}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                        {!editProcId && dentesDoTexto(it.dente).length > 1 && (
                          <button
                            type="button"
                            onClick={() => separarPorDente(i)}
                            style={{ marginTop: 10, border: "none", background: "transparent", color: "var(--primary)", cursor: "pointer", fontSize: 12, padding: 0 }}
                          >
                            Valores diferentes por dente? Separar em um procedimento por dente
                          </button>
                        )}
                      </div>
                    );
                  })}
                  {!editProcId && (
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ border: "1px dashed var(--border)" }}
                        onClick={() => setProcItens((its) => [...its, itemVazio()])}
                      >
                        + Outro procedimento no mesmo atendimento
                      </button>
                      {procItens.length > 1 && (
                        <span style={{ fontSize: 13, color: "var(--text-muted)" }}>
                          Total: <strong style={{ color: "var(--text)" }}>{brl(procItens.reduce((t, it) => t + (Number(it.custo) || 0), 0))}</strong>
                        </span>
                      )}
                    </div>
                  )}
                  <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
                    Valor sugerido pelo catálogo ao escolher o procedimento; ajuste se necessário. Usado em relatórios e comissões.
                  </span>
                </div>
                <div className="form-group">
                  <label className="form-label">Profissional responsável</label>
                  <select className="form-control" value={procProfId} onChange={(e) => setProcProfId(e.target.value)}>
                    <option value="">Não atribuído</option>
                    {profissionais.map((pr) => (
                      <option key={pr.id} value={String(pr.id)}>{pr.nome}</option>
                    ))}
                  </select>
                  {procEstado === "realizado" && !procProfId && (
                    <span style={{ fontSize: 11, color: "var(--warning)" }}>Atribua um profissional para que a produção entre no relatório de comissões.</span>
                  )}
                </div>
                <div className="form-group">
                  <label className="form-label">Observações</label>
                  <textarea
                    className="form-control"
                    rows={3}
                    placeholder="Anotações do procedimento..."
                    value={procObs}
                    onChange={(e) => setProcObs(e.target.value)}
                  />
                </div>

                {/* ── Pagamento ─────────────────────────────── */}
                <div style={{ borderTop: "1px solid var(--border)", paddingTop: 14, marginTop: 4 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 10 }}>Pagamento</div>
                  <div className="form-row form-row-2">
                    <div className="form-group">
                      <label className="form-label">Forma de pagamento</label>
                      <select className="form-control" value={procFormaPagto} onChange={(e) => setProcFormaPagto(e.target.value)}>
                        <option value="">Não informada</option>
                        {FORMAS_PAGAMENTO.map((f) => (
                          <option key={f} value={f}>{f}</option>
                        ))}
                      </select>
                    </div>
                    <div className="form-group">
                      <label className="form-label">Situação</label>
                      <div style={{ display: "flex", gap: 16, alignItems: "center", paddingTop: 8 }}>
                        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, cursor: "pointer" }}>
                          <input type="checkbox" checked={procPago} onChange={(e) => setProcPago(e.target.checked)} />
                          Pago
                        </label>
                        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, cursor: "pointer" }}>
                          <input type="checkbox" checked={procNf} onChange={(e) => setProcNf(e.target.checked)} />
                          NF emitida
                        </label>
                      </div>
                    </div>
                  </div>
                  <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
                    Registro do prontuário. Não gera cobrança em A Receber — isso continua vindo do orçamento aprovado.
                  </span>
                </div>

                {/* ── Retorno ───────────────────────────────── */}
                <div style={{ borderTop: "1px solid var(--border)", paddingTop: 14, marginTop: 14 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 10 }}>Retorno</div>
                  <div className="form-row form-row-2">
                    <div className="form-group">
                      <label className="form-label">Retorno em</label>
                      <input
                        type="date"
                        className="form-control"
                        value={procRetornoEm}
                        onChange={(e) => setProcRetornoEm(e.target.value)}
                      />
                    </div>
                    <div className="form-group">
                      <label className="form-label">Observação do retorno</label>
                      <input
                        type="text"
                        className="form-control"
                        placeholder="Ex: reavaliar canal, trocar provisório…"
                        value={procRetornoObs}
                        onChange={(e) => setProcRetornoObs(e.target.value)}
                      />
                    </div>
                  </div>
                  <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
                    Ao salvar, se este for o retorno mais próximo do paciente, ele passa a aparecer na tela Retornos.
                  </span>
                </div>
              </div>
              <div className="modal-footer">
                <button className="btn btn-outline" onClick={() => setIsProcModalOpen(false)}>
                  Cancelar
                </button>
                <button className="btn btn-primary" onClick={handleSaveProcedimento}>
                  {procItens.length > 1 ? `Salvar ${procItens.length} procedimentos` : "Salvar"}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Modal Ficha Dente */}
        {isFichaDenteOpen && (
          <div className="modal-overlay open" onClick={(e) => e.target === e.currentTarget && setIsFichaDenteOpen(false)}>
            <div className="modal">
              <div className="modal-header">
                <span className="modal-title">Ficha do Dente {selectedDenteNum}</span>
                <button className="modal-close" onClick={() => setIsFichaDenteOpen(false)}>
                  &times;
                </button>
              </div>
              <div className="modal-body" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {procsDenteSelecionado.length === 0 ? (
                  <p style={{ color: "var(--text-muted)", textAlign: "center" }}>Nenhum procedimento neste dente.</p>
                ) : (
                  procsDenteSelecionado.map((p: any) => (
                    <div
                      key={p.id}
                      className="card"
                      style={{ padding: 12, border: "1px solid var(--border)", background: "var(--bg2)" }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 8 }}>
                        <div>
                          <div style={{ fontWeight: 600, fontSize: 14, color: "var(--text-dark)" }}>{p.nome || p.procedimento}</div>
                          <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{p.data ? dataBR(p.data) : "Sem data"}</div>
                          {p.faces?.[selectedDenteNum]?.length > 0 && (
                            <div style={{ fontSize: 12, marginTop: 4 }}>
                              Faces: <strong>{rotuloFaces(selectedDenteNum, p.faces[selectedDenteNum])}</strong>
                            </div>
                          )}
                        </div>
                        <span className={`badge badge-${p.estado === "realizado" ? "success" : p.estado === "a-realizar" ? "info" : "warning"}`}>
                          {p.estado || p.status}
                        </span>
                      </div>
                      {p.obs && <p style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 8 }}>Obs: {p.obs}</p>}
                      <div style={{ display: "flex", gap: 8 }}>
                        <button className="btn btn-outline btn-sm" style={{ flex: 1 }} onClick={() => handleEditProc(p)}>
                          Editar
                        </button>
                        <button
                          className="btn btn-outline btn-sm"
                          style={{ flex: 1, color: "var(--danger)", borderColor: "rgba(239,68,68,0.2)" }}
                          onClick={() => handleRemoveProcedimento(p.id)}
                        >
                          Excluir
                        </button>
                      </div>
                    </div>
                  ))
                )}
                <button
                  className="btn btn-primary btn-sm"
                  style={{ width: "100%", marginTop: 12 }}
                  onClick={() => {
                    setIsFichaDenteOpen(false);
                    handleOpenProcModal(selectedDenteNum);
                  }}
                >
                  + Novo Procedimento no Dente {selectedDenteNum}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Modal Editar Perfil */}
        {isEditProfileOpen && (
          <div className="modal-overlay open" onClick={(e) => e.target === e.currentTarget && setIsEditProfileOpen(false)}>
            <div className="modal">
              <div className="modal-header">
                <span className="modal-title">Editar Perfil do Paciente</span>
                <button className="modal-close" onClick={() => setIsEditProfileOpen(false)}>
                  &times;
                </button>
              </div>
              <div className="modal-body">
                <div className="form-group">
                  <label className="form-label">Nome Completo *</label>
                  <input type="text" className="form-control" value={editNome} onChange={(e) => setEditNome(e.target.value)} />
                </div>
                <div className="form-row form-row-2">
                  <div className="form-group">
                    <label className="form-label">CPF</label>
                    <input type="text" className="form-control" value={editCpf} onChange={(e) => setEditCpf(e.target.value)} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Telefone *</label>
                    <input type="text" className="form-control" value={editTel} onChange={(e) => setEditTel(e.target.value)} />
                  </div>
                </div>
                <div className="form-row form-row-2">
                  <div className="form-group">
                    <label className="form-label">Data de Nascimento</label>
                    <input type="date" className="form-control" value={editNascimento} onChange={(e) => setEditNascimento(e.target.value)} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Plano</label>
                    <select className="form-control" value={editPlano} onChange={(e) => setEditPlano(e.target.value)}>
                      <option value="Particular">Particular</option>
                      <option value="Unimed">Unimed</option>
                      <option value="Bradesco Saúde">Bradesco Saúde</option>
                    </select>
                  </div>
                </div>
              </div>
              <div className="modal-footer">
                <button className="btn btn-outline" onClick={() => setIsEditProfileOpen(false)}>
                  Cancelar
                </button>
                <button className="btn btn-primary" onClick={handleSaveProfile}>
                  Salvar Alterações
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </>
  );
}

export default function ProntuarioPage() {
  return (
    <Suspense fallback={<div>Carregando prontuário...</div>}>
      <ProntuarioContent />
    </Suspense>
  );
}
