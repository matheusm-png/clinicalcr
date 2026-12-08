-- 0046 — Custo unitário no estoque (patrimônio em produtos)
-- Quanto a clínica tem parado em produtos = Σ quantidade × custo unitário.
-- Nulo = custo ainda não informado (o card avisa quantos itens estão sem custo).
alter table public.itens_estoque
  add column if not exists custo_unitario numeric(12,2);
