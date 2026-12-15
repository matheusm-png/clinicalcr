"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { DB } from "@/lib/db";
import { EstoqueMovimento, ItemEstoque } from "@/lib/types";
import Topbar from "@/components/Topbar";
import { useToast } from "@/components/Toast";
import { useVeCaixa } from "@/components/SemAcessoCaixa";
import EmptyState from "@/components/EmptyState";
import { situacaoValidade, imprimirRelatorioEstoque } from "@/lib/estoque/visa";
import { hojeISO } from "@/lib/datas";

// Categoria do estoque: as antigas ficam gravadas como "odontologico"/"limpeza" (e "Dentística");
// a pessoa pode escrever qualquer outra (pedido da Mila). Tela mostra o nome bonito.
const nomeCategoria = (c?: string) => {
  const t = (c || "").trim();
  const n = t.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");
  if (n === "odontologico" || n === "dentistica") return "Odontológico";
  if (n === "limpeza") return "Limpeza";
  return t || "Sem categoria";
};
// Ao gravar, mantém as chaves antigas para Odontológico/Limpeza (abas e cores continuam iguais).
const chaveCategoria = (nome: string) => {
  const exibido = nomeCategoria(nome);
  if (exibido === "Odontológico") return "odontologico";
  if (exibido === "Limpeza") return "limpeza";
  return exibido;
};

export default function EstoquePage() {
  const { showToast, confirm } = useToast();
  const veCaixa = useVeCaixa(); // valores em R$ não aparecem para a secretária
  const [items, setItems] = useState<ItemEstoque[]>([]);
  const [search, setSearch] = useState("");
  const [catFilter, setCatFilter] = useState(""); // "" | nome da categoria | "baixo"
  const [isItemModalOpen, setIsItemModalOpen] = useState(false);
  const [isMovModalOpen, setIsMovModalOpen] = useState(false);

  const [clinicaNome, setClinicaNome] = useState("Clínica");

  // Item Form State
  const [itemId, setItemId] = useState<number | null>(null);
  const [nome, setNome] = useState("");
  const [categoria, setCategoria] = useState("Odontológico");
  const [quantidade, setQuantidade] = useState("");
  const [minimo, setMinimo] = useState("");
  const [unidade, setUnidade] = useState("unid");
  const [fornecedor, setFornecedor] = useState("");
  const [obs, setObs] = useState("");
  // Controle sanitário (VISA)
  const [fabricante, setFabricante] = useState("");
  const [lote, setLote] = useState("");
  const [dataFabricacao, setDataFabricacao] = useState("");
  const [dataValidade, setDataValidade] = useState("");
  const [custo, setCusto] = useState(""); // custo unitário (R$)

  // Movimentação Form State
  const [selectedItem, setSelectedItem] = useState<ItemEstoque | null>(null);
  const [movTipo, setMovTipo] = useState<"entrada" | "saida">("entrada");
  const [movQtd, setMovQtd] = useState("");
  const [movData, setMovData] = useState("");
  const [movMotivo, setMovMotivo] = useState("");

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    setItems(await DB.estoque.list());
    const c = await DB.clinica.get();
    if (c?.nome) setClinicaNome(c.nome);
  };

  const handleOpenItemModal = (item?: ItemEstoque) => {
    if (item) {
      setItemId(item.id ?? null);
      setNome(item.nome);
      setCategoria(nomeCategoria(item.categoria));
      setQuantidade(String(item.quantidade));
      setMinimo(String(item.minimo));
      setUnidade(item.unidade || "unid");
      setFornecedor(item.fornecedor || "");
      setObs(item.obs || "");
      setFabricante(item.fabricante || "");
      setLote(item.lote || "");
      setDataFabricacao(item.dataFabricacao || "");
      setDataValidade(item.dataValidade || "");
      setCusto(item.custoUnitario != null ? String(item.custoUnitario) : "");
    } else {
      setItemId(null);
      setNome("");
      setCategoria("Odontológico");
      setQuantidade("0");
      setMinimo("5");
      setUnidade("unid");
      setFornecedor("");
      setObs("");
      setFabricante("");
      setLote("");
      setDataFabricacao("");
      setDataValidade("");
      setCusto("");
    }
    setIsItemModalOpen(true);
  };

  const handleSaveItem = async () => {
    if (!nome || !quantidade || !minimo) {
      showToast("Preencha todos os campos obrigatórios.", "error");
      return;
    }

    const payload: ItemEstoque = {
      ...(itemId ? { id: itemId } : {}),
      nome,
      quantidade: parseInt(quantidade),
      minimo: parseInt(minimo),
      categoria: chaveCategoria(categoria),
      fornecedor,
      unidade: unidade.trim() || "unid",
      obs,
      fabricante,
      lote,
      dataFabricacao,
      dataValidade,
      custoUnitario: custo.trim() === "" ? undefined : Math.max(0, parseFloat(custo.replace(",", ".")) || 0),
    };

    try {
      await DB.estoque.save(payload);
      setIsItemModalOpen(false);
      await loadData();
      showToast("Item salvo.", "success");
    } catch {
      showToast("Não foi possível salvar o item. Tente novamente.", "error");
    }
  };

  const handleOpenMovModal = (item: ItemEstoque) => {
    setSelectedItem(item);
    setMovTipo("entrada");
    setMovQtd("");
    setMovData(hojeISO());
    setMovMotivo("");
    setIsMovModalOpen(true);
  };

  // Grava a movimentação de verdade (data, motivo, quem) e ajusta a quantidade
  // no banco (0043). Antes, data e motivo eram descartados e a quantidade era
  // calculada com o número que a tela tinha carregado.
  const handleSaveMov = async () => {
    if (!selectedItem?.id || !movQtd) return;
    const qtdNum = parseInt(movQtd);
    if (isNaN(qtdNum) || qtdNum <= 0) {
      showToast("Informe uma quantidade válida.", "error");
      return;
    }
    if (movTipo === "saida" && qtdNum > selectedItem.quantidade) {
      showToast("Quantidade de saída maior do que o estoque atual.", "error");
      return;
    }
    try {
      await DB.estoque.movimentar(selectedItem.id, movTipo, qtdNum, movData, movMotivo);
      setIsMovModalOpen(false);
      await loadData();
      showToast("Movimentação registrada.", "success");
    } catch (e) {
      const msg = e instanceof Error && e.message ? e.message : "";
      showToast(msg ? `Não foi possível registrar: ${msg}` : "Não foi possível registrar a movimentação.", "error");
    }
  };

  // Histórico de movimentações do item (com desfazer)
  const [histItem, setHistItem] = useState<ItemEstoque | null>(null);
  const [movs, setMovs] = useState<EstoqueMovimento[]>([]);
  const abrirHistorico = async (item: ItemEstoque) => {
    setHistItem(item);
    setMovs(item.id ? await DB.estoque.movimentos(item.id) : []);
  };
  const desfazerMov = async (m: EstoqueMovimento) => {
    if (!(await confirm(
      `Desfazer a ${m.tipo === "entrada" ? "entrada" : "saída"} de ${m.quantidade} (${m.data.split("-").reverse().join("/")})? A quantidade do item volta como estava.`,
      { okLabel: "Desfazer", danger: true },
    ))) return;
    try {
      await DB.estoque.desfazerMovimento(m.id);
      await loadData();
      if (histItem?.id) setMovs(await DB.estoque.movimentos(histItem.id));
      showToast("Movimentação desfeita.", "success");
    } catch (e) {
      const msg = e instanceof Error && e.message ? e.message : "";
      showToast(msg ? `Não foi possível desfazer: ${msg}` : "Não foi possível desfazer.", "error");
    }
  };

  const handleDelete = async (id?: number) => {
    if (id == null) return;
    if (await confirm("Deseja realmente remover este item do estoque?", { danger: true, okLabel: "Remover" })) {
      try {
        await DB.estoque.remove(id);
        await loadData();
        showToast("Item removido.", "success");
      } catch {
        showToast("Não foi possível remover o item.", "error");
      }
    }
  };

  // Status de Estoque
  const getStatus = (item: ItemEstoque) => {
    if (item.quantidade === 0) {
      return { label: "Sem estoque", cls: "badge-danger", dot: "dot-empty" };
    }
    if (item.quantidade <= item.minimo) {
      return { label: "Estoque baixo", cls: "badge-warning", dot: "dot-low" };
    }
    return { label: "Normal", cls: "badge-success", dot: "dot-ok" };
  };

  // Cálculos de Estatísticas
  const totalItens = items.length;
  const normalCount = items.filter((i) => i.quantidade > i.minimo).length;
  const baixoCount = items.filter((i) => i.quantidade > 0 && i.quantidade <= i.minimo).length;
  const zeradoCount = items.filter((i) => i.quantidade === 0).length;
  const vencidoCount = items.filter((i) => situacaoValidade(i.dataValidade).key === "vencido").length;
  const venceBreveCount = items.filter((i) => situacaoValidade(i.dataValidade).key === "vence-breve").length;

  // Patrimônio: Σ quantidade × custo unitário (itens sem custo ficam de fora e são contados).
  const brlEst = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const patrimonio = (() => {
    let total = 0, semCusto = 0;
    const cat: Record<string, number> = {};
    items.forEach((i) => {
      if (i.custoUnitario == null) { if (i.quantidade > 0) semCusto++; return; }
      const v = i.quantidade * i.custoUnitario;
      total += v;
      const nome = nomeCategoria(i.categoria);
      cat[nome] = (cat[nome] || 0) + v;
    });
    return { total, semCusto, porCategoria: Object.entries(cat).map(([nome, valor]) => ({ nome, valor })) };
  })();

  // Abas/sugestões: Odontológico e Limpeza sempre; as escritas pela clínica entram em seguida.
  const categoriasEstoque = Array.from(
    new Set(["Odontológico", "Limpeza", ...items.map((i) => nomeCategoria(i.categoria)).sort((a, b) => a.localeCompare(b, "pt-BR"))]),
  );

  // Filtragem
  const filteredItems = items.filter((i) => {
    const matchesSearch = !search || i.nome.toLowerCase().includes(search.toLowerCase());
    let matchesCat = true;

    const normCat = nomeCategoria(i.categoria);

    if (catFilter === "baixo") {
      matchesCat = i.quantidade <= i.minimo;
    } else if (catFilter) {
      matchesCat = normCat === catFilter;
    }

    return matchesSearch && matchesCat;
  });

  return (
    <>
      <Topbar title="Controle de Estoque">
        <Link href="/admin/frigobar" className="btn btn-outline btn-sm">
          <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: 15, height: 15 }}>
            <path d="M5 3h14a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z" />
            <path d="M4 10h16M9 6v2M9 14v3" />
          </svg>
          Frigobar
        </Link>
        <button
          className="btn btn-outline btn-sm"
          onClick={() => { if (!imprimirRelatorioEstoque(items, clinicaNome)) showToast("Libere os pop-ups para gerar o relatório.", "error"); }}
        >
          <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: 15, height: 15 }}>
            <path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v8H6z" />
          </svg>
          Relatório VISA (PDF)
        </button>
        <button className="btn btn-primary" onClick={() => handleOpenItemModal()}>
          <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: 15, height: 15 }}>
            <path d="M12 5v14M5 12h14" />
          </svg>
          Novo Item
        </button>
      </Topbar>

      <main className="page-content">
        {/* Stats */}
        <div className="estoque-stats">
          <div className="est-stat">
            <div className="est-stat-icon" style={{ background: "var(--primary-light)" }}>
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ color: "var(--primary-darker)" }}>
                <path d="M20 7H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2z" />
                <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
              </svg>
            </div>
            <div>
              <div className="est-stat-val">{totalItens}</div>
              <div className="est-stat-lbl">Total de itens</div>
            </div>
          </div>
          <div className="est-stat">
            <div className="est-stat-icon" style={{ background: "#DCFCE7" }}>
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ color: "#16A34A" }}>
                <path d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </div>
            <div>
              <div className="est-stat-val" style={{ color: "#16A34A" }}>{normalCount}</div>
              <div className="est-stat-lbl">Estoque Normal</div>
            </div>
          </div>
          <div className="est-stat">
            <div className="est-stat-icon" style={{ background: "#FEF3C7" }}>
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ color: "#D97706" }}>
                <path d="M12 9v4m0 4h.01M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
              </svg>
            </div>
            <div>
              <div className="est-stat-val" style={{ color: "#D97706" }}>{baixoCount}</div>
              <div className="est-stat-lbl">Estoque Baixo</div>
            </div>
          </div>
          <div className="est-stat">
            <div className="est-stat-icon" style={{ background: "#FEE2E2" }}>
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ color: "#DC2626" }}>
                <circle cx="12" cy="12" r="10" />
                <path d="M15 9l-6 6M9 9l6 6" />
              </svg>
            </div>
            <div>
              <div className="est-stat-val" style={{ color: "#DC2626" }}>{zeradoCount}</div>
              <div className="est-stat-lbl">Sem Estoque</div>
            </div>
          </div>
          <div className="est-stat">
            <div className="est-stat-icon" style={{ background: "#FEF3C7" }}>
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ color: "#D97706" }}>
                <circle cx="12" cy="12" r="9" />
                <path d="M12 7v5l3 2" />
              </svg>
            </div>
            <div>
              <div className="est-stat-val" style={{ color: vencidoCount > 0 ? "#DC2626" : "#D97706" }}>{vencidoCount + venceBreveCount}</div>
              <div className="est-stat-lbl">Vencidos / a vencer</div>
            </div>
          </div>
        </div>

        {/* Patrimônio em estoque: quanto a clínica tem parado em produtos */}
        {veCaixa !== false && (
          <div className="card mb-6" style={{ padding: "14px 18px", display: "flex", gap: 28, flexWrap: "wrap", alignItems: "center" }}>
            <div>
              <div style={{ fontSize: 11, textTransform: "uppercase", color: "var(--text-muted)", marginBottom: 2 }}>Patrimônio em estoque</div>
              <div style={{ fontSize: 24, fontWeight: 800, color: "var(--primary)" }}>{brlEst(patrimonio.total)}</div>
              <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>quantidade × custo unitário de cada item</div>
            </div>
            {patrimonio.porCategoria.map((c) => (
              <div key={c.nome}>
                <div style={{ fontSize: 11, textTransform: "uppercase", color: "var(--text-muted)", marginBottom: 2 }}>{c.nome}</div>
                <div style={{ fontSize: 17, fontWeight: 700 }}>{brlEst(c.valor)}</div>
              </div>
            ))}
            {patrimonio.semCusto > 0 && (
              <div style={{ fontSize: 12.5, color: "#b45309", background: "rgba(245,158,11,0.12)", borderRadius: 8, padding: "6px 10px" }}>
                {patrimonio.semCusto === 1 ? "1 item está" : `${patrimonio.semCusto} itens estão`} sem custo informado — não entra(m) na conta.
                Edite o item e preencha o &quot;Custo unitário&quot;.
              </div>
            )}
          </div>
        )}

        {/* Filtros */}
        <div className="card mb-6">
          <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <div className="search-bar" style={{ flex: 1, minWidth: 200 }}>
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" style={{ width: 15, height: 15 }}>
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.35-4.35" />
              </svg>
              <input
                type="text"
                placeholder="Buscar item…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="cat-tabs">
              <button
                className={`cat-tab ${catFilter === "" ? "active" : ""}`}
                onClick={() => setCatFilter("")}
              >
                Todos
              </button>
              {categoriasEstoque.map((c) => (
                <button
                  key={c}
                  className={`cat-tab ${c === "Odontológico" ? "tab-odonto" : c === "Limpeza" ? "tab-limpeza" : ""} ${catFilter === c ? "active" : ""}`}
                  onClick={() => setCatFilter(c)}
                >
                  {c}
                </button>
              ))}
              <button
                className={`cat-tab tab-baixo ${catFilter === "baixo" ? "active" : ""}`}
                onClick={() => setCatFilter("baixo")}
                style={{ background: catFilter === "baixo" ? "var(--warning)" : "", color: catFilter === "baixo" ? "white" : "" }}
              >
                ⚠ Estoque baixo
              </button>
            </div>
          </div>
        </div>

        {/* Tabela de Itens */}
        <div className="card" style={{ padding: 0, overflow: "hidden" }}>
          {filteredItems.length === 0 ? (
            <EmptyState
              icon={
                <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.7" style={{ width: 26, height: 26 }}>
                  <path d="M20 7H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2z" />
                  <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
                </svg>
              }
              title={search || catFilter ? "Nenhum item encontrado" : "Estoque vazio"}
              hint={search || catFilter ? "Tente ajustar a busca ou os filtros." : "Cadastre insumos e materiais para controlar o estoque."}
              action={
                !search && !catFilter ? (
                  <button className="btn btn-primary btn-sm" onClick={() => handleOpenItemModal()}>
                    + Novo item
                  </button>
                ) : undefined
              }
            />
          ) : (
            <div className="table-wrapper">
              <table>
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Categoria</th>
                    <th>Quantidade</th>
                    <th>Mínimo</th>
                    <th>Lote / Validade</th>
                    <th>Fornecedor</th>
                    <th>Status</th>
                    <th>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredItems.map((item) => {
                    const st = getStatus(item);
                    const isLow = item.quantidade <= item.minimo;
                    const isZero = item.quantidade === 0;

                    return (
                      <tr
                        key={item.id}
                        style={{
                          borderLeft: isZero
                            ? "3px solid var(--danger)"
                            : isLow
                            ? "3px solid var(--warning)"
                            : "",
                        }}
                      >
                        <td>
                          <div style={{ fontWeight: 600, fontSize: 13 }}>{item.nome}</div>
                          {(item as any).obs && (
                            <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 2 }}>
                              {(item as any).obs}
                            </div>
                          )}
                        </td>
                        <td>
                          {nomeCategoria(item.categoria) === "Odontológico" ? (
                            <span className="cat-pill cat-odonto">🦷 Odontológico</span>
                          ) : nomeCategoria(item.categoria) === "Limpeza" ? (
                            <span className="cat-pill cat-limpeza">🧹 Limpeza</span>
                          ) : (
                            <span className="cat-pill">{nomeCategoria(item.categoria)}</span>
                          )}
                        </td>
                        <td>
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <span className={`stock-dot ${st.dot}`}></span>
                            <span style={{ fontWeight: 700, fontSize: 14 }}>{item.quantidade}</span>
                            <span style={{ fontSize: 11, color: "var(--text-muted)" }}>{(item as any).unidade || "unid"}</span>
                          </div>
                        </td>
                        <td style={{ color: "var(--text-muted)", fontSize: 13 }}>
                          {item.minimo} {(item as any).unidade || "unid"}
                        </td>
                        <td style={{ fontSize: 12 }}>
                          {(() => {
                            const s = situacaoValidade(item.dataValidade);
                            return (
                              <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                                {item.lote && <span style={{ color: "var(--text-muted)" }}>Lote {item.lote}</span>}
                                {item.dataValidade ? (
                                  <span className={`badge ${s.cls}`} style={s.cls ? undefined : { color: "var(--text-muted)" }}>
                                    {new Date(item.dataValidade + "T00:00:00").toLocaleDateString("pt-BR")}
                                    {s.key !== "ok" && s.key !== "sem" ? ` · ${s.label}` : ""}
                                  </span>
                                ) : (
                                  <span style={{ color: "var(--text-muted)" }}>—</span>
                                )}
                              </div>
                            );
                          })()}
                        </td>
                        <td style={{ fontSize: 12, color: "var(--text-muted)" }}>{item.fornecedor || "—"}</td>
                        <td>
                          <span className={`badge ${st.cls}`}>{st.label}</span>
                        </td>
                        <td>
                          <div className="row-actions">
                            <button
                              className="icon-btn"
                              title="Movimentação"
                              onClick={() => handleOpenMovModal(item)}
                            >
                              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                                <path d="M7 16V4m0 0L3 8m4-4l4 4M17 8v12m0 0l4-4m-4 4l-4-4" />
                              </svg>
                            </button>
                            <button
                              className="icon-btn"
                              title="Histórico de movimentações"
                              onClick={() => abrirHistorico(item)}
                            >
                              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                                <path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2" />
                              </svg>
                            </button>
                            <button
                              className="icon-btn"
                              title="Editar"
                              onClick={() => handleOpenItemModal(item)}
                            >
                              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                                <path d="M11 5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-5m-1.414-9.414a2 2 0 1 1 2.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                              </svg>
                            </button>
                            <button
                              className="icon-btn danger"
                              title="Excluir"
                              onClick={() => handleDelete(item.id)}
                            >
                              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                                <polyline points="3 6 5 6 21 6" />
                                <path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6" />
                                <path d="M10 11v6M14 11v6" />
                                <path d="M9 6V4a1 1 0 011-1h4a1 1 0 011 1v2" />
                              </svg>
                            </button>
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

        {/* Modal Novo/Editar Item */}
        {isItemModalOpen && (
          <div className="modal-overlay open" onClick={(e) => e.target === e.currentTarget && setIsItemModalOpen(false)}>
            <div className="modal">
              <div className="modal-header">
                <span className="modal-title">{itemId ? "Editar Item" : "Novo Item"}</span>
                <button className="modal-close" onClick={() => setIsItemModalOpen(false)}>
                  &times;
                </button>
              </div>
              <div className="modal-body">
                <div className="form-group">
                  <label className="form-label">Nome do Item *</label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="Ex: Resina Z350"
                    value={nome}
                    onChange={(e) => setNome(e.target.value)}
                  />
                </div>
                <div className="form-row form-row-2">
                  <div className="form-group">
                    <label className="form-label">Categoria</label>
                    <input
                      type="text"
                      className="form-control"
                      list="est-categorias"
                      placeholder="Escolha da lista ou escreva…"
                      value={categoria}
                      onChange={(e) => setCategoria(e.target.value)}
                      onBlur={(e) => setCategoria(e.target.value.trim())}
                    />
                    <datalist id="est-categorias">
                      {categoriasEstoque.map((c) => (
                        <option key={c} value={c} />
                      ))}
                    </datalist>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Fornecedor</label>
                    <input
                      type="text"
                      className="form-control"
                      placeholder="Dental Cremer"
                      value={fornecedor}
                      onChange={(e) => setFornecedor(e.target.value)}
                    />
                  </div>
                </div>
                <div className="form-row form-row-3">
                  <div className="form-group">
                    <label className="form-label">Custo unitário (R$)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      className="form-control"
                      placeholder="0,00"
                      value={custo}
                      onChange={(e) => setCusto(e.target.value)}
                    />
                  </div>
                </div>
                <div className="form-row form-row-3">
                  <div className="form-group">
                    <label className="form-label">Estoque Atual *</label>
                    <input
                      type="number"
                      className="form-control"
                      value={quantidade}
                      onChange={(e) => setQuantidade(e.target.value)}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Mínimo Alerta *</label>
                    <input
                      type="number"
                      className="form-control"
                      value={minimo}
                      onChange={(e) => setMinimo(e.target.value)}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Unidade</label>
                    <input
                      type="text"
                      className="form-control"
                      list="est-unidades"
                      placeholder="Ex.: unid, cx, ml, rolo…"
                      value={unidade}
                      onChange={(e) => setUnidade(e.target.value)}
                      onBlur={(e) => setUnidade(e.target.value.trim())}
                    />
                    <datalist id="est-unidades">
                      {Array.from(
                        new Set(["unid", "pct", "cx", "fr", "tub", ...items.map((i) => (i.unidade || "").trim()).filter(Boolean)]),
                      ).map((u) => (
                        <option key={u} value={u} />
                      ))}
                    </datalist>
                  </div>
                </div>
                {/* Controle sanitário (Vigilância Sanitária) */}
                <div style={{ borderTop: "1px solid var(--border)", margin: "4px 0 14px", paddingTop: 12 }}>
                  <div style={{ fontSize: 12, fontWeight: 600, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: 0.3, marginBottom: 10 }}>
                    Controle sanitário
                  </div>
                  <div className="form-row form-row-2">
                    <div className="form-group">
                      <label className="form-label">Fabricante</label>
                      <input type="text" className="form-control" placeholder="Ex: 3M" value={fabricante} onChange={(e) => setFabricante(e.target.value)} />
                    </div>
                    <div className="form-group">
                      <label className="form-label">Lote</label>
                      <input type="text" className="form-control" placeholder="Ex: A1234" value={lote} onChange={(e) => setLote(e.target.value)} />
                    </div>
                  </div>
                  <div className="form-row form-row-2">
                    <div className="form-group">
                      <label className="form-label">Data de fabricação</label>
                      <input type="date" className="form-control" value={dataFabricacao} onChange={(e) => setDataFabricacao(e.target.value)} />
                    </div>
                    <div className="form-group">
                      <label className="form-label">Data de validade</label>
                      <input type="date" className="form-control" value={dataValidade} onChange={(e) => setDataValidade(e.target.value)} />
                      {dataValidade && (() => {
                        const s = situacaoValidade(dataValidade);
                        return <span style={{ fontSize: 11, color: s.color, fontWeight: 600 }}>{s.key === "sem" ? "" : s.label}</span>;
                      })()}
                    </div>
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label">Observações</label>
                  <textarea
                    className="form-control"
                    rows={3}
                    placeholder="Outras anotações sobre o item..."
                    value={obs}
                    onChange={(e) => setObs(e.target.value)}
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button className="btn btn-outline" onClick={() => setIsItemModalOpen(false)}>
                  Cancelar
                </button>
                <button className="btn btn-primary" onClick={handleSaveItem}>
                  Salvar
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Modal Movimentação */}
        {histItem && (
          <div className="modal-overlay open" onClick={(e) => e.target === e.currentTarget && setHistItem(null)}>
            <div className="modal" style={{ maxWidth: 620 }}>
              <div className="modal-header">
                <span className="modal-title">Movimentações — {histItem.nome}</span>
                <button className="modal-close" onClick={() => setHistItem(null)}>&times;</button>
              </div>
              <div className="modal-body">
                {movs.length === 0 ? (
                  <p style={{ color: "var(--text-muted)", fontSize: 13.5 }}>
                    Nenhuma movimentação registrada ainda (o histórico começa a partir de agora).
                  </p>
                ) : (
                  <div className="table-wrapper">
                    <table>
                      <thead><tr><th>Data</th><th>Tipo</th><th>Qtd</th><th>Motivo</th><th>Quem</th><th /></tr></thead>
                      <tbody>
                        {movs.map((m) => (
                          <tr key={m.id} style={m.desfeito ? { opacity: 0.5, textDecoration: "line-through" } : undefined}>
                            <td>{m.data.split("-").reverse().join("/")}</td>
                            <td>{m.tipo === "entrada" ? "Entrada" : "Saída"}</td>
                            <td>{m.tipo === "entrada" ? "+" : "−"}{m.quantidade}</td>
                            <td style={{ fontSize: 12.5 }}>{m.motivo || "—"}</td>
                            <td style={{ fontSize: 12.5 }}>{m.usuarioNome || "—"}</td>
                            <td>{!m.desfeito && <button className="btn btn-outline btn-sm" onClick={() => desfazerMov(m)}>Desfazer</button>}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
              <div className="modal-footer">
                <button className="btn btn-primary" onClick={() => setHistItem(null)}>Fechar</button>
              </div>
            </div>
          </div>
        )}

        {isMovModalOpen && selectedItem && (
          <div className="modal-overlay open" onClick={(e) => e.target === e.currentTarget && setIsMovModalOpen(false)}>
            <div className="modal">
              <div className="modal-header">
                <span className="modal-title">Movimentar: {selectedItem.nome}</span>
                <button className="modal-close" onClick={() => setIsMovModalOpen(false)}>
                  &times;
                </button>
              </div>
              <div className="modal-body">
                {/* Abas Tipo */}
                <div className="mov-type-tabs">
                  <button
                    type="button"
                    className={`mov-tab ${movTipo === "entrada" ? "active-entrada" : ""}`}
                    onClick={() => setMovTipo("entrada")}
                  >
                    Entrada
                  </button>
                  <button
                    type="button"
                    className={`mov-tab ${movTipo === "saida" ? "active-saida" : ""}`}
                    onClick={() => setMovTipo("saida")}
                  >
                    Saída
                  </button>
                </div>

                <div className="form-row form-row-2">
                  <div className="form-group">
                    <label className="form-label">Quantidade *</label>
                    <input
                      type="number"
                      className="form-control"
                      placeholder="Quantidade"
                      value={movQtd}
                      onChange={(e) => setMovQtd(e.target.value)}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Data *</label>
                    <input
                      type="date"
                      className="form-control"
                      value={movData}
                      onChange={(e) => setMovData(e.target.value)}
                    />
                  </div>
                </div>
                <div className="form-group">
                  <label className="form-label">Motivo / Justificativa</label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="Ex: Compra com fornecedor / Consumo clínico"
                    value={movMotivo}
                    onChange={(e) => setMovMotivo(e.target.value)}
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button className="btn btn-outline" onClick={() => setIsMovModalOpen(false)}>
                  Cancelar
                </button>
                <button className="btn btn-primary" onClick={handleSaveMov}>
                  Registrar Movimentação
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </>
  );
}
