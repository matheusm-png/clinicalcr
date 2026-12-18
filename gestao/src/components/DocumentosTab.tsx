"use client";

import { useEffect, useRef, useState } from "react";
import { DB } from "@/lib/db";
import { Documento, Clinica, Paciente, ModeloDoc, Medicamento, Profissional } from "@/lib/types";
import { MODELOS, montarHtmlImpressao, montarHtmlTimbrado, aplicarPlaceholders, PAPEIS, PapelTimbrado } from "@/lib/documentos/modelos";
import { MEDICAMENTOS_BASE, linhaPrescricao } from "@/lib/receituario/medicamentos";
import { useToast } from "@/components/Toast";
import EmptyState from "@/components/EmptyState";
import SignaturePad, { SignaturePadHandle } from "@/components/SignaturePad";

const TIPO_LABEL: Record<Documento["tipo"], string> = {
  receituario: "Receituário",
  atestado: "Atestado",
  declaracao: "Declaração",
  termo: "Termo",
  outro: "Documento",
};

export default function DocumentosTab({
  paciente,
  autor,
}: {
  paciente: Paciente;
  autor?: string;
}) {
  const { showToast, confirm } = useToast();
  const [lista, setLista] = useState<Documento[]>([]);
  const [clinica, setClinica] = useState<Clinica | null>(null);
  const [carregando, setCarregando] = useState(true);

  // Editor (criar/editar)
  const [aberto, setAberto] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [tipo, setTipo] = useState<Documento["tipo"]>("receituario");
  const [titulo, setTitulo] = useState("");
  const [conteudo, setConteudo] = useState("");
  const [modelos, setModelos] = useState<ModeloDoc[]>([]); // modelos customizáveis da clínica
  const [modeloKey, setModeloKey] = useState<string>("receituario"); // chave do seletor
  const [medicamentos, setMedicamentos] = useState<Medicamento[]>([]); // medicamentos da clínica
  const [medSel, setMedSel] = useState<string>(""); // medicamento selecionado p/ inserir
  const [assinaturaAtual, setAssinaturaAtual] = useState<string>(""); // assinatura já salva
  const [salvando, setSalvando] = useState(false);
  const padRef = useRef<SignaturePadHandle>(null);

  // Impressão: papel timbrado (150×210) ou A4 simples; quem assina (nome + CRO).
  const [profs, setProfs] = useState<Profissional[]>([]);
  const [imprimindo, setImprimindo] = useState<Documento | null>(null);
  const [papel, setPapel] = useState<PapelTimbrado | "a4">("dra-lara");
  const [profId, setProfId] = useState<string>("");
  const [soTexto, setSoTexto] = useState(false);

  useEffect(() => {
    (async () => {
      const [c, ms, meds, ps] = await Promise.all([DB.clinica.get(), DB.modelosDocumento.list(), DB.medicamentos.list(), DB.profissionais.list(true)]);
      setClinica(c);
      setProfs(ps.filter((p) => p.tipo !== "sublocatario"));
      setModelos(ms.filter((m) => m.ativo !== false));
      setMedicamentos(meds.filter((m) => m.ativo !== false));
      await load();
      setCarregando(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paciente.id]);

  const load = async () => setLista(await DB.documentos.list(paciente.id!));

  const novo = () => {
    setEditId(null);
    setAssinaturaAtual("");
    setModeloKey("receituario");
    const modelo = MODELOS.find((m) => m.id === "receituario")!;
    const { titulo, conteudo } = modelo.gerar({ paciente, clinica });
    setTipo("receituario");
    setTitulo(titulo);
    setConteudo(conteudo);
    setAberto(true);
  };

  // key: id de modelo fixo (ex.: "receituario") ou "c<id>" para modelo da clínica.
  const aplicarModelo = (key: string) => {
    setModeloKey(key);
    if (editId != null) return; // não sobrescreve edição de doc salvo
    if (key.startsWith("c")) {
      const m = modelos.find((x) => `c${x.id}` === key);
      if (m) {
        setTipo((m.tipo || "outro") as Documento["tipo"]);
        setTitulo(aplicarPlaceholders(m.titulo || m.nome, { paciente, clinica }));
        setConteudo(aplicarPlaceholders(m.conteudo, { paciente, clinica }));
      }
      return;
    }
    const modelo = MODELOS.find((m) => m.id === key);
    if (modelo) {
      setTipo(key as Documento["tipo"]);
      const g = modelo.gerar({ paciente, clinica });
      setTitulo(g.titulo);
      setConteudo(g.conteudo);
    }
  };

  // Insere a prescrição do medicamento selecionado no fim do conteúdo.
  const inserirMedicamento = () => {
    if (!medSel) return;
    let nome = "", posologia = "";
    if (medSel.startsWith("b")) {
      const m = MEDICAMENTOS_BASE[Number(medSel.slice(1))];
      if (m) { nome = m.nome; posologia = m.posologia; }
    } else if (medSel.startsWith("c")) {
      const m = medicamentos.find((x) => `c${x.id}` === medSel);
      if (m) { nome = m.nome; posologia = m.posologia; }
    }
    if (!nome) return;
    setConteudo((c) => `${c.replace(/\s+$/, "")}\n\n${linhaPrescricao(nome, posologia)}`.replace(/^\n+/, ""));
    setMedSel("");
  };

  const editar = (d: Documento) => {
    setEditId(d.id!);
    setTipo(d.tipo);
    setModeloKey(d.tipo);
    setTitulo(d.titulo);
    setConteudo(d.conteudo);
    setAssinaturaAtual(d.assinatura || "");
    setAberto(true);
  };

  const salvar = async () => {
    if (!titulo.trim() || !conteudo.trim()) {
      return showToast("Preencha o título e o conteúdo.", "error");
    }
    setSalvando(true);
    // Nova assinatura traçada agora tem prioridade; senão mantém a já salva.
    const novaAssinatura = padRef.current?.toDataURL() || assinaturaAtual || undefined;
    try {
      await DB.documentos.save({
        ...(editId ? { id: editId } : {}),
        pacienteId: paciente.id!,
        tipo,
        titulo: titulo.trim(),
        conteudo: conteudo.trim(),
        assinatura: novaAssinatura,
        autor,
      });
      setAberto(false);
      await load();
      showToast("Documento salvo.", "success");
    } catch {
      showToast("Não foi possível salvar o documento.", "error");
    } finally {
      setSalvando(false);
    }
  };

  const remover = async (d: Documento) => {
    if (d.id == null) return;
    if (!(await confirm(`Remover "${d.titulo}"?`, { danger: true, okLabel: "Remover" }))) return;
    try {
      await DB.documentos.remove(d.id);
      await load();
      showToast("Documento removido.", "success");
    } catch {
      showToast("Não foi possível remover o documento.", "error");
    }
  };

  // Escolha do papel e de quem assina; a última escolha fica lembrada neste aparelho.
  const abrirImpressao = (d: Documento) => {
    let salvo: { papel?: PapelTimbrado | "a4"; soTexto?: boolean } = {};
    try { salvo = JSON.parse(localStorage.getItem("lcr.impressao") || "{}"); } catch {}
    const porAutor = profs.find((p) => d.autor && p.nome && d.autor.toLowerCase().includes(p.nome.split(" ")[0].toLowerCase()));
    const prof = porAutor ?? (profs.length === 1 ? profs[0] : undefined);
    setProfId(prof?.id != null ? String(prof.id) : "");
    setPapel(salvo.papel ?? (prof && /lara/i.test(prof.nome) ? "dra-lara" : "clinica"));
    setSoTexto(!!salvo.soTexto);
    setImprimindo(d);
  };

  // Abre a janela de impressão com HTML autossuficiente (vira PDF no diálogo).
  const imprimir = () => {
    const d = imprimindo;
    if (!d) return;
    const win = window.open("", "_blank", "width=820,height=900");
    if (!win) {
      showToast("Permita pop-ups para imprimir/gerar o PDF.", "error");
      return;
    }
    const prof = profs.find((p) => String(p.id) === profId);
    try { localStorage.setItem("lcr.impressao", JSON.stringify({ papel, soTexto })); } catch {}
    win.document.write(
      papel === "a4"
        ? montarHtmlImpressao({ ...d, autor: prof?.nome || d.autor }, clinica)
        : montarHtmlTimbrado(d, {
            papel,
            origem: window.location.origin,
            soTexto,
            profissional: prof ? { nome: prof.nome, cro: prof.cro || undefined } : undefined,
          }),
    );
    win.document.close();
    win.focus();
    setImprimindo(null);
  };

  return (
    <div>
      {/* Ação principal */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, flexWrap: "wrap", gap: 10 }}>
        <span style={{ fontSize: 14, fontWeight: 600 }}>Documentos do paciente</span>
        <button className="btn btn-primary btn-sm" onClick={novo}>+ Novo documento</button>
      </div>

      {carregando ? (
        <div style={{ padding: 28, textAlign: "center", color: "var(--text-muted)", fontSize: 13 }}>Carregando…</div>
      ) : lista.length === 0 ? (
        <EmptyState
          compact
          title="Nenhum documento"
          hint="Gere receituários, atestados e declarações a partir de modelos — com assinatura e PDF."
        />
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {lista.slice().reverse().map((d) => (
            <div key={d.id} style={{ borderLeft: "3px solid var(--primary)", background: "var(--bg2)", borderRadius: 8, padding: "12px 14px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, flexWrap: "wrap" }}>
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <span style={{ fontWeight: 600, fontSize: 14 }}>{d.titulo}</span>
                    <span className="badge badge-info" style={{ fontSize: 10 }}>{TIPO_LABEL[d.tipo]}</span>
                    {d.assinatura ? (
                      <span className="badge badge-success" style={{ fontSize: 10 }}>Assinado</span>
                    ) : (
                      <span className="badge badge-warning" style={{ fontSize: 10 }}>Sem assinatura</span>
                    )}
                  </div>
                  <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 3 }}>
                    {d.criadoEm ? new Date(d.criadoEm).toLocaleString("pt-BR") : ""}{d.autor ? ` · ${d.autor}` : ""}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <button className="btn btn-primary btn-sm" onClick={() => abrirImpressao(d)}>Imprimir / PDF</button>
                  <button className="btn btn-outline btn-sm" onClick={() => editar(d)}>Editar</button>
                  <button className="btn btn-outline btn-sm" style={{ color: "var(--danger)", borderColor: "rgba(239,68,68,0.2)" }} onClick={() => remover(d)}>Remover</button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Escolha do papel */}
      {imprimindo && (
        <div className="modal-overlay open" onClick={(e) => e.target === e.currentTarget && setImprimindo(null)}>
          <div className="modal" style={{ maxWidth: 440 }}>
            <div className="modal-header">
              <span className="modal-title">Imprimir — {imprimindo.titulo}</span>
              <button className="modal-close" onClick={() => setImprimindo(null)}>&times;</button>
            </div>
            <div className="modal-body">
              <div className="form-group">
                <label className="form-label">Papel</label>
                <select className="form-control" value={papel} onChange={(e) => setPapel(e.target.value as PapelTimbrado | "a4")}>
                  {PAPEIS.map((p) => <option key={p.id} value={p.id}>Timbrado 15×21 cm — {p.nome}</option>)}
                  <option value="a4">A4 simples (sem timbrado)</option>
                </select>
              </div>
              <div className="form-group">
                <label className="form-label">Quem assina</label>
                <select className="form-control" value={profId} onChange={(e) => setProfId(e.target.value)}>
                  <option value="">{imprimindo.autor ? `${imprimindo.autor} (sem CRO)` : "— sem nome —"}</option>
                  {profs.map((p) => <option key={p.id} value={p.id}>{p.nome}{p.cro ? ` · CRO ${p.cro}` : " · sem CRO cadastrado"}</option>)}
                </select>
                {papel === "dra-lara" && profId && !/lara/i.test(profs.find((p) => String(p.id) === profId)?.nome || "") && (
                  <small style={{ color: "var(--warning)", fontSize: 11 }}>Esse papel já traz o nome e o CRO da Dra. Lara no topo.</small>
                )}
              </div>
              {papel !== "a4" && (
                <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13 }}>
                  <input type="checkbox" checked={soTexto} onChange={(e) => setSoTexto(e.target.checked)} />
                  Só o texto (vou imprimir no bloco de papel já timbrado)
                </label>
              )}
            </div>
            <div className="modal-footer">
              <button className="btn btn-outline" onClick={() => setImprimindo(null)}>Cancelar</button>
              <button className="btn btn-primary" onClick={imprimir}>Abrir impressão</button>
            </div>
          </div>
        </div>
      )}

      {/* Editor */}
      {aberto && (
        <div className="modal-overlay open" onClick={(e) => e.target === e.currentTarget && setAberto(false)}>
          <div className="modal" style={{ maxWidth: 640 }}>
            <div className="modal-header">
              <span className="modal-title">{editId ? "Editar documento" : "Novo documento"}</span>
              <button className="modal-close" onClick={() => setAberto(false)}>&times;</button>
            </div>
            <div className="modal-body">
              <div className="form-group">
                <label className="form-label">Modelo</label>
                <select className="form-control" value={modeloKey} onChange={(e) => aplicarModelo(e.target.value)}>
                  <optgroup label="Modelos padrão">
                    {MODELOS.map((m) => (
                      <option key={m.id} value={m.id}>{m.nome}</option>
                    ))}
                  </optgroup>
                  {modelos.length > 0 && (
                    <optgroup label="Modelos da clínica">
                      {modelos.map((m) => (
                        <option key={m.id} value={`c${m.id}`}>{m.nome}</option>
                      ))}
                    </optgroup>
                  )}
                </select>
                {editId == null && (
                  <small style={{ color: "var(--text-muted)", fontSize: 11 }}>Trocar o modelo recarrega o texto pré-preenchido.</small>
                )}
              </div>
              <div className="form-group">
                <label className="form-label">Título *</label>
                <input type="text" className="form-control" value={titulo} onChange={(e) => setTitulo(e.target.value)} />
              </div>
              {tipo === "receituario" && (
                <div className="form-group">
                  <label className="form-label">Adicionar medicamento</label>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <select className="form-control" style={{ flex: 1, minWidth: 200 }} value={medSel} onChange={(e) => setMedSel(e.target.value)}>
                      <option value="">Escolher da base…</option>
                      {medicamentos.length > 0 && (
                        <optgroup label="Medicamentos da clínica">
                          {medicamentos.map((m) => <option key={m.id} value={`c${m.id}`}>{m.nome}</option>)}
                        </optgroup>
                      )}
                      {Object.entries(MEDICAMENTOS_BASE.reduce((acc, m, i) => {
                        (acc[m.categoria] ||= []).push({ i, nome: m.nome }); return acc;
                      }, {} as Record<string, { i: number; nome: string }[]>)).map(([cat, itens]) => (
                        <optgroup key={cat} label={cat}>
                          {itens.map((it) => <option key={it.i} value={`b${it.i}`}>{it.nome}</option>)}
                        </optgroup>
                      ))}
                    </select>
                    <button type="button" className="btn btn-outline" onClick={inserirMedicamento} disabled={!medSel}>+ Inserir</button>
                  </div>
                  <small style={{ color: "var(--text-muted)", fontSize: 11 }}>Insere o nome + posologia no fim do receituário. Você pode editar o texto depois.</small>
                </div>
              )}
              <div className="form-group">
                <label className="form-label">Conteúdo *</label>
                <textarea className="form-control" rows={10} value={conteudo} onChange={(e) => setConteudo(e.target.value)} style={{ fontFamily: "inherit", lineHeight: 1.6 }} />
              </div>
              <div className="form-group">
                <label className="form-label" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span>Assinatura {assinaturaAtual && "(documento já assinado — assine de novo para substituir)"}</span>
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => { padRef.current?.clear(); setAssinaturaAtual(""); }}>Limpar</button>
                </label>
                {assinaturaAtual && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={assinaturaAtual} alt="assinatura atual" style={{ height: 56, marginBottom: 8, border: "1px solid var(--border)", borderRadius: 6, background: "#fff", padding: 4 }} />
                )}
                <SignaturePad ref={padRef} height={140} />
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-outline" onClick={() => setAberto(false)}>Cancelar</button>
              <button className="btn btn-primary" onClick={salvar} disabled={salvando}>{salvando ? "Salvando…" : "Salvar"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
