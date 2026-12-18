// Sublocação: tempo de uso e valor sugerido no check-out.
// Regra da Mila (16/12/2026): cobra o tempo exato, minuto a minuto, com mínimo de 1 hora.
// Preço igual para todos os parceiros: R$ 50/h, R$ 200 o turno, R$ 400 a diária.
// O parceiro pode ter preço próprio no cadastro; campo vazio = preço padrão da clínica.

export type ModalidadeSub = "hora" | "turno" | "diaria";
export type PrecosSub = { hora?: number | null; turno?: number | null; diaria?: number | null };

export const PRECO_PADRAO = { hora: 50, turno: 200, diaria: 400 } as const;
export const MINIMO_MIN = 60;

// Tempo cobrado no uso por hora: minutos exatos, nunca menos que 1 hora.
export const tempoCobrado = (min: number) => Math.max(MINIMO_MIN, Math.round(min));

// Preço do parceiro; o que estiver vazio cai no padrão da clínica.
export const precosComPadrao = (p: PrecosSub) => ({
  hora: p.hora ?? PRECO_PADRAO.hora,
  turno: p.turno ?? PRECO_PADRAO.turno,
  diaria: p.diaria ?? PRECO_PADRAO.diaria,
});

export const minutosEntre = (ini: string, fim: string) =>
  Math.max(0, Math.round((new Date(fim).getTime() - new Date(ini).getTime()) / 60000));

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const horasTxt = (min: number) => `${Math.floor(min / 60)}h${min % 60 ? String(min % 60).padStart(2, "0") : ""}`;
const centavos = (v: number) => Math.round(v * 100) / 100;

// Valor sugerido. hora: tempo exato (mín. 1 h) × preço/hora. turno/diária: valor fixo;
// o que passar da janela reservada cobra os minutos extras a preço/hora.
export function valorSugerido(p: {
  modalidade: ModalidadeSub;
  precos: PrecosSub;
  minutosUsados: number;
  minutosReservados: number;
}): { valor: number; detalhe: string; minutosCobrados: number } {
  const { modalidade, minutosUsados, minutosReservados } = p;
  const precos = precosComPadrao(p.precos);
  if (modalidade === "hora") {
    const cobrados = tempoCobrado(minutosUsados);
    const minimo = minutosUsados < MINIMO_MIN ? " (mínimo de 1 h)" : "";
    return {
      valor: centavos((cobrados / 60) * precos.hora),
      detalhe: `${horasTxt(cobrados)}${minimo} × ${brl(precos.hora)}/h`,
      minutosCobrados: cobrados,
    };
  }
  const fixo = modalidade === "turno" ? precos.turno : precos.diaria;
  const nome = modalidade === "turno" ? "turno" : "diária";
  const extraMin = Math.max(0, Math.round(minutosUsados - minutosReservados));
  if (extraMin === 0) return { valor: fixo, detalhe: `${nome} ${brl(fixo)}`, minutosCobrados: minutosReservados };
  const extra = centavos((extraMin / 60) * precos.hora);
  return {
    valor: centavos(fixo + extra),
    detalhe: `${nome} ${brl(fixo)} + ${horasTxt(extraMin)} extra × ${brl(precos.hora)}/h`,
    minutosCobrados: minutosReservados + extraMin,
  };
}
