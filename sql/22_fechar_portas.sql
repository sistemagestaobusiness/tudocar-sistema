-- 22 · Fecha portas abertas no banco (revisão de 05/12/2026)
-- 1) Nenhum papel da API (anon ou usuário logado) pode apagar tabela inteira (TRUNCATE),
--    referenciar (REFERENCES) ou criar gatilho (TRIGGER). O RLS não bloqueia isso; é permissão de tabela.
-- 2) Log de auditoria (auditoria) e log de acessos (acessos_log) são só para gravar pelo sistema:
--    usuário logado não pode alterar nem apagar. A tela só lê (verificado no app/js/telas/sistema.js).
-- 3) Tabelas novas do schema public nascem sem essas permissões para anon/authenticated.

do $$
declare r record;
begin
  for r in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind in ('r', 'p') loop
    execute format('revoke truncate, references, trigger on public.%I from anon, authenticated', r.relname);
  end loop;
end $$;

revoke update, delete on public.auditoria from authenticated, anon;
revoke update, delete on public.acessos_log from authenticated, anon;

alter default privileges in schema public revoke truncate, references, trigger on tables from anon, authenticated;

-- 4) Funções SECURITY DEFINER sem uso no app nem em políticas: usuário logado não executa.
--    (Conferido: nenhuma chamada em app/ nem em supabase/. Usadas só internamente, pelo dono.)
revoke execute on function public.fn_importacao_historico(text, integer) from public, anon, authenticated;
revoke execute on function public.fn_importar_registros(text, text, jsonb) from public, anon, authenticated;
revoke execute on function public.fn_lancamento_ratear(uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.fn_cfg(text, text) from public, anon, authenticated;
revoke execute on function public.fn_inss_tabela(numeric, date) from public, anon, authenticated;
revoke execute on function public.fn_irrf_tabela(numeric, numeric, date) from public, anon, authenticated;
revoke execute on function public.fn_tabela_legal(text, date) from public, anon, authenticated;
revoke execute on function public.recalcular_ordem(uuid) from public, anon, authenticated;
