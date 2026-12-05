-- 19 · Endurecimento de segurança das NF-e de entrada (revisão de 04/12/2026)
-- 1) anon e authenticated perdem TRUNCATE, INSERT, UPDATE e DELETE nas tabelas nfe_*.
--    O RLS não bloqueia TRUNCATE, e a gravação já é feita só por funções e pela Edge Function (chave de serviço).
--    Mantém SELECT (o RLS filtra pela tela) e DELETE só em nfe_produto_vinculo (tem política de exclusão).
-- 2) search_path fixo na função de dígitos (aviso do verificador do Supabase).
-- 3) Download do XML passa por fn_nfe_baixar_xml, que confere a tela e grava quem baixou na auditoria.
--    O SELECT direto em nfe_xml continua aberto até o front novo subir; o sql/20 fecha isso depois.

do $$
declare t text;
begin
  foreach t in array array['nfe_config','nfe_recebidas','nfe_xml','nfe_eventos','nfe_consultas','nfe_produto_vinculo'] loop
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
  execute 'grant delete on public.nfe_produto_vinculo to authenticated';
end $$;

alter function public._fn_nfe_so_digitos(text) set search_path = public;

create or replace function public.fn_nfe_baixar_xml(p_chave text) returns text
language plpgsql security definer set search_path = public as $$
declare v_xml text;
begin
  if not public.fn_sessao_ok() or not public.fn_acessa_tela('notas_entrada') then raise exception 'Sem permissão.'; end if;
  if coalesce(p_chave,'') !~ '^\d{44}$' then raise exception 'Chave inválida.'; end if;
  select x.xml into v_xml from public.nfe_xml x where x.chave = p_chave;
  if v_xml is null then raise exception 'O XML desta nota ainda não está no sistema.'; end if;
  insert into public.auditoria (usuario, tabela, operacao, registro, antes, depois)
  values (coalesce(nullif(lower(auth.jwt() ->> 'email'),''), current_user), 'nfe_xml', 'LEITURA', p_chave, null, null);
  return v_xml;
end $$;

revoke execute on function public.fn_nfe_baixar_xml(text) from public, anon;
grant execute on function public.fn_nfe_baixar_xml(text) to authenticated;
