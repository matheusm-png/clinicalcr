import { createClient, isSupabaseConfigured } from "./supabase/client";
import { hojeISO } from "./datas";
import { DIAS_ALERTA_VALIDADE, situacaoValidade } from "./estoque/visa";

// ─── Resumo do dia (pop-up ao abrir o sistema) ───────────────
// Busca só o que o resumo mostra (nada de baixar tabelas inteiras) e cada bloco
// é independente: se um falhar, os outros continuam aparecendo.
export type BlocoResumo = {
  chave: string;
  titulo: string;
  href: string;
  cor: string;
  itens: { texto: string; sub?: string }[];
  total: number; // pode ser maior que itens.length (a lista é cortada)
};

const MAX_ITENS = 6;
const brl = (v: number) => "R$ " + (v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2 });
const dataBR = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
const hhmm = (h: number, m: number) => `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;

type Opcoes = { veCaixa: boolean };

export async function carregarResumo({ veCaixa }: Opcoes): Promise<BlocoResumo[]> {
  if (!isSupabaseConfigured()) return [];
  const sb = createClient();
  const hoje = hojeISO();
  const blocos: BlocoResumo[] = [];
  const tenta = async (fn: () => Promise<BlocoResumo | null>) => {
    try {
      const b = await fn();
      if (b && b.total > 0) blocos.push(b);
    } catch (e) {
      console.warn("[resumo] bloco falhou:", e);
    }
  };

  // Consultas de hoje
  await tenta(async () => {
    const { data, error } = await sb
      .from("agendamentos")
      .select("hora, min, paciente, proc, status")
      .eq("data", hoje)
      .eq("cancelado", false)
      .in("status", ["confirmado", "pendente"])
      .order("hora")
      .order("min");
    if (error) throw error;
    const l = data ?? [];
    return {
      chave: "consultas", titulo: "Consultas de hoje", href: "/admin/agenda", cor: "var(--primary)", total: l.length,
      itens: l.slice(0, MAX_ITENS).map((a) => ({
        texto: `${hhmm(a.hora, a.min)} · ${a.paciente}`,
        sub: `${a.proc || "Consulta"}${a.status === "pendente" ? " · a confirmar" : ""}`,
      })),
    };
  });

  // Solicitações de agendamento online pendentes
  await tenta(async () => {
    const { count, error } = await sb.from("solicitacoes_agendamento").select("id", { count: "exact", head: true }).eq("status", "pendente");
    if (error) throw error;
    return { chave: "solicitacoes", titulo: "Pedidos de horário online", href: "/admin/solicitacoes", cor: "#0ea5e9", total: count ?? 0, itens: [{ texto: `${count} aguardando resposta` }] };
  });

  // Parcelas de paciente em atraso (A Receber é liberado à secretária)
  await tenta(async () => {
    const { data, error } = await sb
      .from("parcelas")
      .select("valor, vencimento, contas_receber!inner(status, pacientes(nome))")
      .eq("pago", false)
      .lt("vencimento", hoje)
      .neq("contas_receber.status", "cancelada")
      .order("vencimento")
      .limit(500);
    if (error) throw error;
    const l = data ?? [];
    const soma = l.reduce((s, p) => s + Number(p.valor), 0);
    return {
      chave: "atrasadas", titulo: "Pagamentos de pacientes em atraso", href: "/admin/receber", cor: "var(--danger)", total: l.length,
      itens: [
        { texto: `${l.length} parcela(s) · ${brl(soma)}` },
        ...l.slice(0, MAX_ITENS - 1).map((p) => {
          const c = p.contas_receber as unknown as { pacientes?: { nome?: string } | null } | null;
          return { texto: c?.pacientes?.nome || "Paciente", sub: `${brl(Number(p.valor))} · venceu em ${dataBR(p.vencimento)}` };
        }),
      ],
    };
  });

  // Despesas vencidas (caixa: a secretária não vê)
  if (veCaixa) {
    await tenta(async () => {
      const { data, error } = await sb
        .from("transacoes_financeiras")
        .select("descricao, valor, data")
        .eq("tipo", "despesa")
        .eq("status", "pendente")
        .lt("data", hoje)
        .order("data")
        .limit(200);
      if (error) throw error;
      const l = data ?? [];
      const soma = l.reduce((s, t) => s + Number(t.valor), 0);
      return {
        chave: "despesas", titulo: "Contas a pagar vencidas", href: "/admin/financeiro", cor: "var(--danger)", total: l.length,
        itens: [
          { texto: `${l.length} conta(s) · ${brl(soma)}` },
          ...l.slice(0, MAX_ITENS - 1).map((t) => ({ texto: t.descricao, sub: `${brl(Number(t.valor))} · venceu em ${dataBR(t.data)}` })),
        ],
      };
    });
  }

  // Retornos vencidos ou de hoje
  await tenta(async () => {
    const { data, error } = await sb
      .from("pacientes")
      .select("nome, proxima_revisao")
      .is("excluido_em", null)
      .lte("proxima_revisao", hoje)
      .order("proxima_revisao")
      .limit(200);
    if (error) throw error;
    const l = data ?? [];
    return {
      chave: "retornos", titulo: "Retornos para marcar", href: "/admin/retornos", cor: "#0ea5e9", total: l.length,
      itens: l.slice(0, MAX_ITENS).map((p) => ({ texto: p.nome, sub: p.proxima_revisao === hoje ? "retorno hoje" : `venceu em ${dataBR(p.proxima_revisao)}` })),
    };
  });

  // Aniversariantes de hoje
  await tenta(async () => {
    const { data, error } = await sb.from("pacientes").select("nome, nascimento").is("excluido_em", null).not("nascimento", "is", null).limit(5000);
    if (error) throw error;
    const mmdd = hoje.slice(5);
    const l = (data ?? []).filter((p) => String(p.nascimento).slice(5) === mmdd);
    return {
      chave: "aniversarios", titulo: "Aniversariantes de hoje", href: "/admin/relacionamento", cor: "#DB2777", total: l.length,
      itens: l.slice(0, MAX_ITENS).map((p) => ({ texto: p.nome, sub: `${Number(hoje.slice(0, 4)) - Number(String(p.nascimento).slice(0, 4))} anos` })),
    };
  });

  // Próteses atrasadas
  await tenta(async () => {
    const { data, error } = await sb
      .from("proteses")
      .select("tipo, previsao_retorno, pacientes(nome)")
      .in("status", ["solicitada", "laboratorio"])
      .lt("previsao_retorno", hoje)
      .limit(100);
    if (error) throw error;
    const l = data ?? [];
    return {
      chave: "proteses", titulo: "Próteses atrasadas", href: "/admin/proteses", cor: "#ea580c", total: l.length,
      itens: l.slice(0, MAX_ITENS).map((p) => ({
        texto: `${p.tipo} · ${(p.pacientes as unknown as { nome?: string } | null)?.nome || "Paciente"}`,
        sub: `previsto para ${dataBR(p.previsao_retorno)}`,
      })),
    };
  });

  // Estoque: acabando ou vencendo
  await tenta(async () => {
    const { data, error } = await sb.from("itens_estoque").select("nome, quantidade, minimo, data_validade").limit(2000);
    if (error) throw error;
    const l: { texto: string; sub: string }[] = [];
    (data ?? []).forEach((i) => {
      const val = situacaoValidade(i.data_validade ?? undefined, DIAS_ALERTA_VALIDADE);
      const motivos: string[] = [];
      if (i.quantidade <= i.minimo) motivos.push(i.quantidade <= 0 ? "em falta" : `só ${i.quantidade} (mín. ${i.minimo})`);
      if (val.key === "vencido") motivos.push("VENCIDO");
      else if (val.key === "vence-breve") motivos.push(val.label.toLowerCase());
      if (motivos.length) l.push({ texto: i.nome, sub: motivos.join(" · ") });
    });
    return { chave: "estoque", titulo: "Estoque pedindo atenção", href: "/admin/estoque", cor: "var(--danger)", total: l.length, itens: l.slice(0, MAX_ITENS) };
  });

  return blocos;
}

