-- 0050 — Desfazer o pagamento de uma parcela solta a conciliação no banco
--
-- Antes o app soltava a linha da planilha conciliada (transacoes_financeiras.
-- parcela_conciliada_id) numa segunda chamada, sem checar o resultado. Para a
-- secretária o RLS do caixa barra o update SEM erro (0 linhas): a linha ficava
-- presa a uma parcela que voltou a "em aberto". Agora o próprio banco solta a
-- linha quando a parcela deixa de estar paga (SECURITY DEFINER, como o 0038).

create or replace function public.parcela_desfeita_solta_conciliacao()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.pago and not new.pago then
    update transacoes_financeiras set parcela_conciliada_id = null where parcela_conciliada_id = new.id;
  end if;
  return new;
end $$;

drop trigger if exists trg_parcela_desfeita_solta_conciliacao on public.parcelas;
create trigger trg_parcela_desfeita_solta_conciliacao
  after update of pago on public.parcelas
  for each row execute function public.parcela_desfeita_solta_conciliacao();
