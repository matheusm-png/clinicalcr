import { Anamnese } from "./types";

// Alertas de saúde do paciente, lidos da anamnese MAIS RECENTE, para aparecer no
// topo do prontuário sem precisar abrir a ficha.
//  • crítico (vermelho): reação que muda a conduta na hora (alergia, anestesia, hemorragia)
//  • atenção (amarelo): condição ou medicação que o dentista precisa saber
// As chaves são as da ficha de papel (lib/fichaSaude.ts).

export type NivelAlerta = "critico" | "atencao";
export interface AlertaSaude {
  chave: string;
  nivel: NivelAlerta;
  rotulo: string;
  detalhe?: string;
}

const ehSim = (v: unknown): boolean => {
  if (v === true) return true;
  const s = String(v ?? "").trim().toLowerCase();
  return s === "sim" || s === "s" || s === "true" || s === "1";
};
const texto = (v: unknown): string => String(v ?? "").trim();

type Regra = { chave: string; nivel: NivelAlerta; rotulo: string; desc?: string };
const REGRAS: Regra[] = [
  { chave: "alergia", nivel: "critico", rotulo: "Alergia", desc: "alergia_desc" },
  { chave: "alergia_anestesia", nivel: "critico", rotulo: "Problema com anestesia", desc: "alergia_anestesia_desc" },
  { chave: "prob_hemorragia", nivel: "critico", rotulo: "Problema de hemorragia" },
  { chave: "prob_cardiacos", nivel: "atencao", rotulo: "Problema cardíaco", desc: "prob_cardiacos_desc" },
  { chave: "febre_reumatica", nivel: "atencao", rotulo: "Febre reumática" },
  { chave: "diabetes", nivel: "atencao", rotulo: "Diabetes" },
  { chave: "hipertensao", nivel: "atencao", rotulo: "Hipertensão" },
  { chave: "gravidez", nivel: "atencao", rotulo: "Possível gravidez" },
  { chave: "prob_cicatrizacao", nivel: "atencao", rotulo: "Problema de cicatrização" },
  { chave: "prob_renais", nivel: "atencao", rotulo: "Problema renal", desc: "prob_renais_desc" },
  { chave: "prob_respiratorios", nivel: "atencao", rotulo: "Problema respiratório", desc: "prob_respiratorios_desc" },
  { chave: "tratamento_medico", nivel: "atencao", rotulo: "Em tratamento médico", desc: "tratamento_medico_desc" },
  { chave: "medicacao", nivel: "atencao", rotulo: "Usa medicação", desc: "medicacao_desc" },
];

// A anamnese mais recente (pela data da ficha; empate → a salva por último).
export function anamneseMaisRecente(lista: Anamnese[]): Anamnese | undefined {
  return [...lista].sort(
    (a, b) => (b.data || "").localeCompare(a.data || "") || (b.id ?? 0) - (a.id ?? 0),
  )[0];
}

export function alertasDeSaude(anamnese?: Anamnese): AlertaSaude[] {
  if (!anamnese) return [];
  const r = anamnese.respostas ?? {};
  const out: AlertaSaude[] = [];
  for (const regra of REGRAS) {
    const detalhe = regra.desc ? texto(r[regra.desc]) : "";
    // "Sim" marcado, ou o "qual?" preenchido mesmo com o sim/não em "não"
    // (a ficha de papel é preenchida assim: melhor avisar do que esconder).
    if (ehSim(r[regra.chave]) || (regra.desc && detalhe)) {
      out.push({ chave: regra.chave, nivel: regra.nivel, rotulo: regra.rotulo, detalhe: detalhe || undefined });
    }
  }
  return out;
}
