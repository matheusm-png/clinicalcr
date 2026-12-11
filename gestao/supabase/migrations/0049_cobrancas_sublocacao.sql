-- 0049 — Sublocação, parte 2: cobrança do uso da sala e baixa no caixa
--
-- • cobrancas_sublocacao: uma cobrança por uso (agendamento de sublocação).
--   status aberta | paga | cancelada. Link InfinitePay com order_nsu "sub-<id>"
--   (o webhook reconhece o prefixo e dá baixa aqui, não em parcelas).
-- • Só pode haver UMA cobrança não cancelada por agendamento.
-- • Cobrança paga → lança a receita no caixa (transacoes_financeiras,
--   categoria "Sublocação"), ligada à cobrança. Volta a aberta/cancelada →
--   apaga a linha. Mesmo padrão do gatilho de parcelas (0038): o caixa é a
--   fonte única do dinheiro e nada é somado por fora.
--   SECURITY DEFINER: a secretária marca como pago sem enxergar o caixa.

create table if not exists public.cobrancas_sublocacao (
  id               bigint generated always as identity primary key,
  clinica_id       bigint references public.clinicas(id) default public.clinica_atual(),
  agendamento_id   bigint references public.agendamentos(id) on delete set null,
  profissional_id  bigint references public.profissionais(id) on delete set null,
  descricao        text not null default 'Sublocação',
  valor            numeric(10,2) not null check (valor >= 0),
  status           text not null default 'aberta' check (status in ('aberta', 'paga', 'cancelada')),
  pagto_link       text,
  pagto_order_nsu  text unique,
  pagto_slug       text,
  transacao_id     text,
  pago_em          date,
  forma_pagamento  text,
  created_at       timestamptz not null default now(),
  check (status <> 'paga' or pago_em is not null)
);

create unique index if not exists uq_cobranca_sub_agendamento_ativa
  on public.cobrancas_sublocacao (agendamento_id)
  where agendamento_id is not null and status <> 'cancelada';

create index if not exists idx_cobranca_sub_profissional on public.cobrancas_sublocacao (profissional_id);

alter table public.cobrancas_sublocacao enable row level security;

drop policy if exists cobrancas_sub_select on public.cobrancas_sublocacao;
create policy cobrancas_sub_select on public.cobrancas_sublocacao
  for select using (clinica_id = clinica_atual());
drop policy if exists cobrancas_sub_insert on public.cobrancas_sublocacao;
create policy cobrancas_sub_insert on public.cobrancas_sublocacao
  for insert with check (clinica_id = clinica_atual());
drop policy if exists cobrancas_sub_update on public.cobrancas_sublocacao;
create policy cobrancas_sub_update on public.cobrancas_sublocacao
  for update using (clinica_id = clinica_atual()) with check (clinica_id = clinica_atual());
drop policy if exists cobrancas_sub_delete on public.cobrancas_sublocacao;
create policy cobrancas_sub_delete on public.cobrancas_sublocacao
  for delete using (clinica_id = clinica_atual() and papel_atual() = any (array['admin'::papel, 'dentista'::papel]));

alter table public.transacoes_financeiras
  add column if not exists cobranca_sublocacao_id bigint references public.cobrancas_sublocacao(id) on delete cascade;

create unique index if not exists uq_transacoes_cobranca_sub
  on public.transacoes_financeiras (cobranca_sublocacao_id);

create or replace function public.cobranca_sub_gera_caixa()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_desc text;
begin
  if new.status = 'paga' and new.pago_em is not null then
    select 'Sublocação — ' || coalesce(nullif(trim(p.nome), ''), 'Parceiro')
           || coalesce(' · ' || nullif(trim(m.nome), ''), '')
           || coalesce(' · ' || to_char(a.data, 'DD/MM'), '')
      into v_desc
      from (select 1) x
      left join profissionais p on p.id = new.profissional_id
      left join agendamentos a on a.id = new.agendamento_id
      left join marcadores m on m.id = a.marcador_id;

    insert into transacoes_financeiras
      (clinica_id, tipo, descricao, valor, categoria, data, status, forma_pagamento, cobranca_sublocacao_id)
    values
      (new.clinica_id, 'receita', left(coalesce(v_desc, 'Sublocação'), 240), new.valor,
       'Sublocação', new.pago_em, 'pago', new.forma_pagamento, new.id)
    on conflict (cobranca_sublocacao_id) do update
      set valor = excluded.valor,
          data = excluded.data,
          forma_pagamento = excluded.forma_pagamento,
          descricao = excluded.descricao,
          status = 'pago';
  elsif tg_op = 'UPDATE' then
    delete from transacoes_financeiras where cobranca_sublocacao_id = new.id;
  end if;
  return new;
end $$;

drop trigger if exists trg_cobranca_sub_gera_caixa on public.cobrancas_sublocacao;
create trigger trg_cobranca_sub_gera_caixa
  after insert or update of status, pago_em, valor, forma_pagamento on public.cobrancas_sublocacao
  for each row execute function public.cobranca_sub_gera_caixa();
