-- 0042 — Conciliação: lançamento do caixa (planilha) ↔ pagamento da ficha
--
-- Em 2026 o mesmo pagamento aparece duas vezes: na planilha "MOVIMENTO DE
-- CAIXA" (importada no caixa) e na ficha do paciente (parcela paga). Para não
-- somar duas vezes — e para achar o que está numa e falta na outra — a linha
-- do caixa passa a poder apontar para a parcela que ela representa.
--
-- É uma coluna SEPARADA de `parcela_id`: aquela é da linha que o próprio app
-- cria ao dar baixa (gatilho da 0038, que apaga/recria a linha). A linha da
-- planilha é registro histórico e nunca é apagada por mexerem na parcela.

alter table public.transacoes_financeiras
  add column if not exists parcela_conciliada_id bigint references public.parcelas(id) on delete set null;

create unique index if not exists uq_transacoes_parcela_conciliada
  on public.transacoes_financeiras(parcela_conciliada_id)
  where parcela_conciliada_id is not null;
