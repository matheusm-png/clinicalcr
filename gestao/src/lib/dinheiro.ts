// ─── Regra ÚNICA do dinheiro ─────────────────────────────────
// Toda tela que mostra "quanto entrou" usa estas funções (Financeiro,
// Dashboard, Relatórios, A Receber, ficha do paciente). Antes cada tela
// somava do seu jeito e os números não batiam.
//
// De onde vem o dinheiro que entrou:
//  • CAIXA (transacoes_financeiras) — é a fonte do dinheiro de 2026 em diante:
//    até 10/11/2026 veio da planilha "MOVIMENTO DE CAIXA"; desde 11/11 a baixa
//    de parcela no app cria a linha sozinha (gatilho da 0038).
//  • HISTÓRICO DAS FICHAS — parcelas pagas ANTES de 2026 (não existe caixa
//    desse tempo). Entra nos totais, separado e com esse nome.
//  • Parcela paga em 2026 que NÃO está ligada a nenhuma linha do caixa fica
//    "a conciliar": não soma em lugar nenhum até alguém dizer se ela está na
//    planilha (conciliar) ou se ficou de fora. Somar às cegas contaria duas vezes.
import { ContaReceber, Parcela, TransacaoFinanceira } from "./types";
import { diaDe, mesDe } from "./datas";

export const INICIO_CAIXA = "2026-01-01";

// Lista única de formas de pagamento (Financeiro, A Receber, prontuário…).
export const FORMAS_PAGAMENTO = [
  "PIX",
  "Cartão de Crédito",
  "Cartão de Débito",
  "Dinheiro",
  "Boleto",
  "InfinitePay",
  "Descontado",
] as const;

export type SituacaoParcela = "aberta" | "historico" | "no-caixa" | "a-conciliar";

// Ids das parcelas que já têm linha no caixa (criada pela baixa ou conciliada).
export function parcelasNoCaixa(caixa: TransacaoFinanceira[]): Set<number> {
  const s = new Set<number>();
  caixa.forEach((t) => {
    if (t.parcelaId != null) s.add(t.parcelaId);
    if (t.parcelaConciliadaId != null) s.add(t.parcelaConciliadaId);
  });
  return s;
}

export function situacaoParcela(p: Parcela, noCaixa: Set<number>): SituacaoParcela {
  if (!p.pago) return "aberta";
  if (p.id != null && noCaixa.has(p.id)) return "no-caixa";
  const dia = diaDe(p.pagoEm);
  if (dia && dia < INICIO_CAIXA) return "historico";
  return "a-conciliar"; // paga em 2026 (ou sem data) e sem linha no caixa
}

// Parcelas que contam: as pagas sempre (o dinheiro entrou, mesmo que a cobrança
// tenha sido cancelada depois); as em aberto só de cobrança não cancelada.
export function parcelasValidas(contas: ContaReceber[]): Parcela[] {
  return contas.flatMap((c) => (c.parcelas ?? []).filter((p) => p.pago || c.status !== "cancelada"));
}

type Periodo = { de?: string; ate?: string; mes?: string };
const noPeriodo = (dia: string | null, per: Periodo): boolean => {
  if (!dia) return false;
  if (per.mes) return dia.slice(0, 7) === per.mes;
  return (!per.de || dia >= per.de) && (!per.ate || dia <= per.ate);
};

export type Entradas = {
  caixa: number;        // receitas pagas do caixa
  historico: number;    // parcelas pagas antes de 2026 (fichas)
  total: number;        // caixa + histórico — o "entrou" de todas as telas
  saidas: number;       // despesas pagas do caixa
  saldo: number;
  aConciliar: number;   // pagamentos de ficha de 2026 sem par no caixa (fora do total)
  aConciliarQtd: number;
};

// Quanto entrou/saiu num período. `per` = { mes: 'yyyy-mm' } ou { de, ate }.
export function entradasNoPeriodo(caixa: TransacaoFinanceira[], contas: ContaReceber[], per: Periodo): Entradas {
  const noCaixa = parcelasNoCaixa(caixa);
  let receitas = 0, saidas = 0, historico = 0, aConciliar = 0, aConciliarQtd = 0;
  caixa.forEach((t) => {
    if (t.status !== "pago" || !noPeriodo(diaDe(t.data), per)) return;
    if (t.tipo === "receita") receitas += t.valor;
    else saidas += t.valor;
  });
  parcelasValidas(contas).forEach((p) => {
    const sit = situacaoParcela(p, noCaixa);
    if (sit === "historico" && noPeriodo(diaDe(p.pagoEm), per)) historico += p.valor;
    if (sit === "a-conciliar" && (!p.pagoEm || noPeriodo(diaDe(p.pagoEm), per))) {
      aConciliar += p.valor;
      aConciliarQtd++;
    }
  });
  const total = receitas + historico;
  return { caixa: receitas, historico, total, saidas, saldo: total - saidas, aConciliar, aConciliarQtd };
}

// Receita por forma de pagamento no período (caixa + histórico), para gráfico.
export function receitaPorForma(caixa: TransacaoFinanceira[], contas: ContaReceber[], per: Periodo): Record<string, number> {
  const noCaixa = parcelasNoCaixa(caixa);
  const out: Record<string, number> = {};
  caixa.forEach((t) => {
    if (t.tipo !== "receita" || t.status !== "pago" || !noPeriodo(diaDe(t.data), per)) return;
    const k = t.formaPagto || "Não informado";
    out[k] = (out[k] || 0) + t.valor;
  });
  parcelasValidas(contas).forEach((p) => {
    if (situacaoParcela(p, noCaixa) !== "historico" || !noPeriodo(diaDe(p.pagoEm), per)) return;
    const k = p.formaPagamento || "Não informado";
    out[k] = (out[k] || 0) + p.valor;
  });
  return out;
}

// Em aberto / em atraso (snapshot de hoje), só de cobranças não canceladas.
export function aReceber(contas: ContaReceber[], hoje: string) {
  const abertas = parcelasValidas(contas).filter((p) => !p.pago);
  const atrasadas = abertas.filter((p) => !!p.vencimento && p.vencimento < hoje);
  return {
    aberto: abertas.reduce((s, p) => s + p.valor, 0),
    atrasado: atrasadas.reduce((s, p) => s + p.valor, 0),
    parcelasAtrasadas: atrasadas,
    abertas,
  };
}

export { mesDe, diaDe };
