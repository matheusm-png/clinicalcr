// Sublocação: tempo de uso e valor sugerido no check-out.
// Regra de arredondamento (padrão até a Mila decidir): meia hora, para cima, mínimo 30 min.

export type ModalidadeSub = "hora" | "turno" | "diaria";
export type PrecosSub = { hora?: number | null; turno?: number | null; diaria?: number | null };

export const BLOCO_MIN = 30;

export const arredondaBloco = (min: number) => Math.max(BLOCO_MIN, Math.ceil(min / BLOCO_MIN) * BLOCO_MIN);

export const minutosEntre = (ini: string, fim: string) =>
  Math.max(0, Math.round((new Date(fim).getTime() - new Date(ini).getTime()) / 60000));

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const horasTxt = (min: number) => `${Math.floor(min / 60)}h${min % 60 ? String(min % 60).padStart(2, "0") : ""}`;

// Valor sugerido. hora: tempo arredondado × preço/hora. turno/diária: valor fixo;
// o que passar da janela reservada cobra como hora extra. Sem preço cadastrado: valor null.
export function valorSugerido(p: {
  modalidade: ModalidadeSub;
  precos: PrecosSub;
  minutosUsados: number;
  minutosReservados: number;
}): { valor: number | null; detalhe: string; minutosCobrados: number } {
  const { modalidade, precos, minutosUsados, minutosReservados } = p;
  const hora = precos.hora ?? null;
  const cobrados = arredondaBloco(minutosUsados);
  if (modalidade === "hora") {
    if (hora == null) return { valor: null, detalhe: "Sem preço por hora cadastrado para este parceiro.", minutosCobrados: cobrados };
    const valor = Math.round((cobrados / 60) * hora * 100) / 100;
    return { valor, detalhe: `${horasTxt(cobrados)} × ${brl(hora)}/h`, minutosCobrados: cobrados };
  }
  const fixo = modalidade === "turno" ? precos.turno ?? null : precos.diaria ?? null;
  const nome = modalidade === "turno" ? "turno" : "diária";
  if (fixo == null) return { valor: null, detalhe: `Sem preço de ${nome} cadastrado para este parceiro.`, minutosCobrados: cobrados };
  const extraMin = Math.max(0, minutosUsados - minutosReservados);
  if (extraMin === 0 || hora == null) {
    return {
      valor: fixo,
      detalhe: extraMin > 0 ? `${nome} ${brl(fixo)} (passou ${horasTxt(extraMin)}, mas sem preço por hora para a extra)` : `${nome} ${brl(fixo)}`,
      minutosCobrados: minutosReservados,
    };
  }
  const extraCobrada = arredondaBloco(extraMin);
  const extra = Math.round((extraCobrada / 60) * hora * 100) / 100;
  return {
    valor: Math.round((fixo + extra) * 100) / 100,
    detalhe: `${nome} ${brl(fixo)} + ${horasTxt(extraCobrada)} extra × ${brl(hora)}/h`,
    minutosCobrados: minutosReservados + extraCobrada,
  };
}
