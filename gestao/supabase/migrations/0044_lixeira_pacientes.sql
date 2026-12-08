-- 0044 — Lixeira de pacientes (30 dias)
--
-- Excluir paciente apagava tudo na hora (procedimentos, anamneses, evoluções,
-- anexos…) sem volta. Agora "excluir" só marca `excluido_em`: o paciente some
-- das listas, mas nada é apagado e dá para restaurar. Depois de 30 dias, a
-- rotina diária (cron) apaga de vez — menos quem tem cobrança/pagamento
-- registrado, que nunca é apagado (o dinheiro sumiria do caixa; ver 0040).

alter table public.pacientes
  add column if not exists excluido_em  timestamptz,
  add column if not exists excluido_por text;

create index if not exists idx_pacientes_excluidos
  on public.pacientes (excluido_em) where excluido_em is not null;

-- Apaga de vez os que estão na lixeira há mais de `p_dias` dias e não têm
-- cobrança. Devolve quantos foram apagados. Chamada pelo cron diário.
create or replace function public.limpar_lixeira_pacientes(p_dias integer default 30)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare n integer;
begin
  with apagados as (
    delete from pacientes p
     where p.excluido_em is not null
       and p.excluido_em < now() - make_interval(days => p_dias)
       and not exists (select 1 from contas_receber c where c.paciente_id = p.id)
    returning 1
  )
  select count(*) into n from apagados;
  return n;
end $$;

-- Só o servidor (service role) roda a limpeza, nunca o navegador.
revoke all on function public.limpar_lixeira_pacientes(integer) from public, anon, authenticated;
grant execute on function public.limpar_lixeira_pacientes(integer) to service_role;
