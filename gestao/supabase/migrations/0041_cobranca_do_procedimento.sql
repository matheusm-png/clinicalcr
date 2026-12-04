-- 0041 — Ligar a cobrança ao procedimento que a gerou
--
-- Procedimento marcado como pago (prontuário / Importar Ficha) gera uma cobrança
-- quitada, mas nada ligava uma à outra. Resultado: mudar o valor, desmarcar o
-- pago ou excluir o procedimento deixava a cobrança (e a linha do caixa) para
-- trás, e o app usava um "chute" para decidir se gerava cobrança ou não.
--
-- • contas_receber.procedimento_id: a cobrança que nasceu deste procedimento.
--   Excluir o procedimento sem levar a cobrança é decisão da tela (ela pergunta);
--   no banco fica "set null" para nunca apagar dinheiro por cascata.
-- • procedimentos.orcamento_id: procedimento gerado por orçamento aprovado. Esse
--   é cobrado pelas parcelas do orçamento — marcar "pago" nele não gera outra
--   cobrança.
--
-- Backfill: liga as cobranças quitadas já existentes ao procedimento pago do
-- mesmo paciente, com o mesmo valor e a mesma descrição (formato gravado pelo
-- prontuário "Proc - uni. 16" ou pelo Importar Ficha "Proc"). Uma para uma.

alter table public.contas_receber
  add column if not exists procedimento_id bigint references public.procedimentos(id) on delete set null;
create unique index if not exists uq_contas_procedimento
  on public.contas_receber(procedimento_id) where procedimento_id is not null;

alter table public.procedimentos
  add column if not exists orcamento_id bigint references public.orcamentos(id) on delete set null;

with cand as (
  select c.id as conta_id, p.id as proc_id,
         row_number() over (partition by c.id order by p.id) as rc,
         row_number() over (partition by p.id order by c.id) as rp
    from contas_receber c
    join procedimentos p
      on p.paciente_id = c.paciente_id
     and p.pago
     and p.custo = c.valor_total
     and (c.descricao = p.procedimento
          or c.descricao = p.procedimento || ' - uni. ' || p.dente)
   where c.procedimento_id is null
     and c.orcamento_id is null
)
update contas_receber c
   set procedimento_id = cand.proc_id
  from cand
 where cand.conta_id = c.id and cand.rc = 1 and cand.rp = 1;
