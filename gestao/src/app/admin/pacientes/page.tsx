"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { DB, camposAlterados, possiveisDuplicados, nomeNormalizado } from "@/lib/db";
import { Paciente } from "@/lib/types";
import { TERMO_LGPD_TEXTO, TERMO_LGPD_VERSAO } from "@/lib/lgpd/termo";
import Topbar from "@/components/Topbar";
import { useToast } from "@/components/Toast";
import EmptyState from "@/components/EmptyState";

const norm = (s: string) => s.trim().toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");

// Converte dd/mm/aaaa -> aaaa-mm-dd; mantém aaaa-mm-dd; senão "".
const parseData = (v: string): string => {
  const t = (v || "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
  const m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return "";
};

// Parser de CSV simples (detecta , ou ; e remove aspas).
function parseCSV(texto: string): Paciente[] {
  const linhas = texto.split(/\r?\n/).filter((l) => l.trim());
  if (linhas.length < 2) return [];
  const delim = (linhas[0].match(/;/g)?.length ?? 0) > (linhas[0].match(/,/g)?.length ?? 0) ? ";" : ",";
  const corta = (l: string) => l.split(delim).map((c) => c.trim().replace(/^"(.*)"$/, "$1"));
  const cabec = corta(linhas[0]).map(norm);
  const idx = (...nomes: string[]) => cabec.findIndex((c) => nomes.includes(c));
  const iNome = idx("nome", "paciente", "nome completo");
  const iCpf = idx("cpf");
  const iTel = idx("telefone", "tel", "celular", "fone", "whatsapp", "contato");
  const iNasc = idx("nascimento", "data de nascimento", "data nascimento", "dn", "nasc");
  const iEmail = idx("email", "e-mail");
  const iPlano = idx("plano", "convenio", "convênio");

  const out: Paciente[] = [];
  for (let i = 1; i < linhas.length; i++) {
    const col = corta(linhas[i]);
    const nome = iNome >= 0 ? col[iNome] : col[0];
    if (!nome) continue;
    out.push({
      nome,
      cpf: iCpf >= 0 ? col[iCpf] ?? "" : "",
      tel: iTel >= 0 ? col[iTel] ?? "" : "",
      nascimento: iNasc >= 0 ? parseData(col[iNasc] ?? "") : "",
      email: iEmail >= 0 ? col[iEmail] ?? "" : "",
      plano: iPlano >= 0 ? col[iPlano] || "Particular" : "Particular",
      status: "Ativo",
    });
  }
  return out;
}

export default function PacientesPage() {
  const router = useRouter();
  const { showToast, confirm } = useToast();
  const [patients, setPatients] = useState<Paciente[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<"dados" | "contato" | "endereco" | "lgpd">("dados");

  // Numeração de prontuários (por data da anamnese)
  const [numeracaoOpen, setNumeracaoOpen] = useState(false);
  const [numeracaoPreview, setNumeracaoPreview] = useState<
    { paciente: Paciente; numero: number; data: string; origem: string }[]
  >([]);
  const [numerando, setNumerando] = useState(false);

  // Form State
  const [nome, setNome] = useState("");
  const [nascimento, setNascimento] = useState("");
  const [cpf, setCpf] = useState("");
  const [tel, setTel] = useState("");
  const [plano, setPlano] = useState("Particular");
  const [sexo, setSexo] = useState("");
  const [estadoCivil, setEstadoCivil] = useState("");
  const [rg, setRg] = useState("");
  const [orgaoEmissor, setOrgaoEmissor] = useState("");
  const [email, setEmail] = useState("");
  const [contatoEmergencia, setContatoEmergencia] = useState("");
  const [telEmergencia, setTelEmergencia] = useState("");
  const [cep, setCep] = useState("");
  const [endereco, setEndereco] = useState("");
  const [numero, setNumero] = useState("");
  const [complemento, setComplemento] = useState("");
  const [bairro, setBairro] = useState("");
  const [cidade, setCidade] = useState("");
  const [uf, setUf] = useState("BA");
  const [statusPac, setStatusPac] = useState<"Ativo" | "Inativo">("Ativo");

  // Mesclar duplicados: o paciente da linha (remover) entra no escolhido (manter).
  const [mesclarDe, setMesclarDe] = useState<Paciente | null>(null);
  const [mesclarPara, setMesclarPara] = useState("");
  const [mesclando, setMesclando] = useState(false);
  // LGPD — consentimento
  const [consentimentoLgpd, setConsentimentoLgpd] = useState(false);
  const [consentimentoWhatsapp, setConsentimentoWhatsapp] = useState(false);
  const [consentEm, setConsentEm] = useState("");       // preservado ao editar
  const [consentVersao, setConsentVersao] = useState(""); // preservado ao editar

  // Importação em lote (CSV)
  const [importOpen, setImportOpen] = useState(false);
  const [csvText, setCsvText] = useState("");
  const [importando, setImportando] = useState(false);
  const importPreview = csvText.trim() ? parseCSV(csvText) : [];

  useEffect(() => {
    loadData();
  }, []);

  // Fechar sem salvar pede confirmação se já tem algo digitado (antes perdia tudo num clique fora).
  // (o confirm é o diálogo do app, assíncrono: sem o await ele fechava sem perguntar.)
  const fecharModal = async () => {
    if (nome.trim() && !(await confirm("Fechar sem salvar? O que foi digitado será perdido.", { okLabel: "Fechar sem salvar", cancelLabel: "Continuar editando" }))) return;
    setIsModalOpen(false);
  };

  const onArquivoCsv = (file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setCsvText(String(reader.result || ""));
    reader.readAsText(file);
  };

  const importar = async () => {
    if (importPreview.length === 0) {
      showToast("Nenhum paciente válido encontrado no CSV.", "error");
      return;
    }
    // Quem já está cadastrado (mesmo nome ou CPF) não entra de novo.
    const novos = importPreview.filter((p) => possiveisDuplicados(patients, p).length === 0);
    const repetidos = importPreview.length - novos.length;
    if (repetidos > 0) {
      const ok = await confirm(
        `${repetidos} paciente(s) do arquivo já estão cadastrados (mesmo nome ou CPF) e serão ignorados. ` +
          `Importar os outros ${novos.length}?`,
        { okLabel: `Importar ${novos.length}` },
      );
      if (!ok) return;
      if (!novos.length) return;
    }
    setImportando(true);
    try {
      const n = await DB.pacientes.importar(novos);
      setImportOpen(false);
      setCsvText("");
      await loadData();
      showToast(`${n} paciente(s) importado(s).`, "success");
    } catch {
      showToast("Falha ao importar. Verifique o arquivo.", "error");
    } finally {
      setImportando(false);
    }
  };

  const loadData = async () => {
    setPatients(await DB.pacientes.list());
  };

  const iniciais = (nomeCompleto: string) => {
    const partes = nomeCompleto.trim().split(" ");
    return partes.length >= 2
      ? partes[0][0].toUpperCase() + partes[partes.length - 1][0].toUpperCase()
      : partes[0][0].toUpperCase();
  };

  // Preenche/limpa os campos do formulário a partir de um paciente (ou em branco).
  const preencherForm = (p?: Paciente) => {
    setNome(p?.nome ?? "");
    setNascimento(p?.nascimento ?? "");
    setCpf(p?.cpf ?? "");
    setTel(p?.tel ?? "");
    setPlano(p?.plano ?? "Particular");
    setSexo(p?.sexo ?? "");
    setEstadoCivil(p?.estadoCivil ?? "");
    setRg(p?.rg ?? "");
    setOrgaoEmissor(p?.orgaoEmissor ?? "");
    setEmail(p?.email ?? "");
    setContatoEmergencia(p?.contatoEmergencia ?? "");
    setTelEmergencia(p?.telEmergencia ?? "");
    setCep(p?.cep ?? "");
    setEndereco(p?.endereco ?? "");
    setNumero(p?.numero ?? "");
    setComplemento(p?.complemento ?? "");
    setBairro(p?.bairro ?? "");
    setCidade(p?.cidade ?? "");
    setUf(p?.uf || "BA");
    setStatusPac(p?.status ?? "Ativo");
    setConsentimentoLgpd(p?.consentimentoLgpd ?? false);
    setConsentimentoWhatsapp(p?.consentimentoWhatsapp ?? false);
    setConsentEm(p?.consentimentoLgpdEm ?? "");
    setConsentVersao(p?.consentimentoLgpdVersao ?? "");
  };

  // ── Numeração de prontuários ────────────────────────────────
  // O número do prontuário NÃO é o id do banco (que pula a cada cadastro de
  // teste apagado). É atribuído de uma vez, por ordem da DATA DA ANAMNESE:
  // quem fez a anamnese primeiro é o #1. Só roda quando a clínica mandar,
  // e mostra a ordem completa para conferência antes de gravar.
  const abrirNumeracao = async () => {
    const [todos, anamneses] = await Promise.all([DB.pacientes.list(), DB.anamneses.list()]);

    // Data de referência de cada paciente = a anamnese MAIS ANTIGA dele.
    const primeiraAnamnese = new Map<number, string>();
    anamneses.forEach((a) => {
      if (a.pacienteId == null) return;
      const d = (a.data || a.criadoEm || "").slice(0, 10);
      if (!d) return;
      const atual = primeiraAnamnese.get(a.pacienteId);
      if (!atual || d < atual) primeiraAnamnese.set(a.pacienteId, d);
    });

    const comData = todos.map((p) => {
      const daAnamnese = p.id != null ? primeiraAnamnese.get(p.id) : undefined;
      return {
        paciente: p,
        // Sem anamnese, cai para a data do cadastro — e a tela avisa,
        // para a clínica decidir se ajusta antes de aplicar.
        data: daAnamnese || (p.criadoEm || "").slice(0, 10) || "",
        origem: daAnamnese ? "anamnese" : "cadastro",
      };
    });

    comData.sort((a, b) => {
      if (a.data && b.data && a.data !== b.data) return a.data.localeCompare(b.data);
      if (a.data && !b.data) return -1;
      if (!a.data && b.data) return 1;
      return a.paciente.nome.localeCompare(b.paciente.nome, "pt-BR");
    });

    setNumeracaoPreview(comData.map((x, i) => ({ ...x, numero: i + 1 })));
    setNumeracaoOpen(true);
  };

  const aplicarNumeracao = async () => {
    if (!(await confirm(
      `Isto vai gravar o número do prontuário de ${numeracaoPreview.length} paciente(s), começando no #1. ` +
      `Números já existentes serão substituídos. Confirma?`,
      { okLabel: "Numerar" },
    ))) return;

    setNumerando(true);
    // Pula quem já tem o número certo: se parar no meio, "Numerar" de novo continua.
    const faltam = numeracaoPreview.filter((it) => Number(it.paciente.prontuario) !== it.numero);
    let feitos = 0;
    try {
      for (const item of faltam) {
        await DB.pacientes.atualizar(item.paciente.id!, { prontuario: item.numero });
        item.paciente.prontuario = item.numero;
        feitos++;
      }
      setNumeracaoOpen(false);
      await loadData();
      showToast(`${numeracaoPreview.length} prontuário(s) numerados.`, "success");
    } catch {
      // A janela continua aberta: clicar em "Numerar" de novo faz só os que faltam.
      showToast(`Parou no meio: ${feitos} de ${faltam.length} gravados. Clique em Numerar de novo para continuar.`, "error");
    } finally {
      setNumerando(false);
    }
  };

  const handleOpenNewModal = () => {
    setEditingId(null);
    preencherForm();
    setActiveTab("dados");
    setIsModalOpen(true);
  };

  // Atalho do dashboard ("Novo paciente") chega com ?novo=1 → já abre o cadastro.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("novo") === "1") {
      window.history.replaceState(null, "", "/admin/pacientes");
      setTimeout(handleOpenNewModal, 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleOpenEditModal = (p: Paciente) => {
    setEditingId(p.id ?? null);
    preencherForm(p);
    setActiveTab("dados");
    setIsModalOpen(true);
  };

  // "Editar Perfil" do prontuário chega com ?editar=ID&voltar=prontuario: abre o
  // cadastro completo (o mesmo formulário daqui) e, ao salvar, volta ao prontuário.
  const [voltarProntuario, setVoltarProntuario] = useState<number | null>(null);
  useEffect(() => {
    const qs = new URLSearchParams(window.location.search);
    const id = Number(qs.get("editar"));
    if (!id) return;
    window.history.replaceState(null, "", "/admin/pacientes");
    (async () => {
      const p = await DB.pacientes.get(id);
      if (!p) return showToast("Paciente não encontrado.", "error");
      if (qs.get("voltar") === "prontuario") setVoltarProntuario(id);
      handleOpenEditModal(p);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSave = async () => {
    if (!nome) {
      showToast("Preencha o nome do paciente.", "error");
      return;
    }

    const prev = editingId ? patients.find((x) => x.id === editingId) : undefined;
    // Carimba data + versão quando o consentimento passa a valer (novo ou de false→true).
    let consentimentoLgpdEm = consentEm;
    let consentimentoLgpdVersao = consentVersao;
    if (consentimentoLgpd && !prev?.consentimentoLgpd) {
      consentimentoLgpdEm = new Date().toISOString();
      consentimentoLgpdVersao = TERMO_LGPD_VERSAO;
    }

    // Mesmo nome ou CPF de outro paciente: avisa antes (duplicado vira bagunça
    // de histórico e de agenda). Na edição, só se nome/CPF mudaram.
    const mudouIdentidade = !prev || prev.nome !== nome || prev.cpf !== cpf;
    const iguais = mudouIdentidade ? possiveisDuplicados(patients, { nome, cpf }, editingId ?? undefined) : [];
    if (iguais.length) {
      const quem = iguais.map((p) => `${p.nome}${p.cpf ? ` (CPF ${p.cpf})` : ""}`).join(", ");
      const seguir = await confirm(
        `Já existe paciente com este nome ou CPF: ${quem}.\n\nSalvar mesmo assim? ` +
          `Se for a mesma pessoa, cancele e use o cadastro que já existe (ou "Mesclar" na lista).`,
        { okLabel: "Salvar mesmo assim", cancelLabel: "Voltar e conferir", danger: true },
      );
      if (!seguir) return;
    }

    const paciente: Paciente = {
      ...(editingId ? { id: editingId } : {}),
      nome, nascimento, cpf, tel, plano: plano.trim() || "Particular",
      status: statusPac,
      sexo, estadoCivil, rg, orgaoEmissor, email,
      contatoEmergencia, telEmergencia,
      cep, endereco, numero, complemento, bairro, cidade, uf,
      consentimentoLgpd, consentimentoWhatsapp,
      consentimentoLgpdEm, consentimentoLgpdVersao,
    };

    try {
      // Edição: grava só o que mudou neste formulário, comparando com o cadastro
      // ATUAL do banco — não desfaz o que outra pessoa corrigiu nesse meio-tempo.
      let salvo: Paciente;
      if (editingId) {
        const atual = (await DB.pacientes.get(editingId)) ?? prev ?? paciente;
        const antesDoForm = prev ?? atual;
        salvo = await DB.pacientes.atualizar(editingId, camposAlterados(antesDoForm, paciente));
      } else {
        salvo = await DB.pacientes.save(paciente);
      }

      // Consultas agendadas ANTES do cadastro existir ficaram sem paciente_id e
      // não apareciam no histórico dele. Liga essas agora, pelo nome.
      let vinculadas = 0;
      if (salvo?.id) {
        try {
          vinculadas = await DB.agendamentos.vincularPorNome(salvo.id, nome);
        } catch { /* vínculo é um extra: nunca derruba o cadastro */ }
      }

      setIsModalOpen(false);
      if (voltarProntuario != null && editingId === voltarProntuario) {
        setVoltarProntuario(null);
        showToast("Paciente atualizado.", "success");
        router.push(`/admin/prontuario?id=${voltarProntuario}`);
        return;
      }
      await loadData();
      showToast(
        vinculadas > 0
          ? `${editingId ? "Paciente atualizado" : "Paciente cadastrado"}. ${vinculadas} consulta(s) da agenda vinculada(s) ao histórico.`
          : editingId ? "Paciente atualizado." : "Paciente cadastrado.",
        "success",
      );
    } catch {
      showToast("Não foi possível salvar o paciente. Tente novamente.", "error");
    }
  };

  // "Excluir" manda para a LIXEIRA (30 dias, dá para restaurar). Nada é apagado
  // na hora — antes, um clique apagava procedimentos, anamneses e anexos sem volta.
  const handleDelete = async (p: Paciente) => {
    if (p.id == null) return;
    const ok = await confirm(
      `Mover "${p.nome}" para a lixeira?\n\nEle some da lista e dos agendamentos novos, mas nada é apagado: ` +
        `fica 30 dias na lixeira e você pode restaurar quando quiser. Passados os 30 dias, é apagado de vez ` +
        `(exceto quem tem pagamentos registrados, que nunca é apagado).\n\nSe ele só não atende mais, prefira "Inativo" no cadastro.`,
      { okLabel: "Mover para a lixeira", danger: true },
    );
    if (!ok) return;
    try {
      await DB.pacientes.paraLixeira(p.id);
      DB.auditoria.registrar("exclusao", "paciente", p.id, `${p.nome} → lixeira`);
      await loadData();
      showToast("Paciente movido para a lixeira.", "success");
    } catch {
      showToast("Não foi possível mover para a lixeira.", "error");
    }
  };

  // ── Lixeira ──
  const [lixeiraOpen, setLixeiraOpen] = useState(false);
  const [lixeira, setLixeira] = useState<Paciente[]>([]);
  const [agoraLixeira, setAgoraLixeira] = useState(0); // "agora" fixado ao abrir (Date.now() não pode ser chamado no render)
  const abrirLixeira = async () => {
    setLixeira(await DB.pacientes.listarLixeira());
    setAgoraLixeira(Date.now());
    setLixeiraOpen(true);
  };
  const diasRestantes = (p: Paciente) =>
    p.excluidoEm ? Math.max(0, 30 - Math.floor((agoraLixeira - new Date(p.excluidoEm).getTime()) / 86400000)) : 30;
  const restaurar = async (p: Paciente) => {
    if (p.id == null) return;
    try {
      await DB.pacientes.restaurar(p.id);
      DB.auditoria.registrar("edicao", "paciente", p.id, `${p.nome} restaurado da lixeira`);
      setLixeira(await DB.pacientes.listarLixeira());
      await loadData();
      showToast(`"${p.nome}" restaurado.`, "success");
    } catch {
      showToast("Não foi possível restaurar.", "error");
    }
  };
  const apagarDeVez = async (p: Paciente) => {
    if (p.id == null) return;
    if (await DB.pacientes.temFinanceiro(p.id)) {
      showToast("Este paciente tem pagamentos registrados e não pode ser apagado de vez (o dinheiro sumiria do caixa). Restaure e deixe como Inativo.", "error");
      return;
    }
    const ok = await confirm(
      `Apagar "${p.nome}" DE VEZ? Procedimentos, anamneses, evoluções, documentos, anexos e orçamentos dele serão apagados e não dá para recuperar.`,
      { okLabel: "Apagar de vez", danger: true },
    );
    if (!ok) return;
    try {
      await DB.pacientes.remove(p.id);
      DB.auditoria.registrar("exclusao", "paciente", p.id, `${p.nome} apagado definitivamente`);
      setLixeira(await DB.pacientes.listarLixeira());
      showToast("Paciente apagado definitivamente.", "success");
    } catch {
      showToast("Não foi possível apagar.", "error");
    }
  };

  const confirmarMesclar = async () => {
    if (!mesclarDe?.id || !mesclarPara) return;
    const destino = patients.find((x) => x.id === Number(mesclarPara));
    if (!destino?.id) return;
    const ok = await confirm(
      `Juntar "${mesclarDe.nome}" em "${destino.nome}"?\n\nTudo de "${mesclarDe.nome}" (procedimentos, anamneses, ` +
        `cobranças, orçamentos, documentos, anexos, consultas) passa para "${destino.nome}". Os dados que faltam no ` +
        `cadastro de "${destino.nome}" são completados com os de "${mesclarDe.nome}", e "${mesclarDe.nome}" deixa de existir. ` +
        `Não dá para desfazer.`,
      { okLabel: "Mesclar", danger: true },
    );
    if (!ok) return;
    setMesclando(true);
    try {
      await DB.pacientes.mesclar(destino.id, mesclarDe.id);
      DB.auditoria.registrar("edicao", "paciente", destino.id, `mesclado com "${mesclarDe.nome}" (#${mesclarDe.id})`);
      setMesclarDe(null);
      setMesclarPara("");
      await loadData();
      showToast(`Pacientes mesclados em "${destino.nome}".`, "success");
    } catch (e) {
      showToast(e instanceof Error && e.message ? `Não foi possível mesclar: ${e.message}` : "Não foi possível mesclar.", "error");
    } finally {
      setMesclando(false);
    }
  };

  const abrirProntuario = (p: Paciente) => {
    localStorage.setItem("lcr-selected-paciente", JSON.stringify({ id: p.id }));
    router.push(`/admin/prontuario?id=${p.id}`);
  };

  // Nome sem acento/maiúscula; CPF e telefone só pelos dígitos (ignora máscara).
  const buscaNome = nomeNormalizado(search);
  const buscaDigitos = search.replace(/\D/g, "");
  const filteredPatients = patients.filter((p) => {
    const matchesSearch =
      !buscaNome ||
      nomeNormalizado(p.nome).includes(buscaNome) ||
      (buscaDigitos.length >= 3 &&
        ((p.cpf ?? "").replace(/\D/g, "").includes(buscaDigitos) || (p.tel ?? "").replace(/\D/g, "").includes(buscaDigitos)));
    const matchesStatus = !statusFilter || p.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  return (
    <>
      <Topbar title="Pacientes">
        <button className="btn btn-outline" onClick={() => { setCsvText(""); setImportOpen(true); }}>
          <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: 15, height: 15 }}>
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" />
          </svg>
          Importar
        </button>
        <button className="btn btn-outline" onClick={() => router.push("/admin/importar-ficha")} title="Fotografe a ficha e a IA preenche tudo">
          <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: 15, height: 15 }}>
            <path d="M12 3v3M12 18v3M3 12h3M18 12h3" />
            <path d="M9 9l-1.5-1.5M16.5 16.5L15 15M15 9l1.5-1.5M7.5 16.5L9 15" />
            <circle cx="12" cy="12" r="3" />
          </svg>
          Adicionar fichas (IA)
        </button>
        <button className="btn btn-outline" onClick={abrirNumeracao} title="Atribuir o número do prontuário por ordem da data da anamnese">
          <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: 15, height: 15 }}>
            <path d="M4 6h16M4 12h16M4 18h16M8 3v3M8 15v3" />
          </svg>
          Numerar prontuários
        </button>
        <button className="btn btn-outline" onClick={abrirLixeira} title="Pacientes excluídos (ficam 30 dias)">
          <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: 15, height: 15 }}>
            <polyline points="3 6 5 6 21 6" />
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
          </svg>
          Lixeira
        </button>
        <button className="btn btn-primary" onClick={handleOpenNewModal}>
          <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: 15, height: 15 }}>
            <path d="M12 5v14M5 12h14" />
          </svg>
          Novo Paciente
        </button>
      </Topbar>

      <main className="page-content">
        {/* Filtros */}
        <div className="card mb-6">
          <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <div className="search-bar" style={{ flex: 1, minWidth: 220 }}>
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: 15, height: 15 }}>
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.35-4.35" />
              </svg>
              <input
                type="text"
                placeholder="Buscar por nome, CPF ou telefone…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <select
              className="form-control"
              style={{ width: "auto", fontSize: 13 }}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="">Todos os status</option>
              <option value="Ativo">Ativos</option>
              <option value="Inativo">Inativos</option>
            </select>
            <select className="form-control" style={{ width: "auto", fontSize: 13 }}>
              <option>Todos os planos</option>
              <option>Particular</option>
              <option>Unimed</option>
              <option>Bradesco Saúde</option>
            </select>
          </div>
        </div>

        {/* Tabela */}
        <div className="card">
          <div className="card-header">
            <span className="card-title">Lista de Pacientes</span>
            <span className="text-muted">{filteredPatients.length} pacientes</span>
          </div>
          {filteredPatients.length === 0 ? (
            <EmptyState
              icon={
                <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.7" style={{ width: 26, height: 26 }}>
                  <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                  <circle cx="9" cy="7" r="4" />
                  <path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
                </svg>
              }
              title={search || statusFilter ? "Nenhum paciente encontrado" : "Nenhum paciente cadastrado"}
              hint={search || statusFilter ? "Tente ajustar a busca ou os filtros." : "Cadastre o primeiro paciente para começar."}
              action={
                !search && !statusFilter ? (
                  <button className="btn btn-primary btn-sm" onClick={handleOpenNewModal}>
                    + Cadastrar paciente
                  </button>
                ) : undefined
              }
            />
          ) : (
            <div className="table-wrapper">
              <table>
                <thead>
                  <tr>
                    <th>Paciente</th>
                    <th>CPF</th>
                    <th>Telefone</th>
                    <th>Plano</th>
                    <th>Última Consulta</th>
                    <th>Status</th>
                    <th>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPatients.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                          <div className="patient-avatar">{iniciais(p.nome)}</div>
                          <button
                            onClick={() => abrirProntuario(p)}
                            style={{
                              fontWeight: 600,
                              color: "var(--primary-darker)",
                              textDecoration: "none",
                              fontSize: 13,
                              border: "none",
                              background: "none",
                              cursor: "pointer",
                              padding: 0,
                            }}
                          >
                            {p.nome}
                          </button>
                        </div>
                      </td>
                      <td style={{ fontSize: 13, color: "var(--text-muted)" }}>{p.cpf}</td>
                      <td style={{ fontSize: 13 }}>{p.tel}</td>
                      <td style={{ fontSize: 13 }}>{p.plano}</td>
                      <td style={{ fontSize: 13, color: "var(--text-muted)" }}>—</td>
                      <td>
                        <span className={`badge ${p.status === "Ativo" ? "badge-success" : "badge-danger"}`}>
                          {p.status}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                          <button onClick={() => abrirProntuario(p)} className="btn btn-outline btn-sm">
                            Prontuário
                          </button>
                          <button onClick={() => handleOpenEditModal(p)} className="icon-btn" title="Editar paciente">
                            <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                              <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                              <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                            </svg>
                          </button>
                          <button
                            onClick={() => {
                              setMesclarDe(p);
                              const sug = possiveisDuplicados(patients, { nome: p.nome, cpf: p.cpf }, p.id)[0];
                              setMesclarPara(sug?.id ? String(sug.id) : "");
                            }}
                            className="icon-btn"
                            title="Mesclar com outro cadastro (paciente duplicado)"
                          >
                            <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                              <path d="M8 3v5a4 4 0 0 0 4 4h0a4 4 0 0 1 4 4v5M16 3v5a4 4 0 0 1-4 4" />
                            </svg>
                          </button>
                          <button onClick={() => handleDelete(p)} className="icon-btn danger" title="Excluir paciente">
                            <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                              <polyline points="3 6 5 6 21 6" />
                              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                            </svg>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Modal Lixeira */}
        {lixeiraOpen && (
          <div className="modal-overlay open" onClick={(e) => e.target === e.currentTarget && setLixeiraOpen(false)}>
            <div className="modal" style={{ maxWidth: 560 }}>
              <div className="modal-header">
                <span className="modal-title">Lixeira de pacientes</span>
                <button className="modal-close" onClick={() => setLixeiraOpen(false)}>&times;</button>
              </div>
              <div className="modal-body">
                <p style={{ fontSize: 13, color: "var(--text-muted)", marginBottom: 12, lineHeight: 1.5 }}>
                  Pacientes excluídos ficam aqui por 30 dias. Restaurar traz tudo de volta (prontuário, anamneses, pagamentos).
                  Depois de 30 dias são apagados de vez, exceto quem tem pagamentos registrados.
                </p>
                {lixeira.length === 0 ? (
                  <div style={{ textAlign: "center", padding: 24, color: "var(--text-muted)" }}>A lixeira está vazia.</div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {lixeira.map((p) => (
                      <div key={p.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, border: "1px solid var(--border)", borderRadius: 8, padding: "10px 12px" }}>
                        <div>
                          <strong style={{ fontSize: 13.5 }}>{p.nome}</strong>
                          <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                            excluído em {p.excluidoEm ? new Date(p.excluidoEm).toLocaleDateString("pt-BR") : "—"}
                            {p.excluidoPor ? ` por ${p.excluidoPor}` : ""} · {diasRestantes(p)} dia(s) restante(s)
                          </div>
                        </div>
                        <div style={{ display: "flex", gap: 6 }}>
                          <button className="btn btn-primary btn-sm" onClick={() => restaurar(p)}>Restaurar</button>
                          <button className="btn btn-outline btn-sm" style={{ color: "var(--danger)" }} onClick={() => apagarDeVez(p)}>Apagar de vez</button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="modal-footer">
                <button className="btn btn-primary" onClick={() => setLixeiraOpen(false)}>Fechar</button>
              </div>
            </div>
          </div>
        )}

        {/* Modal Mesclar */}
        {mesclarDe && (
          <div className="modal-overlay open" onClick={(e) => e.target === e.currentTarget && !mesclando && setMesclarDe(null)}>
            <div className="modal">
              <div className="modal-header">
                <span className="modal-title">Mesclar paciente duplicado</span>
                <button className="modal-close" onClick={() => setMesclarDe(null)} disabled={mesclando}>&times;</button>
              </div>
              <div className="modal-body">
                <p style={{ fontSize: 13.5, marginBottom: 14, lineHeight: 1.5 }}>
                  <strong>{mesclarDe.nome}</strong>
                  {mesclarDe.cpf ? ` · CPF ${mesclarDe.cpf}` : ""} vai ser juntado em outro cadastro e deixar de existir.
                  Tudo o que é dele passa para o cadastro escolhido abaixo.
                </p>
                <div className="form-group">
                  <label className="form-label">Juntar em (cadastro que fica)</label>
                  <select className="form-control" value={mesclarPara} onChange={(e) => setMesclarPara(e.target.value)}>
                    <option value="">Escolha o paciente…</option>
                    {(() => {
                      const sug = possiveisDuplicados(patients, { nome: mesclarDe.nome, cpf: mesclarDe.cpf }, mesclarDe.id);
                      const outros = patients
                        .filter((x) => x.id !== mesclarDe.id && !sug.some((s) => s.id === x.id))
                        .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
                      return (
                        <>
                          {sug.length > 0 && (
                            <optgroup label="Parecem a mesma pessoa">
                              {sug.map((x) => <option key={x.id} value={x.id}>{x.nome}{x.cpf ? ` · ${x.cpf}` : ""}</option>)}
                            </optgroup>
                          )}
                          <optgroup label="Todos os pacientes">
                            {outros.map((x) => <option key={x.id} value={x.id}>{x.nome}{x.cpf ? ` · ${x.cpf}` : ""}</option>)}
                          </optgroup>
                        </>
                      );
                    })()}
                  </select>
                </div>
              </div>
              <div className="modal-footer">
                <button className="btn btn-outline" onClick={() => setMesclarDe(null)} disabled={mesclando}>Cancelar</button>
                <button className="btn btn-danger" onClick={confirmarMesclar} disabled={!mesclarPara || mesclando}>
                  {mesclando ? "Mesclando…" : "Mesclar"}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Modal Novo Paciente */}
        {isModalOpen && (
          <div className="modal-overlay open" onClick={(e) => e.target === e.currentTarget && fecharModal()}>
            <div className="modal modal-lg">
              <div className="modal-header">
                <span className="modal-title">{editingId ? "Editar Paciente" : "Cadastro de Paciente"}</span>
                <button className="modal-close" onClick={fecharModal}>
                  &times;
                </button>
              </div>
              <div className="modal-body">
                {/* Abas */}
                <div className="tabs">
                  <button
                    className={`tab-btn ${activeTab === "dados" ? "active" : ""}`}
                    onClick={() => setActiveTab("dados")}
                  >
                    Dados Pessoais
                  </button>
                  <button
                    className={`tab-btn ${activeTab === "contato" ? "active" : ""}`}
                    onClick={() => setActiveTab("contato")}
                  >
                    Contato
                  </button>
                  <button
                    className={`tab-btn ${activeTab === "endereco" ? "active" : ""}`}
                    onClick={() => setActiveTab("endereco")}
                  >
                    Endereço
                  </button>
                  <button
                    className={`tab-btn ${activeTab === "lgpd" ? "active" : ""}`}
                    onClick={() => setActiveTab("lgpd")}
                  >
                    Consentimento (LGPD)
                  </button>
                </div>

                {/* Aba Dados Pessoais */}
                {activeTab === "dados" && (
                  <div className="tab-panel active">
                    <div style={{ display: "flex", alignItems: "flex-start", gap: 24, marginBottom: 20, flexWrap: "wrap" }}>
                      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
                        <div
                          style={{
                            width: 88,
                            height: 88,
                            borderRadius: "50%",
                            border: "2px dashed var(--primary)",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            cursor: "pointer",
                            background: "var(--primary-light)",
                          }}
                        >
                          <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: 32, height: 32, color: "var(--primary)" }}>
                            <path d="M12 5v14M5 12h14" />
                          </svg>
                        </div>
                        <span style={{ fontSize: 11, color: "var(--text-muted)" }}>Foto do paciente</span>
                      </div>
                      <div style={{ flex: 1, minWidth: 200 }}>
                        <div className="form-row form-row-2">
                          <div className="form-group">
                            <label className="form-label">Nome Completo *</label>
                            <input
                              type="text"
                              className="form-control"
                              placeholder="Nome completo"
                              value={nome}
                              onChange={(e) => setNome(e.target.value)}
                            />
                          </div>
                          <div className="form-group">
                            <label className="form-label">Data de Nascimento</label>
                            <input
                              type="date"
                              className="form-control"
                              value={nascimento}
                              onChange={(e) => setNascimento(e.target.value)}
                            />
                          </div>
                        </div>
                        <div className="form-row form-row-3">
                          <div className="form-group">
                            <label className="form-label">CPF</label>
                            <input
                              type="text"
                              className="form-control"
                              placeholder="000.000.000-00"
                              value={cpf}
                              onChange={(e) => setCpf(e.target.value)}
                            />
                          </div>
                          <div className="form-group">
                            <label className="form-label">RG</label>
                            <input type="text" className="form-control" placeholder="0000000" value={rg} onChange={(e) => setRg(e.target.value)} />
                          </div>
                          <div className="form-group">
                            <label className="form-label">Órgão Emissor</label>
                            <input type="text" className="form-control" placeholder="SSP/BA" value={orgaoEmissor} onChange={(e) => setOrgaoEmissor(e.target.value)} />
                          </div>
                        </div>
                      </div>
                    </div>
                    <div className="form-row form-row-3">
                      <div className="form-group">
                        <label className="form-label">Sexo</label>
                        <select className="form-control" value={sexo} onChange={(e) => setSexo(e.target.value)}>
                          <option value="">Selecionar</option>
                          <option value="Masculino">Masculino</option>
                          <option value="Feminino">Feminino</option>
                          <option value="Outro">Outro</option>
                        </select>
                      </div>
                      <div className="form-group">
                        <label className="form-label">Estado Civil</label>
                        <select className="form-control" value={estadoCivil} onChange={(e) => setEstadoCivil(e.target.value)}>
                          <option value="">Selecionar</option>
                          <option value="Solteiro(a)">Solteiro(a)</option>
                          <option value="Casado(a)">Casado(a)</option>
                          <option value="Divorciado(a)">Divorciado(a)</option>
                          <option value="Viúvo(a)">Viúvo(a)</option>
                        </select>
                      </div>
                      <div className="form-group">
                        <label className="form-label">Plano de Saúde</label>
                        {/* escolhe da lista ou escreve outro plano (pedido da Mila) */}
                        <input
                          type="text"
                          className="form-control"
                          list="pac-planos"
                          placeholder="Escolha da lista ou escreva…"
                          value={plano}
                          onChange={(e) => setPlano(e.target.value)}
                          onBlur={(e) => setPlano(e.target.value.trim())}
                        />
                        <datalist id="pac-planos">
                          {Array.from(
                            new Set(["Particular", "Unimed", "Bradesco Saúde", ...patients.map((p) => (p.plano || "").trim()).filter(Boolean)]),
                          ).map((pl) => (
                            <option key={pl} value={pl} />
                          ))}
                        </datalist>
                      </div>
                      <div className="form-group">
                        <label className="form-label">Situação</label>
                        <select
                          className="form-control"
                          value={statusPac}
                          onChange={(e) => setStatusPac(e.target.value as "Ativo" | "Inativo")}
                        >
                          <option value="Ativo">Ativo</option>
                          <option value="Inativo">Inativo (não atende mais)</option>
                        </select>
                      </div>
                    </div>
                  </div>
                )}

                {/* Aba Contato */}
                {activeTab === "contato" && (
                  <div className="tab-panel active">
                    <div className="form-row form-row-2">
                      <div className="form-group">
                        <label className="form-label">Telefone</label>
                        <input
                          type="tel"
                          className="form-control"
                          placeholder="(00) 00000-0000"
                          value={tel}
                          onChange={(e) => setTel(e.target.value)}
                        />
                      </div>
                      <div className="form-group">
                        <label className="form-label">E-mail</label>
                        <input type="email" className="form-control" placeholder="exemplo@lcr.com" value={email} onChange={(e) => setEmail(e.target.value)} />
                      </div>
                    </div>
                    <div className="form-row form-row-2">
                      <div className="form-group">
                        <label className="form-label">Contato de Emergência</label>
                        <input type="text" className="form-control" placeholder="Nome do contato" value={contatoEmergencia} onChange={(e) => setContatoEmergencia(e.target.value)} />
                      </div>
                      <div className="form-group">
                        <label className="form-label">Telefone de Emergência</label>
                        <input type="tel" className="form-control" placeholder="(00) 00000-0000" value={telEmergencia} onChange={(e) => setTelEmergencia(e.target.value)} />
                      </div>
                    </div>
                  </div>
                )}

                {/* Aba Endereço */}
                {activeTab === "endereco" && (
                  <div className="tab-panel active">
                    <div className="form-row form-row-3">
                      <div className="form-group">
                        <label className="form-label">CEP</label>
                        <input type="text" className="form-control" placeholder="44900-000" value={cep} onChange={(e) => setCep(e.target.value)} />
                      </div>
                      <div className="form-group">
                        <label className="form-label">Endereço</label>
                        <input type="text" className="form-control" placeholder="Rua, Avenida..." value={endereco} onChange={(e) => setEndereco(e.target.value)} />
                      </div>
                      <div className="form-group">
                        <label className="form-label">Número</label>
                        <input type="text" className="form-control" placeholder="123" value={numero} onChange={(e) => setNumero(e.target.value)} />
                      </div>
                    </div>
                    <div className="form-row form-row-2">
                      <div className="form-group">
                        <label className="form-label">Complemento</label>
                        <input type="text" className="form-control" placeholder="Apto, Bloco..." value={complemento} onChange={(e) => setComplemento(e.target.value)} />
                      </div>
                      <div className="form-group">
                        <label className="form-label">Bairro</label>
                        <input type="text" className="form-control" placeholder="Bairro" value={bairro} onChange={(e) => setBairro(e.target.value)} />
                      </div>
                    </div>
                    <div className="form-row form-row-3">
                      <div className="form-group">
                        <label className="form-label">Cidade</label>
                        <input type="text" className="form-control" placeholder="Irecê" value={cidade} onChange={(e) => setCidade(e.target.value)} />
                      </div>
                      <div className="form-group">
                        <label className="form-label">Estado</label>
                        <select className="form-control" value={uf} onChange={(e) => setUf(e.target.value)}>
                          <option value="BA">BA</option>
                          <option value="SP">SP</option>
                          <option value="RJ">RJ</option>
                          <option value="MG">MG</option>
                          <option value="PE">PE</option>
                          <option value="CE">CE</option>
                          <option value="AM">AM</option>
                          <option value="RS">RS</option>
                        </select>
                      </div>
                      <div className="form-group">
                        <label className="form-label">País</label>
                        <input type="text" className="form-control" value="Brasil" readOnly />
                      </div>
                    </div>
                  </div>
                )}

                {/* Aba Consentimento (LGPD) */}
                {activeTab === "lgpd" && (
                  <div className="tab-panel active">
                    <p style={{ fontSize: 13, color: "var(--text-muted)", marginBottom: 10 }}>
                      Registre o consentimento do paciente para o tratamento de dados,
                      conforme a LGPD (Lei 13.709/2018). O aceite carimba data e versão do termo.
                    </p>
                    <div
                      style={{
                        maxHeight: 220,
                        overflowY: "auto",
                        border: "1px solid var(--border)",
                        borderRadius: 8,
                        padding: 14,
                        background: "var(--bg-subtle, var(--primary-light))",
                        fontSize: 12.5,
                        lineHeight: 1.5,
                        whiteSpace: "pre-wrap",
                        marginBottom: 14,
                      }}
                    >
                      {TERMO_LGPD_TEXTO}
                    </div>
                    <label style={{ display: "flex", gap: 10, alignItems: "flex-start", cursor: "pointer", marginBottom: 12 }}>
                      <input
                        type="checkbox"
                        checked={consentimentoLgpd}
                        onChange={(e) => setConsentimentoLgpd(e.target.checked)}
                        style={{ marginTop: 3, width: 16, height: 16, flexShrink: 0 }}
                      />
                      <span style={{ fontSize: 13.5 }}>
                        O paciente <strong>consente</strong> com o tratamento de seus dados pessoais e de saúde
                        para as finalidades descritas no termo acima.
                      </span>
                    </label>
                    <label style={{ display: "flex", gap: 10, alignItems: "flex-start", cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={consentimentoWhatsapp}
                        onChange={(e) => setConsentimentoWhatsapp(e.target.checked)}
                        style={{ marginTop: 3, width: 16, height: 16, flexShrink: 0 }}
                      />
                      <span style={{ fontSize: 13.5 }}>
                        Autoriza receber <strong>lembretes e comunicações por WhatsApp</strong>.
                      </span>
                    </label>
                    {consentimentoLgpd && consentEm && (
                      <div style={{ marginTop: 14, fontSize: 12, color: "var(--text-muted)" }}>
                        ✓ Consentido em {new Date(consentEm).toLocaleString("pt-BR")}
                        {consentVersao ? ` · termo v${consentVersao}` : ""}
                      </div>
                    )}
                  </div>
                )}
              </div>
              <div className="modal-footer">
                <button className="btn btn-outline" onClick={fecharModal}>
                  Cancelar
                </button>
                <button className="btn btn-primary" onClick={handleSave}>
                  <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: 15, height: 15 }}>
                    <path d="M5 13l4 4L19 7" />
                  </svg>
                  Salvar Paciente
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Numerar prontuários (por data da anamnese) */}
        {numeracaoOpen && (
          <div className="modal-overlay open" onClick={(e) => e.target === e.currentTarget && setNumeracaoOpen(false)}>
            <div className="modal modal-lg">
              <div className="modal-header">
                <span className="modal-title">Numerar prontuários</span>
                <button className="modal-close" onClick={() => setNumeracaoOpen(false)}>&times;</button>
              </div>
              <div className="modal-body">
                <p style={{ fontSize: 13, color: "var(--text-muted)", marginBottom: 14 }}>
                  Os números são atribuídos pela <strong>data da anamnese</strong>: quem fez a anamnese
                  primeiro fica com o <strong>#1</strong>. Confira a ordem abaixo antes de gravar.
                </p>

                {numeracaoPreview.some((x) => x.origem === "cadastro") && (
                  <div
                    style={{
                      background: "#FFFBEB", border: "1px solid #F59E0B", color: "#92400E",
                      borderRadius: "var(--radius)", padding: "10px 14px", marginBottom: 14, fontSize: 12.5,
                    }}
                  >
                    Alguns pacientes ainda <strong>não têm anamnese</strong> — para eles foi usada a data do
                    cadastro (marcada na lista). Se a ordem deles importa, registre a anamnese com a data
                    correta antes de numerar.
                  </div>
                )}

                <div className="table-wrapper" style={{ maxHeight: 420, overflowY: "auto" }}>
                  <table>
                    <thead>
                      <tr><th style={{ width: 70 }}>Nº</th><th>Paciente</th><th>Data</th><th>Origem da data</th></tr>
                    </thead>
                    <tbody>
                      {numeracaoPreview.map((x) => (
                        <tr key={x.paciente.id}>
                          <td><strong>#{x.numero}</strong></td>
                          <td>{x.paciente.nome}</td>
                          <td>{x.data ? new Date(x.data + "T00:00:00").toLocaleDateString("pt-BR") : "—"}</td>
                          <td>
                            {x.origem === "anamnese" ? (
                              <span className="badge badge-success">Anamnese</span>
                            ) : (
                              <span className="badge badge-warning">Cadastro</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              <div className="modal-footer">
                <button className="btn btn-outline" onClick={() => setNumeracaoOpen(false)}>Cancelar</button>
                <button className="btn btn-primary" onClick={aplicarNumeracao} disabled={numerando || numeracaoPreview.length === 0}>
                  {numerando ? "Numerando…" : `Numerar ${numeracaoPreview.length} prontuário(s)`}
                </button>
              </div>
            </div>
          </div>
        )}
        {/* Importar pacientes (CSV) */}
        {importOpen && (
          <div className="modal-overlay open" onClick={(e) => e.target === e.currentTarget && setImportOpen(false)}>
            <div className="modal" style={{ maxWidth: 560 }}>
              <div className="modal-header">
                <span className="modal-title">Importar pacientes (CSV)</span>
                <button className="modal-close" onClick={() => setImportOpen(false)}>×</button>
              </div>
              <div className="modal-body">
                <p style={{ fontSize: 13, color: "var(--text-muted)", marginBottom: 12 }}>
                  Envie um arquivo <strong>.csv</strong> ou cole abaixo. Primeira linha = cabeçalho.
                  Colunas reconhecidas: <strong>nome, cpf, telefone, nascimento, email, plano</strong> (só <strong>nome</strong> é obrigatório).
                </p>
                <div className="form-group">
                  <input type="file" accept=".csv,text/csv" className="form-control" onChange={(e) => onArquivoCsv(e.target.files?.[0])} />
                </div>
                <div className="form-group">
                  <label className="form-label">Ou cole o CSV</label>
                  <textarea
                    className="form-control"
                    rows={6}
                    value={csvText}
                    onChange={(e) => setCsvText(e.target.value)}
                    placeholder={"nome,cpf,telefone,nascimento\nMaria Souza,123.456.789-00,(74) 99999-0000,15/03/1990"}
                  />
                </div>
                {csvText.trim() && (
                  <div style={{ fontSize: 13, color: importPreview.length ? "var(--success)" : "var(--danger)", fontWeight: 600 }}>
                    {importPreview.length
                      ? `${importPreview.length} paciente(s) prontos para importar`
                      : "Nenhum paciente válido detectado (confira o cabeçalho)."}
                  </div>
                )}
                {importPreview.length > 0 && (
                  <div className="table-wrapper" style={{ marginTop: 10, maxHeight: 180, overflowY: "auto" }}>
                    <table>
                      <thead><tr><th>Nome</th><th>CPF</th><th>Telefone</th></tr></thead>
                      <tbody>
                        {importPreview.slice(0, 8).map((p, i) => (
                          <tr key={i}><td>{p.nome}</td><td>{p.cpf || "—"}</td><td>{p.tel || "—"}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
              <div className="modal-footer">
                <button className="btn btn-outline" onClick={() => setImportOpen(false)}>Cancelar</button>
                <button className="btn btn-primary" onClick={importar} disabled={importando || importPreview.length === 0}>
                  {importando ? "Importando…" : `Importar ${importPreview.length || ""}`}
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </>
  );
}
