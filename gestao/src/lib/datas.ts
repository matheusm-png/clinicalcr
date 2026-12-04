import { datasMensais } from "./recorrencia";

// ─── Datas sem surpresa de fuso ──────────────────────────────
// `new Date().toISOString()` é UTC: no Brasil, depois das 21h já é "amanhã".
// Aqui tudo é a data da CLÍNICA (America/Sao_Paulo), no navegador ou no servidor
// (a Vercel roda em UTC).
const FUSO = "America/Sao_Paulo";

// Hoje, 'yyyy-mm-dd', no fuso da clínica.
export const hojeISO = (): string => new Date().toLocaleDateString("en-CA", { timeZone: FUSO });

// Date (meia-noite local, ex.: new Date(2026, 11, 1)) → 'yyyy-mm-dd' sem passar por UTC.
export const ymd = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// Mês 'yyyy-mm' de uma data 'yyyy-mm-dd' ou de um timestamp ISO (no fuso da clínica).
export const mesDe = (s?: string): string | null => {
  const dia = diaDe(s);
  return dia ? dia.slice(0, 7) : null;
};

// Dia 'yyyy-mm-dd' de uma data pura ou de um timestamp ISO (created_at), no fuso
// da clínica. Data pura nunca é convertida (era o erro do dia 1º no Financeiro:
// new Date("2026-12-01") é meia-noite em Londres = 30/11 às 21h no Brasil).
export const diaDe = (s?: string): string | null => {
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  if (isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-CA", { timeZone: FUSO });
};

// Vencimentos mensais a partir do 1º: mesmo dia todo mês; em mês mais curto cai
// no último dia (31/01 → 28/02 → 31/03), em vez de pular para março.
export const vencimentosMensais = (primeiro: string, n: number): string[] =>
  datasMensais(primeiro, { meses: Math.max(1, n) });
