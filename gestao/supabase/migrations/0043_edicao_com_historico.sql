-- 0043 — Poder corrigir sem perder o rastro
--
-- 1) EVOLUÇÃO CLÍNICA editável com histórico
--    Antes só dava para apagar e escrever de novo. Agora pode editar, e o banco
--    guarda sozinho a versão anterior (texto, autor e quando) em `historico` —
--    prontuário é documento: corrigir não pode apagar o que estava escrito.
--
-- 2) MOVIMENTAÇÕES DO ESTOQUE
--    A tela pedia data e motivo da entrada/saída, mas só gravava a quantidade
--    nova (calculada com o número que a tela tinha carregado: duas pessoas ao
--    mesmo tempo perdiam uma movimentação). Agora cada movimentação é um registro
--    (data, motivo, quem) e a quantidade muda no banco, de forma atômica.
--    Desfazer = estorna a quantidade e marca a movimentação como desfeita.

-- ── 1) Evoluções ─────────────────────────────────────────────
alter table public.evolucoes
  add column if not exists editado_em  timestamptz,
  add column if not exists editado_por text,
  add column if not exists historico   jsonb not null default '[]'::jsonb;

create or replace function public.evolucao_guarda_historico()
returns trigger language plpgsql as $$
begin
  if new.texto is distinct from old.texto then
    new.historico := coalesce(old.historico, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
      'texto', old.texto,
      'autor', coalesce(old.editado_por, old.autor),
      'em', coalesce(old.editado_em, old.created_at)
    ));
    new.editado_em := now();
  end if;
  return new;
end $$;

drop trigger if exists trg_evolucao_historico on public.evolucoes;
create trigger trg_evolucao_historico
  before update on public.evolucoes
  for each row execute function public.evolucao_guarda_historico();

-- ── 2) Estoque ──────────────────────────────────────────────
create table if not exists public.estoque_movimentos (
  id          bigint generated always as identity primary key,
  clinica_id  bigint references public.clinicas(id) default public.clinica_atual(),
  item_id     bigint not null references public.itens_estoque(id) on delete cascade,
  tipo        text not null check (tipo in ('entrada', 'saida')),
  quantidade  integer not null check (quantidade > 0),
  data        date not null default current_date,
  motivo      text,
  usuario_nome text,
  desfeito    boolean not null default false,
  created_at  timestamptz not null default now()
);
create index if not exists idx_estoque_mov_item on public.estoque_movimentos(item_id, id desc);

alter table public.estoque_movimentos enable row level security;
drop policy if exists "estoque_mov_select" on public.estoque_movimentos;
drop policy if exists "estoque_mov_insert" on public.estoque_movimentos;
drop policy if exists "estoque_mov_update" on public.estoque_movimentos;
create policy "estoque_mov_select" on public.estoque_movimentos
  for select to authenticated using (clinica_id = public.clinica_atual());
create policy "estoque_mov_insert" on public.estoque_movimentos
  for insert to authenticated with check (clinica_id = public.clinica_atual());
create policy "estoque_mov_update" on public.estoque_movimentos
  for update to authenticated
  using (clinica_id = public.clinica_atual()) with check (clinica_id = public.clinica_atual());

-- Registra a movimentação e ajusta a quantidade numa transação só.
create or replace function public.movimentar_estoque(
  p_item bigint, p_tipo text, p_qtd integer, p_data date, p_motivo text, p_usuario text
) returns integer
language plpgsql security invoker set search_path = public as $$
declare v_qtd integer;
begin
  if p_qtd is null or p_qtd <= 0 then raise exception 'Quantidade inválida.'; end if;
  select quantidade into v_qtd from itens_estoque where id = p_item for update;
  if v_qtd is null then raise exception 'Item não encontrado.'; end if;
  if p_tipo = 'saida' and p_qtd > v_qtd then
    raise exception 'Saída maior que o estoque atual (%).', v_qtd;
  end if;
  v_qtd := v_qtd + case when p_tipo = 'entrada' then p_qtd else -p_qtd end;
  update itens_estoque set quantidade = v_qtd where id = p_item;
  insert into estoque_movimentos (item_id, tipo, quantidade, data, motivo, usuario_nome)
  values (p_item, p_tipo, p_qtd, coalesce(p_data, current_date), nullif(trim(p_motivo), ''), p_usuario);
  return v_qtd;
end $$;

-- Desfaz uma movimentação (estorna a quantidade).
create or replace function public.desfazer_movimento_estoque(p_mov bigint)
returns integer
language plpgsql security invoker set search_path = public as $$
declare m estoque_movimentos%rowtype; v_qtd integer;
begin
  select * into m from estoque_movimentos where id = p_mov for update;
  if m.id is null then raise exception 'Movimentação não encontrada.'; end if;
  if m.desfeito then raise exception 'Esta movimentação já foi desfeita.'; end if;
  select quantidade into v_qtd from itens_estoque where id = m.item_id for update;
  v_qtd := v_qtd + case when m.tipo = 'entrada' then -m.quantidade else m.quantidade end;
  if v_qtd < 0 then raise exception 'Desfazer deixaria o estoque negativo.'; end if;
  update itens_estoque set quantidade = v_qtd where id = m.item_id;
  update estoque_movimentos set desfeito = true where id = p_mov;
  return v_qtd;
end $$;

grant execute on function public.movimentar_estoque(bigint, text, integer, date, text, text) to authenticated;
grant execute on function public.desfazer_movimento_estoque(bigint) to authenticated;
