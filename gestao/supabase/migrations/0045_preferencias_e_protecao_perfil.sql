-- 0045 — Preferências por usuário + proteção do perfil
--
-- 1) PREFERÊNCIAS: cada usuário liga/desliga as suas (ex.: resumo ao abrir o
--    sistema). Ficam no próprio perfil, em `preferencias` (json).
--
-- 2) FALHA DE SEGURANÇA CORRIGIDA: a política de UPDATE de `profiles` deixa cada
--    usuário editar a PRÓPRIA linha inteira — inclusive `papel`, `clinica_id` e
--    `permissoes`. Uma secretária podia, pelo navegador, se promover a admin
--    (ou tirar as próprias restrições de módulo). Agora só administrador altera
--    esses três campos; o usuário comum só mexe em nome e preferências.
--    O servidor (service role, usado pela tela de usuários) não é afetado.

alter table public.profiles
  add column if not exists preferencias jsonb not null default '{}'::jsonb;

create or replace function public.profiles_protege_campos()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- auth.uid() nulo = servidor/migration (service role): liberado.
  if auth.uid() is not null
     and public.papel_atual() is distinct from 'admin'
     and (new.papel is distinct from old.papel
          or new.clinica_id is distinct from old.clinica_id
          or new.permissoes is distinct from old.permissoes) then
    raise exception 'Só o administrador pode alterar papel, clínica ou permissões.'
      using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists trg_profiles_protege_campos on public.profiles;
create trigger trg_profiles_protege_campos
  before update on public.profiles
  for each row execute function public.profiles_protege_campos();
