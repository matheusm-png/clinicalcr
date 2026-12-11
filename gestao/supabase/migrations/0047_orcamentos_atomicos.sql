-- 0047 — Orçamentos e cobrança sem duplicar nem perder itens (Sprint 5)
--
-- 1) Uma cobrança ativa por orçamento (E2). Dois cliques em "Gerar cobrança"
--    não criam duas cobranças: o banco recusa a segunda.
--
-- 2) salvar_orcamento(cabecalho, itens): grava o orçamento e substitui os itens
--    numa transação. Antes o app apagava os itens e reinseria em duas chamadas:
--    se a inserção falhava, o orçamento ficava sem itens (E-atomicidade).
--    Orçamento aprovado não é editado aqui (E1): o app cria uma nova versão.
--
-- 3) aprovar_orcamento(id, procedimentos): valida o status, insere os
--    procedimentos e marca como aprovado, tudo ou nada. Antes marcava
--    "aprovado" antes de inserir e não checava o erro do insert.
--    Os procedimentos chegam prontos do app (procedimentosDoOrcamento, que
--    aplica o desconto e separa por dente), para a regra continuar em um lugar só.
--
-- SECURITY INVOKER: valem as políticas de RLS de quem chama.

create unique index if not exists contas_receber_um_orcamento_ativo
  on public.contas_receber (orcamento_id)
  where orcamento_id is not null and status <> 'cancelada';

create or replace function public.salvar_orcamento(p_cabecalho jsonb, p_itens jsonb)
returns bigint
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_id bigint := nullif(p_cabecalho->>'id', '')::bigint;
  v_status text;
begin
  if v_id is null then
    insert into orcamentos (paciente_id, status, desconto, total, observacoes)
    values (
      (p_cabecalho->>'paciente_id')::bigint,
      coalesce(p_cabecalho->>'status', 'rascunho'),
      coalesce((p_cabecalho->>'desconto')::numeric, 0),
      coalesce((p_cabecalho->>'total')::numeric, 0),
      nullif(p_cabecalho->>'observacoes', '')
    )
    returning id into v_id;
  else
    select status into v_status from orcamentos where id = v_id for update;
    if v_status is null then
      raise exception 'Orçamento não encontrado.';
    end if;
    if v_status = 'aprovado' then
      raise exception 'Orçamento aprovado não se edita. Crie uma nova versão.';
    end if;
    update orcamentos set
      paciente_id = (p_cabecalho->>'paciente_id')::bigint,
      status      = coalesce(p_cabecalho->>'status', status),
      desconto    = coalesce((p_cabecalho->>'desconto')::numeric, desconto),
      total       = coalesce((p_cabecalho->>'total')::numeric, total),
      observacoes = nullif(p_cabecalho->>'observacoes', '')
    where id = v_id;
  end if;

  delete from orcamento_itens where orcamento_id = v_id;
  insert into orcamento_itens (orcamento_id, catalogo_id, descricao, dente, quantidade, valor_unitario)
  select v_id, x.catalogo_id, x.descricao, nullif(x.dente, ''), coalesce(x.quantidade, 1), x.valor_unitario
    from jsonb_to_recordset(coalesce(p_itens, '[]'::jsonb))
      as x(catalogo_id bigint, descricao text, dente text, quantidade int, valor_unitario numeric);

  return v_id;
end;
$$;

create or replace function public.aprovar_orcamento(p_id bigint, p_procedimentos jsonb)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_status text;
begin
  select status into v_status from orcamentos where id = p_id for update;
  if v_status is null then
    raise exception 'Orçamento não encontrado.';
  end if;
  if v_status = 'aprovado' then
    raise exception 'Este orçamento já foi aprovado.';
  end if;

  insert into procedimentos (paciente_id, procedimento, status, profissional_id, orcamento_id, dente, custo)
  select x.paciente_id, x.procedimento, x.status, x.profissional_id, x.orcamento_id, nullif(x.dente, ''), x.custo
    from jsonb_to_recordset(coalesce(p_procedimentos, '[]'::jsonb))
      as x(paciente_id bigint, procedimento text, status text, profissional_id bigint,
           orcamento_id bigint, dente text, custo numeric);

  update orcamentos set status = 'aprovado', aprovado_em = now() where id = p_id;
end;
$$;
