-- 0048 — Sublocação, parte 1: parceiros com preço e telefone, check-in/check-out
--
-- • profissionais (tipo 'sublocatario'): telefone e tabela de preço própria
--   (hora, turno, diária) para sugerir o valor no check-out.
-- • agendamentos (status 'sublocacao'): checkin_em / checkout_em (horário real
--   de uso) e sublocacao_valor (valor do uso, sugerido e editado no check-out).
--   A cobrança em si (link, QR, pago, caixa) vem na parte 2 (0049).

alter table public.profissionais
  add column if not exists telefone text,
  add column if not exists preco_hora numeric(10,2),
  add column if not exists preco_turno numeric(10,2),
  add column if not exists preco_diaria numeric(10,2);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profissionais_precos_chk') then
    alter table public.profissionais
      add constraint profissionais_precos_chk check (
        coalesce(preco_hora, 0) >= 0 and coalesce(preco_turno, 0) >= 0 and coalesce(preco_diaria, 0) >= 0
      );
  end if;
end $$;

alter table public.agendamentos
  add column if not exists checkin_em timestamptz,
  add column if not exists checkout_em timestamptz,
  add column if not exists sublocacao_valor numeric(10,2);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'agendamentos_checkout_chk') then
    alter table public.agendamentos
      add constraint agendamentos_checkout_chk check (
        checkout_em is null or (checkin_em is not null and checkout_em >= checkin_em)
      );
  end if;
  if not exists (select 1 from pg_constraint where conname = 'agendamentos_sublocacao_valor_chk') then
    alter table public.agendamentos
      add constraint agendamentos_sublocacao_valor_chk check (sublocacao_valor is null or sublocacao_valor >= 0);
  end if;
end $$;
