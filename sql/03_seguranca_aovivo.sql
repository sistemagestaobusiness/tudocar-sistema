-- TUDOCAR - 03 PERMISSOES, RLS E TEMPO REAL

-- ===== Grants =====
revoke all on all tables in schema public from anon;
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant usage, select on sequences to authenticated;

revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;

-- ===== RLS =====
do $$
declare t text;
begin
  foreach t in array array['profiles','funcionarios','funcionarios_pagamento','clientes','veiculos','fornecedores',
    'produtos','servicos','ordens','ordem_itens','estoque_movimentos','folhas','folha_itens','comissoes','contas','faixas_impostos']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I replica identity full', t);
  end loop;
end $$;

-- profiles
drop policy if exists profiles_sel on public.profiles;
create policy profiles_sel on public.profiles for select to authenticated using (id = auth.uid() or public.is_ativo());
drop policy if exists profiles_upd on public.profiles;
create policy profiles_upd on public.profiles for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists profiles_del on public.profiles;
create policy profiles_del on public.profiles for delete to authenticated using (public.is_admin() and id <> auth.uid());

-- Tabelas operacionais: qualquer usuario ativo le e grava; exclusao so gestor (exceto itens)
do $$
declare t text;
begin
  foreach t in array array['clientes','veiculos','fornecedores','produtos','servicos','ordens','ordem_itens','estoque_movimentos'] loop
    execute format('drop policy if exists %1$s_sel on public.%1$I', t);
    execute format('create policy %1$s_sel on public.%1$I for select to authenticated using (public.is_ativo())', t);
    execute format('drop policy if exists %1$s_ins on public.%1$I', t);
    execute format('create policy %1$s_ins on public.%1$I for insert to authenticated with check (public.is_ativo())', t);
    execute format('drop policy if exists %1$s_upd on public.%1$I', t);
    execute format('create policy %1$s_upd on public.%1$I for update to authenticated using (public.is_ativo()) with check (public.is_ativo())', t);
    execute format('drop policy if exists %1$s_del on public.%1$I', t);
    if t in ('ordem_itens','veiculos') then
      execute format('create policy %1$s_del on public.%1$I for delete to authenticated using (public.is_ativo())', t);
    else
      execute format('create policy %1$s_del on public.%1$I for delete to authenticated using (public.is_gestor())', t);
    end if;
  end loop;
end $$;

-- funcionarios: todos leem, gestor grava
drop policy if exists funcionarios_sel on public.funcionarios;
create policy funcionarios_sel on public.funcionarios for select to authenticated using (public.is_ativo());
drop policy if exists funcionarios_all on public.funcionarios;
create policy funcionarios_all on public.funcionarios for all to authenticated using (public.is_gestor()) with check (public.is_gestor());

-- Tabelas restritas a gestores (salarios, folha, comissoes, financeiro)
do $$
declare t text;
begin
  foreach t in array array['funcionarios_pagamento','folhas','folha_itens','comissoes','contas','faixas_impostos'] loop
    execute format('drop policy if exists %1$s_gestor on public.%1$I', t);
    execute format('create policy %1$s_gestor on public.%1$I for all to authenticated using (public.is_gestor()) with check (public.is_gestor())', t);
  end loop;
end $$;

-- ===== Tempo real =====
do $$
declare t text;
begin
  foreach t in array array['profiles','funcionarios','funcionarios_pagamento','clientes','veiculos','fornecedores',
    'produtos','servicos','ordens','ordem_itens','estoque_movimentos','folhas','folha_itens','comissoes','contas','faixas_impostos']
  loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

select 'ok' as resultado,
  (select count(*) from pg_publication_tables where pubname='supabase_realtime' and schemaname='public') as tabelas_ao_vivo;
