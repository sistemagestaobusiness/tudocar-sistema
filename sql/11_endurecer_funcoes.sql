-- 11 · Endurecimento apontado pelo Security Advisor do Supabase (04/12/2026)
-- 1) Funções de gatilho (trigger) não podem ser chamadas pela API por ninguém.
--    Os gatilhos continuam disparando normalmente: o Postgres não exige EXECUTE para isso.
-- 2) search_path fixo nas duas funções que ainda não tinham.
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as assinatura
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prorettype = 'trigger'::regtype
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.assinatura);
  end loop;
end $$;

alter function public.fn_auditoria_imutavel() set search_path = public;
alter function public.trg_estoque_imutavel() set search_path = public;

-- Novas funções criadas depois disto também não ficam abertas para visitantes sem login
alter default privileges in schema public revoke execute on functions from public, anon;
