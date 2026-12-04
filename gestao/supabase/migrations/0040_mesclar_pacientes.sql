-- 0040 — Mesclar pacientes duplicados + proteger o histórico financeiro
--
-- 1) mesclar_pacientes(manter, remover)
--    Mesmo paciente cadastrado duas vezes (ficha digitada duas vezes, agenda
--    antes do cadastro…): passa TUDO do `remover` para o `manter` (procedimentos,
--    anamneses, evoluções, anexos, documentos, orçamentos, cobranças, próteses,
--    links e consultas), completa os campos vazios do `manter` com os dados do
--    `remover` e apaga o duplicado. Tudo numa transação: ou mescla inteiro ou nada.
--    SECURITY INVOKER: valem as políticas de RLS de quem chama (só a própria
--    clínica; apagar paciente continua restrito a admin/dentista).
--
-- 2) Excluir paciente com cobrança apagava em cascata cobranças → parcelas →
--    linhas do caixa (dinheiro sumia do Financeiro). Agora o banco recusa:
--    paciente com histórico financeiro se inativa, não se exclui.

create or replace function public.mesclar_pacientes(p_manter bigint, p_remover bigint)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  r pacientes%rowtype;
  v_clinica bigint;
begin
  if p_manter is null or p_remover is null or p_manter = p_remover then
    raise exception 'Escolha dois pacientes diferentes.';
  end if;

  select clinica_id into v_clinica from pacientes where id = p_manter;
  select * into r from pacientes where id = p_remover;
  if v_clinica is null or r.id is null or r.clinica_id is distinct from v_clinica then
    raise exception 'Paciente não encontrado.';
  end if;

  update procedimentos   set paciente_id = p_manter where paciente_id = p_remover;
  update anamneses       set paciente_id = p_manter where paciente_id = p_remover;
  update evolucoes       set paciente_id = p_manter where paciente_id = p_remover;
  update anexos          set paciente_id = p_manter where paciente_id = p_remover;
  update documentos      set paciente_id = p_manter where paciente_id = p_remover;
  update orcamentos      set paciente_id = p_manter where paciente_id = p_remover;
  update contas_receber  set paciente_id = p_manter where paciente_id = p_remover;
  update proteses        set paciente_id = p_manter where paciente_id = p_remover;
  update links_paciente  set paciente_id = p_manter where paciente_id = p_remover;
  update agendamentos    set paciente_id = p_manter where paciente_id = p_remover;

  -- Apaga o duplicado ANTES de completar o que fica (o nº do prontuário é único).
  delete from pacientes where id = p_remover;

  update pacientes m set
    nascimento         = coalesce(m.nascimento, r.nascimento),
    cpf                = coalesce(nullif(m.cpf, ''), r.cpf),
    tel                = coalesce(nullif(m.tel, ''), r.tel),
    sexo               = coalesce(nullif(m.sexo, ''), r.sexo),
    estado_civil       = coalesce(nullif(m.estado_civil, ''), r.estado_civil),
    rg                 = coalesce(nullif(m.rg, ''), r.rg),
    orgao_emissor      = coalesce(nullif(m.orgao_emissor, ''), r.orgao_emissor),
    email              = coalesce(nullif(m.email, ''), r.email),
    contato_emergencia = coalesce(nullif(m.contato_emergencia, ''), r.contato_emergencia),
    tel_emergencia     = coalesce(nullif(m.tel_emergencia, ''), r.tel_emergencia),
    cep                = coalesce(nullif(m.cep, ''), r.cep),
    endereco           = coalesce(nullif(m.endereco, ''), r.endereco),
    numero             = coalesce(nullif(m.numero, ''), r.numero),
    complemento        = coalesce(nullif(m.complemento, ''), r.complemento),
    bairro             = coalesce(nullif(m.bairro, ''), r.bairro),
    cidade             = coalesce(nullif(m.cidade, ''), r.cidade),
    uf                 = coalesce(nullif(m.uf, ''), r.uf),
    proxima_revisao    = coalesce(m.proxima_revisao, r.proxima_revisao),
    prontuario         = coalesce(m.prontuario, r.prontuario),
    consentimento_lgpd        = m.consentimento_lgpd or coalesce(r.consentimento_lgpd, false),
    consentimento_lgpd_em     = coalesce(m.consentimento_lgpd_em, r.consentimento_lgpd_em),
    consentimento_lgpd_versao = coalesce(m.consentimento_lgpd_versao, r.consentimento_lgpd_versao),
    consentimento_whatsapp    = m.consentimento_whatsapp or coalesce(r.consentimento_whatsapp, false),
    autoriza_imagem    = coalesce(m.autoriza_imagem, r.autoriza_imagem),
    autoriza_imagem_em = coalesce(m.autoriza_imagem_em, r.autoriza_imagem_em),
    created_at         = least(m.created_at, r.created_at)
  where m.id = p_manter;
end $$;

grant execute on function public.mesclar_pacientes(bigint, bigint) to authenticated;

-- Excluir paciente com cobrança: o banco recusa (antes apagava o dinheiro junto).
alter table public.contas_receber drop constraint if exists contas_receber_paciente_id_fkey;
alter table public.contas_receber
  add constraint contas_receber_paciente_id_fkey
  foreign key (paciente_id) references public.pacientes(id) on delete restrict;
