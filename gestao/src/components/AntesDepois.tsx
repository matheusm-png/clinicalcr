"use client";

// Antes e depois (Sprint 7A). Monta uma imagem com 2 fotos do paciente:
// escolher (ou enviar) → alinhar (arrastar + zoom) → lado a lado / empilhado →
// rótulos com data → logo opcional → salvar no prontuário / baixar.
// Regra da Mila (16/12/2026): uso clínico (guardar, mostrar ao paciente, baixar) é
// livre; só "exportar para redes sociais" exige a autorização de imagem do paciente.
// As fotos são baixadas como Blob (não pela URL assinada) para o canvas não ficar
// "contaminado" por CORS; o re-encode do canvas tira o EXIF (localização etc.).

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { DB } from "@/lib/db";
import { Anexo, Paciente } from "@/lib/types";
import { comprimirImagem } from "@/lib/imagem";
import { hojeISO } from "@/lib/datas";
import { useToast } from "@/components/Toast";
import EnviarLinkPacienteModal from "@/components/EnviarLinkPacienteModal";

type Lado = "antes" | "depois";
type Ajuste = { zoom: number; dx: number; dy: number }; // dx/dy em fração do tamanho da foto desenhada
type Slot = { img: HTMLImageElement; url: string; rotulo: string; ajuste: Ajuste };
type Layout = "lado" | "empilhado";
type Formato = "quadrado" | "retrato";
type Rect = { x: number; y: number; w: number; h: number };

const FORMATOS: Record<Formato, { w: number; h: number; nome: string }> = {
  quadrado: { w: 1080, h: 1080, nome: "Quadrado 1080×1080" },
  retrato: { w: 1080, h: 1350, nome: "Retrato 1080×1350" },
};
const VAO = 10; // espaço branco entre as fotos (px na imagem final)
const AJUSTE_0: Ajuste = { zoom: 1, dx: 0, dy: 0 };
const NOME: Record<Lado, string> = { antes: "Antes", depois: "Depois" };

const dataBR = (iso?: string) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "");
const isFoto = (a: Anexo) => !!a.tipo?.startsWith("image/") && a.categoria !== "antes-depois";

async function carregarImg(blob: Blob): Promise<{ img: HTMLImageElement; url: string }> {
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
  } catch {
    URL.revokeObjectURL(url);
    throw new Error("formato");
  }
  return { img, url };
}

// Tamanho da foto cobrindo o quadro (como object-fit: cover) × zoom.
function tamanhoFoto(s: Slot, r: Rect) {
  const iw = s.img.naturalWidth, ih = s.img.naturalHeight;
  const escala = Math.max(r.w / iw, r.h / ih) * s.ajuste.zoom;
  return { dw: iw * escala, dh: ih * escala };
}

// Deslocamento em fração da foto: o mesmo ponto da foto fica no centro em
// qualquer quadro (lado a lado, empilhado ou comparar).
function desenharFoto(ctx: CanvasRenderingContext2D, s: Slot, r: Rect) {
  const { dw, dh } = tamanhoFoto(s, r);
  const cx = r.x + r.w / 2 + s.ajuste.dx * dw;
  const cy = r.y + r.h / 2 + s.ajuste.dy * dh;
  ctx.save();
  ctx.beginPath();
  ctx.rect(r.x, r.y, r.w, r.h);
  ctx.clip();
  ctx.drawImage(s.img, cx - dw / 2, cy - dh / 2, dw, dh);
  ctx.restore();
}

function desenharRotulo(ctx: CanvasRenderingContext2D, texto: string, x: number, y: number, alinhar: "esq" | "dir" = "esq") {
  ctx.save();
  ctx.font = "600 34px 'Helvetica Neue', Arial, sans-serif";
  const w = ctx.measureText(texto).width + 36;
  const h = 54;
  const x0 = alinhar === "esq" ? x : x - w;
  ctx.fillStyle = "rgba(255,255,255,0.88)";
  ctx.beginPath();
  ctx.roundRect(x0, y - h, w, h, 27);
  ctx.fill();
  ctx.fillStyle = "#1f6f6c";
  ctx.textBaseline = "middle";
  ctx.fillText(texto, x0 + 18, y - h / 2 + 1);
  ctx.restore();
}

const textoRotulo = (lado: Lado, s: Slot) => (s.rotulo.trim() ? `${NOME[lado]} · ${s.rotulo.trim()}` : NOME[lado]);

function quadros(layout: Layout, W: number, H: number): Record<Lado, Rect> {
  return layout === "lado"
    ? { antes: { x: 0, y: 0, w: (W - VAO) / 2, h: H }, depois: { x: (W + VAO) / 2, y: 0, w: (W - VAO) / 2, h: H } }
    : { antes: { x: 0, y: 0, w: W, h: (H - VAO) / 2 }, depois: { x: 0, y: (H + VAO) / 2, w: W, h: (H - VAO) / 2 } };
}

export default function AntesDepois({
  paciente,
  clinicaId,
  autor,
  fotos,
  thumbs,
  onClose,
  onSalvo,
}: {
  paciente: Paciente;
  clinicaId: number | null;
  autor?: string;
  fotos: Anexo[];
  thumbs: Record<number, string>;
  onClose: () => void;
  onSalvo: () => void;
}) {
  const { showToast } = useToast();
  const [slots, setSlots] = useState<Record<Lado, Slot | null>>({ antes: null, depois: null });
  const [escolhendo, setEscolhendo] = useState<Lado | null>("antes");
  const [carregando, setCarregando] = useState<Lado | null>(null);
  const [layout, setLayout] = useState<Layout>("lado");
  const [formato, setFormato] = useState<Formato>("quadrado");
  const [modo, setModo] = useState<"montagem" | "comparar">("montagem");
  const [divisoria, setDivisoria] = useState(0.5);
  const [comRotulos, setComRotulos] = useState(true);
  const [comLogo, setComLogo] = useState(true);
  const [logo, setLogo] = useState<HTMLImageElement | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [telaCheia, setTelaCheia] = useState(false); // tela cheia nativa
  const [cobrir, setCobrir] = useState(false); // alternativa: cobre a janela
  const [pedirLink, setPedirLink] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const palcoRef = useRef<HTMLDivElement>(null);
  const arrasto = useRef<{ lado: Lado | "divisoria"; x: number; y: number } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const autorizado = paciente.autorizaImagem === true;
  const { w: W, h: H } = FORMATOS[formato];
  const prontas = !!slots.antes && !!slots.depois;

  // Logo local (mesma origem: não contamina o canvas).
  useEffect(() => {
    const img = new Image();
    img.onload = () => setLogo(img);
    img.src = "/assets/logo-lcr.png";
  }, []);

  // Libera as URLs locais ao sair.
  const slotsRef = useRef(slots);
  useEffect(() => {
    slotsRef.current = slots;
  }, [slots]);
  useEffect(() => () => Object.values(slotsRef.current).forEach((s) => s && URL.revokeObjectURL(s.url)), []);

  // Tela cheia: a nativa quando o navegador deixa; senão a montagem cobre a janela
  // (iPhone e navegadores embutidos não deixam). Esc ou toque fora da foto fecha.
  useEffect(() => {
    const f = () => setTelaCheia(document.fullscreenElement === palcoRef.current);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setCobrir(false);
    document.addEventListener("fullscreenchange", f);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("fullscreenchange", f);
      document.removeEventListener("keydown", esc);
    };
  }, []);

  const definir = (lado: Lado, s: Slot) => {
    setSlots((atual) => {
      const velho = atual[lado];
      if (velho) URL.revokeObjectURL(velho.url);
      return { ...atual, [lado]: s };
    });
    setEscolhendo(lado === "antes" && !slots.depois ? "depois" : null);
  };

  const escolherAnexo = async (lado: Lado, a: Anexo) => {
    setCarregando(lado);
    try {
      const blob = await DB.anexos.baixar(a.path);
      const { img, url } = await carregarImg(blob);
      definir(lado, { img, url, rotulo: dataBR(a.criadoEm), ajuste: { ...AJUSTE_0 } });
    } catch (e) {
      showToast(
        e instanceof Error && e.message === "formato"
          ? "Este navegador não abre esse formato de foto (ex.: HEIC). Envie a foto de novo por aqui: ela é convertida."
          : "Não foi possível baixar a foto.",
        "error",
      );
    } finally {
      setCarregando(null);
    }
  };

  // Foto nova: converte (HEIC → JPEG, reduz), guarda no prontuário como "Foto" e usa.
  const enviarNova = async (lado: Lado, file: File) => {
    if (!clinicaId) return showToast("Clínica não identificada.", "error");
    setCarregando(lado);
    try {
      const blob = await comprimirImagem(file);
      const nome = file.name.replace(/\.(heic|heif|png|webp)$/i, ".jpg");
      const arquivo = new File([blob], nome, { type: blob.type || "image/jpeg" });
      await DB.anexos.upload(paciente.id!, clinicaId, arquivo, "foto", autor);
      onSalvo();
      const { img, url } = await carregarImg(blob);
      const data = file.lastModified ? new Date(file.lastModified).toLocaleDateString("pt-BR") : dataBR(hojeISO());
      definir(lado, { img, url, rotulo: data, ajuste: { ...AJUSTE_0 } });
    } catch {
      showToast("Não foi possível usar essa foto.", "error");
    } finally {
      setCarregando(null);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const ajustar = (lado: Lado, patch: Partial<Ajuste>) =>
    setSlots((s) => (s[lado] ? { ...s, [lado]: { ...s[lado]!, ajuste: { ...s[lado]!.ajuste, ...patch } } } : s));
  const rotular = (lado: Lado, rotulo: string) =>
    setSlots((s) => (s[lado] ? { ...s, [lado]: { ...s[lado]!, rotulo } } : s));
  const trocarLados = () => setSlots((s) => ({ antes: s.depois, depois: s.antes }));

  // Desenho: a mesma função serve para a tela e para o arquivo final.
  const desenhar = (ctx: CanvasRenderingContext2D, paraArquivo: boolean) => {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, W, H);
    const { antes, depois } = slots;
    if (modo === "comparar" && !paraArquivo) {
      const tudo = { x: 0, y: 0, w: W, h: H };
      if (depois) desenharFoto(ctx, depois, tudo);
      // Recorta "antes" sem reescalar: desenha cobrindo o quadro todo e corta na divisória.
      if (antes) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, W * divisoria, H);
        ctx.clip();
        desenharFoto(ctx, antes, tudo);
        ctx.restore();
      }
      const x = W * divisoria;
      ctx.fillStyle = "#fff";
      ctx.fillRect(x - 2, 0, 4, H);
      ctx.beginPath();
      ctx.arc(x, H / 2, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#1f6f6c";
      ctx.font = "700 26px Arial";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("⇆", x, H / 2 + 1);
      ctx.textAlign = "left";
      if (comRotulos && antes) desenharRotulo(ctx, textoRotulo("antes", antes), 24, H - 24);
      if (comRotulos && depois) desenharRotulo(ctx, textoRotulo("depois", depois), W - 24, H - 24, "dir");
      return;
    }
    const q = quadros(layout, W, H);
    (["antes", "depois"] as Lado[]).forEach((lado) => {
      const s = slots[lado];
      const r = q[lado];
      if (s) desenharFoto(ctx, s, r);
      else {
        ctx.fillStyle = "#eef3f3";
        ctx.fillRect(r.x, r.y, r.w, r.h);
        ctx.fillStyle = "#8aa";
        ctx.font = "500 32px Arial";
        ctx.textAlign = "center";
        ctx.fillText(`Escolha a foto de ${NOME[lado].toLowerCase()}`, r.x + r.w / 2, r.y + r.h / 2);
        ctx.textAlign = "left";
      }
      if (s && comRotulos) desenharRotulo(ctx, textoRotulo(lado, s), r.x + 22, r.y + r.h - 22);
    });
    if (comLogo && logo) {
      const t = 110;
      const x = W - t - 18, y = H - t - 18;
      ctx.save();
      ctx.fillStyle = "rgba(255,255,255,0.85)";
      ctx.beginPath();
      ctx.roundRect(x - 8, y - 8, t + 16, t + 16, 18);
      ctx.fill();
      ctx.drawImage(logo, x, y, t, t);
      ctx.restore();
    }
  };

  useEffect(() => {
    const c = canvasRef.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    c.width = W;
    c.height = H;
    desenhar(ctx, false);
  });

  // Arrastar: na montagem move a foto do quadro tocado; no comparar move a divisória.
  const ponto = (e: React.PointerEvent) => {
    // Área desenhada (em tela cheia o canvas usa object-fit: contain e sobra faixa preta).
    const r = canvasRef.current!.getBoundingClientRect();
    const esc = Math.min(r.width / W, r.height / H);
    const ox = r.left + (r.width - W * esc) / 2;
    const oy = r.top + (r.height - H * esc) / 2;
    return { x: (e.clientX - ox) / esc, y: (e.clientY - oy) / esc };
  };
  const onDown = (e: React.PointerEvent) => {
    const p = ponto(e);
    if (modo === "comparar") {
      arrasto.current = { lado: "divisoria", x: p.x, y: p.y };
      setDivisoria(Math.min(1, Math.max(0, p.x / W)));
    } else {
      const q = quadros(layout, W, H);
      const lado = (["antes", "depois"] as Lado[]).find((l) => {
        const r = q[l];
        return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
      });
      if (!lado || !slots[lado]) return;
      arrasto.current = { lado, x: p.x, y: p.y };
    }
    (e.target as Element).setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    const a = arrasto.current;
    if (!a) return;
    const p = ponto(e);
    if (a.lado === "divisoria") {
      setDivisoria(Math.min(1, Math.max(0, p.x / W)));
      return;
    }
    const s = slots[a.lado];
    if (!s) return;
    const { dw, dh } = tamanhoFoto(s, quadros(layout, W, H)[a.lado]);
    ajustar(a.lado, { dx: s.ajuste.dx + (p.x - a.x) / dw, dy: s.ajuste.dy + (p.y - a.y) / dh });
    arrasto.current = { ...a, x: p.x, y: p.y };
  };
  const onUp = () => (arrasto.current = null);

  const gerarBlob = async (): Promise<Blob> => {
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    desenhar(c.getContext("2d")!, true);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.92));
    if (!blob) throw new Error("canvas");
    return blob;
  };
  const nomeArquivo = () => `antes-depois-${hojeISO()}-${formato}.jpg`;

  const baixar = async (paraRedes: boolean) => {
    if (paraRedes && !autorizado) return;
    setOcupado(true);
    try {
      const blob = await gerarBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = nomeArquivo();
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      DB.auditoria.registrar("exportacao", "paciente", paciente.id, paraRedes ? "antes/depois — redes sociais" : "antes/depois — uso clínico");
    } catch {
      showToast("Não foi possível gerar a imagem.", "error");
    } finally {
      setOcupado(false);
    }
  };

  const salvarNoProntuario = async () => {
    if (!clinicaId) return showToast("Clínica não identificada.", "error");
    setOcupado(true);
    try {
      const blob = await gerarBlob();
      await DB.anexos.upload(paciente.id!, clinicaId, new File([blob], nomeArquivo(), { type: "image/jpeg" }), "antes-depois", autor);
      onSalvo();
      showToast("Antes e depois salvo na aba Arquivos.", "success");
    } catch {
      showToast("Não foi possível salvar no prontuário.", "error");
    } finally {
      setOcupado(false);
    }
  };

  const mostrarAoPaciente = async () => {
    if (document.fullscreenElement) return document.exitFullscreen();
    try {
      if (!palcoRef.current?.requestFullscreen) throw new Error("sem api");
      // Alguns navegadores embutidos nem abrem nem recusam: espera no máximo 0,6 s.
      await Promise.race([
        palcoRef.current.requestFullscreen(),
        new Promise((_, nao) => setTimeout(() => nao(new Error("sem resposta")), 600)),
      ]);
      if (document.fullscreenElement !== palcoRef.current) throw new Error("não abriu");
    } catch {
      setCobrir(true);
    }
  };
  const sairTelaCheia = () => (document.fullscreenElement ? document.exitFullscreen() : setCobrir(false));

  const ordenadas = fotos.filter(isFoto).sort((a, b) => (a.criadoEm || "").localeCompare(b.criadoEm || ""));

  const painelLado = (lado: Lado) => {
    const s = slots[lado];
    return (
      <div style={{ border: "1px solid var(--border)", borderRadius: 10, padding: 10, display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <strong style={{ fontSize: 13 }}>{NOME[lado]}</strong>
          <button className="btn btn-outline btn-sm" onClick={() => setEscolhendo(escolhendo === lado ? null : lado)} disabled={carregando !== null}>
            {carregando === lado ? "Carregando…" : s ? "Trocar foto" : "Escolher foto"}
          </button>
        </div>
        {s && (
          <>
            <label style={{ fontSize: 12, color: "var(--text-muted)" }}>
              Zoom
              <input type="range" min={1} max={4} step={0.01} value={s.ajuste.zoom} onChange={(e) => ajustar(lado, { zoom: Number(e.target.value) })} style={{ width: "100%" }} />
            </label>
            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <input className="form-control" style={{ fontSize: 12.5, padding: "4px 8px" }} value={s.rotulo} onChange={(e) => rotular(lado, e.target.value)} placeholder="Data (opcional)" />
              <button className="btn btn-outline btn-sm" title="Centralizar" onClick={() => ajustar(lado, { ...AJUSTE_0 })}>↺</button>
            </div>
          </>
        )}
      </div>
    );
  };

  const cheia = telaCheia || cobrir;
  const palco = (
    <div
      ref={palcoRef}
      onClick={(e) => cheia && e.target === e.currentTarget && sairTelaCheia()}
      style={{
        ...(cobrir ? { position: "fixed", inset: 0, zIndex: 5000 } : {}),
        background: cheia ? "#000" : "var(--bg2)",
        borderRadius: cheia ? 0 : 10,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: cheia ? 0 : 8,
      }}
    >
      {cheia && (
        <button
          type="button"
          onClick={sairTelaCheia}
          aria-label="Sair da tela cheia"
          style={{ position: "absolute", top: 14, right: 14, zIndex: 1, width: 44, height: 44, borderRadius: 22, border: "none", background: "rgba(255,255,255,.9)", fontSize: 24, cursor: "pointer" }}
        >
          ×
        </button>
      )}
      <canvas
        ref={canvasRef}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        style={{
          ...(cheia ? { width: "100%", height: "100%", objectFit: "contain" as const } : { maxWidth: "100%", maxHeight: "62vh" }),
          touchAction: "none",
          cursor: modo === "comparar" ? "ew-resize" : prontas ? "grab" : "default",
          borderRadius: cheia ? 0 : 6,
        }}
      />
    </div>
  );

  return (
    <div className="modal-overlay open" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={{ maxWidth: 1000, width: "96vw" }}>
        <div className="modal-header">
          <span className="modal-title">Antes e depois — {paciente.nome}</span>
          <button className="modal-close" onClick={onClose}>&times;</button>
        </div>
        <div className="modal-body" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.25fr) minmax(260px, 1fr)", gap: 18 }}>
          {/* Palco */}
          <div>
            {cobrir && typeof document !== "undefined" ? createPortal(palco, document.body) : palco}
            <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 6 }}>
              {modo === "comparar" ? "Arraste para os lados para comparar." : "Arraste cada foto para enquadrar; use o zoom ao lado para igualar o tamanho."}
            </div>
          </div>

          {/* Controles */}
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {painelLado("antes")}
            {painelLado("depois")}

            {escolhendo && (
              <div style={{ border: "1px solid var(--primary)", borderRadius: 10, padding: 10 }}>
                <div style={{ fontSize: 12.5, marginBottom: 8 }}>
                  Foto de <strong>{NOME[escolhendo].toLowerCase()}</strong>: escolha uma do paciente ou{" "}
                  <button type="button" onClick={() => inputRef.current?.click()} style={{ background: "none", border: "none", padding: 0, color: "var(--primary)", textDecoration: "underline", cursor: "pointer", fontSize: 12.5 }}>
                    envie uma nova
                  </button>
                  .
                </div>
                {ordenadas.length === 0 ? (
                  <div style={{ fontSize: 12, color: "var(--text-muted)" }}>Nenhuma foto na aba Arquivos ainda.</div>
                ) : (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(70px, 1fr))", gap: 6, maxHeight: 220, overflowY: "auto" }}>
                    {ordenadas.map((a) => (
                      <button
                        key={a.id}
                        title={`${a.nome} · ${dataBR(a.criadoEm)}`}
                        disabled={carregando !== null}
                        onClick={() => escolherAnexo(escolhendo, a)}
                        style={{ border: "1px solid var(--border)", borderRadius: 6, padding: 0, height: 70, overflow: "hidden", cursor: "pointer", background: "var(--bg2)", position: "relative" }}
                      >
                        {thumbs[a.id!] && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={thumbs[a.id!]} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                        )}
                        <span style={{ position: "absolute", left: 0, right: 0, bottom: 0, fontSize: 9.5, background: "rgba(0,0,0,.55)", color: "#fff" }}>{dataBR(a.criadoEm)}</span>
                      </button>
                    ))}
                  </div>
                )}
                <input
                  ref={inputRef}
                  type="file"
                  accept="image/*"
                  style={{ display: "none" }}
                  onChange={(e) => e.target.files?.[0] && enviarNova(escolhendo, e.target.files[0])}
                />
              </div>
            )}

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <select className="form-control" value={modo === "comparar" ? "comparar" : layout} onChange={(e) => {
                const v = e.target.value;
                if (v === "comparar") setModo("comparar");
                else { setModo("montagem"); setLayout(v as Layout); }
              }}>
                <option value="lado">Lado a lado</option>
                <option value="empilhado">Um em cima do outro</option>
                <option value="comparar">Comparar (arrastar)</option>
              </select>
              <select className="form-control" value={formato} onChange={(e) => setFormato(e.target.value as Formato)}>
                {(Object.keys(FORMATOS) as Formato[]).map((f) => <option key={f} value={f}>{FORMATOS[f].nome}</option>)}
              </select>
            </div>
            <div style={{ display: "flex", gap: 14, flexWrap: "wrap", fontSize: 13 }}>
              <label style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={comRotulos} onChange={(e) => setComRotulos(e.target.checked)} /> Rótulos</label>
              <label style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={comLogo} onChange={(e) => setComLogo(e.target.checked)} /> Logo da clínica</label>
              <button type="button" className="btn btn-outline btn-sm" onClick={trocarLados} disabled={!slots.antes && !slots.depois}>⇄ Inverter</button>
            </div>
          </div>
        </div>

        <div style={{ padding: "0 20px 4px", fontSize: 12 }}>
          {autorizado ? (
            <span style={{ color: "var(--success, #16A34A)" }}>
              Paciente autorizou o uso de imagem{paciente.autorizaImagemEm ? ` em ${new Date(paciente.autorizaImagemEm).toLocaleDateString("pt-BR")}` : ""}: pode exportar para redes sociais.
            </span>
          ) : (
            <span style={{ color: "var(--text-muted)" }}>
              Para postar em rede social o paciente precisa autorizar o uso de imagem
              {paciente.autorizaImagem === false ? " (ele respondeu que NÃO autoriza)" : " (ainda não respondeu)"}. Guardar, mostrar e baixar para uso clínico continua liberado.{" "}
              <button type="button" onClick={() => setPedirLink(true)} style={{ background: "none", border: "none", padding: 0, color: "var(--primary)", textDecoration: "underline", cursor: "pointer", fontSize: 12 }}>
                Enviar link de autorização
              </button>
            </span>
          )}
        </div>

        <div className="modal-footer" style={{ flexWrap: "wrap", gap: 8 }}>
          <button className="btn btn-outline" onClick={mostrarAoPaciente} disabled={!slots.antes && !slots.depois}>Mostrar em tela cheia</button>
          <button className="btn btn-outline" onClick={() => baixar(false)} disabled={!prontas || ocupado}>Baixar (uso clínico)</button>
          <button
            className="btn btn-outline"
            onClick={() => baixar(true)}
            disabled={!prontas || ocupado || !autorizado}
            title={autorizado ? "" : "O paciente ainda não autorizou o uso de imagem em redes sociais."}
          >
            Exportar para redes sociais
          </button>
          <button className="btn btn-primary" onClick={salvarNoProntuario} disabled={!prontas || ocupado}>
            {ocupado ? "Gerando…" : "Salvar no prontuário"}
          </button>
        </div>
      </div>

      {pedirLink && (
        <EnviarLinkPacienteModal pacienteId={paciente.id!} pacienteNome={paciente.nome} pacienteTel={paciente.tel} onClose={() => setPedirLink(false)} />
      )}
    </div>
  );
}
