-- TUDOCAR - 07 PERMISSOES POR TELA, SESSAO OBRIGATORIA, AUDITORIA E TEMPO REAL

-- ===== Grants =====
revoke all on all tables in schema public from anon;
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant usage, select on sequences to authenticated;
alter default privileges in schema public revoke execute on functions from public, anon;
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;

-- ===== Gerador de regras =====
create or replace function public._tc_regras(p_tab text, p_sel text, p_ins text, p_upd text, p_del text) returns void
language plpgsql as $$
declare pol record;
begin
  execute format('alter table public.%I enable row level security', p_tab);
  execute format('alter table public.%I replica identity full', p_tab);
  for pol in select policyname from pg_policies where schemaname = 'public' and tablename = p_tab loop
    execute format('drop policy %I on public.%I', pol.policyname, p_tab);
  end loop;
  -- 1) RESTRITIVA: sem sessao valida (login aprovado, sessao unica, rede/horario, inatividade) nao ve nada
  execute format('create policy sessao_obrigatoria on public.%I as restrictive for all to authenticated using (public.fn_sessao_ok()) with check (public.fn_sessao_ok())', p_tab);
  -- 2) PERMISSIVAS por tela (null = ninguem pela API; so pelas funcoes do sistema)
  if p_sel is not null then execute format('create policy ler on public.%I for select to authenticated using (%s)', p_tab, p_sel); end if;
  if p_ins is not null then execute format('create policy incluir on public.%I for insert to authenticated with check (%s)', p_tab, p_ins); end if;
  if p_upd is not null then execute format('create policy alterar on public.%I for update to authenticated using (%s) with check (%s)', p_tab, p_upd, p_upd); end if;
  if p_del is not null then execute format('create policy apagar on public.%I for delete to authenticated using (%s)', p_tab, p_del); end if;
end $$;

-- Acesso / sistema
select public._tc_regras('perfis', 'true', 'public.fn_eh_gestor()', 'public.fn_eh_gestor()', null);
select public._tc_regras('telas', 'true', null, null, null);
select public._tc_regras('perfil_telas', 'true', 'public.fn_eh_gestor()', 'public.fn_eh_gestor()', 'public.fn_eh_gestor()');
select public._tc_regras('usuarios', 'id = auth.uid() or public.fn_acessa_tela(''usuarios'',''funcionarios'',''caixa'')', null, null, null);
select public._tc_regras('usuario_telas_extra', 'usuario_id = auth.uid() or public.fn_acessa_tela(''usuarios'')', 'public.fn_eh_gestor() and usuario_id <> auth.uid()', null, 'public.fn_eh_gestor() and usuario_id <> auth.uid()');
select public._tc_regras('seguranca_config', 'true', null, null, null);
select public._tc_regras('loja_redes', 'public.fn_acessa_tela(''seguranca'')', null, null, 'public.fn_eh_gestor()');
select public._tc_regras('horario_funcionamento', 'true', null, 'public.fn_eh_gestor()', null);
select public._tc_regras('sessao_unica', 'user_id = auth.uid() or public.fn_acessa_tela(''seguranca'')', null, null, 'public.fn_eh_gestor()');
select public._tc_regras('acessos_log', 'public.fn_acessa_tela(''seguranca'')', null, null, null);
select public._tc_regras('auditoria', 'public.fn_acessa_tela(''auditoria'')', null, null, null);
select public._tc_regras('parametros', 'true', null, 'public.fn_eh_gestor()', null);

-- Cadastros
select public._tc_regras('clientes', 'public.fn_acessa_tela(''clientes'',''ordens'',''agenda'',''pdv'',''financeiro'',''marketing'')',
  'public.fn_acessa_tela(''clientes'',''ordens'',''agenda'',''pdv'')', 'public.fn_acessa_tela(''clientes'',''ordens'',''agenda'',''pdv'',''marketing'')', 'public.fn_eh_gestor()');
select public._tc_regras('veiculos', 'public.fn_acessa_tela(''clientes'',''ordens'',''agenda'',''pdv'')',
  'public.fn_acessa_tela(''clientes'',''ordens'',''agenda'',''pdv'')', 'public.fn_acessa_tela(''clientes'',''ordens'',''agenda'',''pdv'')', 'public.fn_acessa_tela(''clientes'')');
select public._tc_regras('fornecedores', 'public.fn_acessa_tela(''fornecedores'',''estoque'',''financeiro'')',
  'public.fn_acessa_tela(''fornecedores'',''financeiro'')', 'public.fn_acessa_tela(''fornecedores'',''financeiro'')', 'public.fn_eh_gestor()');
select public._tc_regras('produtos', 'public.fn_acessa_tela(''produtos'',''estoque'',''ordens'',''pdv'',''agenda'')',
  'public.fn_acessa_tela(''produtos'',''estoque'')', 'public.fn_acessa_tela(''produtos'',''estoque'')', 'public.fn_eh_gestor()');
select public._tc_regras('servicos', 'public.fn_acessa_tela(''servicos'',''ordens'',''agenda'',''pdv'')',
  'public.fn_acessa_tela(''servicos'')', 'public.fn_acessa_tela(''servicos'')', 'public.fn_eh_gestor()');
select public._tc_regras('estoque_movimentos', 'public.fn_acessa_tela(''estoque'',''produtos'')',
  'public.fn_acessa_tela(''estoque'') and ordem_id is null', null, null);

-- Pessoas
select public._tc_regras('funcionarios', 'true', 'public.fn_acessa_tela(''funcionarios'',''folha'')', 'public.fn_acessa_tela(''funcionarios'',''folha'')', 'public.fn_eh_gestor()');
select public._tc_regras('funcionarios_pagamento', 'public.fn_acessa_tela(''folha'')', 'public.fn_acessa_tela(''folha'')', 'public.fn_acessa_tela(''folha'')', 'public.fn_eh_gestor()');
select public._tc_regras('comissoes', 'public.fn_acessa_tela(''comissoes'',''folha'')', null, null, null);
select public._tc_regras('folhas', 'public.fn_acessa_tela(''folha'')', null, null, null);
select public._tc_regras('folha_itens', 'public.fn_acessa_tela(''folha'')', null, 'public.fn_acessa_tela(''folha'')', null);
select public._tc_regras('folha_lancamentos', 'public.fn_acessa_tela(''folha'')', 'public.fn_acessa_tela(''folha'')', 'public.fn_acessa_tela(''folha'')', 'public.fn_acessa_tela(''folha'')');
select public._tc_regras('eventos_folha', 'public.fn_acessa_tela(''folha'')', 'public.fn_eh_gestor()', 'public.fn_eh_gestor()', null);
select public._tc_regras('emprestimos', 'public.fn_acessa_tela(''folha'')', 'public.fn_acessa_tela(''folha'')', null, null);
select public._tc_regras('tabelas_legais', 'public.fn_acessa_tela(''folha'')', 'public.fn_eh_gestor()', 'public.fn_eh_gestor()', null);

-- Operacao
select public._tc_regras('ordens', 'public.fn_acessa_tela(''ordens'',''agenda'',''pdv'',''financeiro'',''caixa'')',
  'public.fn_acessa_tela(''ordens'',''agenda'',''pdv'')', 'public.fn_acessa_tela(''ordens'',''agenda'',''pdv'')', 'public.fn_eh_gestor() and not faturada');
select public._tc_regras('ordem_itens', 'public.fn_acessa_tela(''ordens'',''agenda'',''pdv'',''financeiro'')',
  'public.fn_acessa_tela(''ordens'',''agenda'',''pdv'')', 'public.fn_acessa_tela(''ordens'',''agenda'',''pdv'')', 'public.fn_acessa_tela(''ordens'',''agenda'',''pdv'')');
select public._tc_regras('ordem_pagamentos', 'public.fn_acessa_tela(''ordens'',''agenda'',''pdv'',''financeiro'',''caixa'')',
  'public.fn_acessa_tela(''ordens'',''agenda'',''pdv'')', 'public.fn_acessa_tela(''ordens'',''agenda'',''pdv'')', 'public.fn_acessa_tela(''ordens'',''agenda'',''pdv'')');
select public._tc_regras('caixas', 'operador_id = auth.uid() or public.fn_acessa_tela(''caixa'')', null, null, null);
select public._tc_regras('caixa_movimentos', 'exists (select 1 from public.caixas c where c.id = caixa_id and (c.operador_id = auth.uid() or public.fn_acessa_tela(''caixa'')))', null, null, null);

-- Financeiro
select public._tc_regras('contas_bancarias', 'public.fn_acessa_tela(''financeiro'',''fluxo'',''conciliacao'',''caixa'',''pdv'')',
  'public.fn_acessa_tela(''financeiro'')', 'public.fn_acessa_tela(''financeiro'')', 'public.fn_eh_gestor()');
select public._tc_regras('grupos_financeiros', 'true', 'public.fn_eh_gestor()', 'public.fn_eh_gestor()', null);
select public._tc_regras('categorias_financeiras', 'true', 'public.fn_acessa_tela(''financeiro'')', 'public.fn_acessa_tela(''financeiro'')', null);
select public._tc_regras('formas_pagamento', 'true', 'public.fn_eh_gestor()', 'public.fn_acessa_tela(''financeiro'')', null);
select public._tc_regras('feriados', 'true', 'public.fn_acessa_tela(''financeiro'')', 'public.fn_acessa_tela(''financeiro'')', 'public.fn_acessa_tela(''financeiro'')');
select public._tc_regras('lancamentos', 'public.fn_acessa_tela(''financeiro'',''fluxo'',''conciliacao'',''dre'')',
  'public.fn_acessa_tela(''financeiro'',''conciliacao'')', 'public.fn_acessa_tela(''financeiro'',''conciliacao'')', 'public.fn_acessa_tela(''financeiro'') and status = ''PREVISTO''');
select public._tc_regras('recorrencias', 'public.fn_acessa_tela(''financeiro'',''fluxo'')', 'public.fn_acessa_tela(''financeiro'')', 'public.fn_acessa_tela(''financeiro'')', 'public.fn_acessa_tela(''financeiro'')');
select public._tc_regras('extrato_linhas', 'public.fn_acessa_tela(''conciliacao'')', 'public.fn_acessa_tela(''conciliacao'')', 'public.fn_acessa_tela(''conciliacao'') and lancamento_id is null', 'public.fn_acessa_tela(''conciliacao'') and lancamento_id is null');
select public._tc_regras('estornos', 'public.fn_acessa_tela(''financeiro'',''caixa'')', null, null, null);

-- Marketing
select public._tc_regras('mkt_canais', 'true', 'public.fn_acessa_tela(''marketing'')', 'public.fn_acessa_tela(''marketing'')', null);
select public._tc_regras('mkt_campanhas', 'public.fn_acessa_tela(''marketing'',''indicadores'')', 'public.fn_acessa_tela(''marketing'')', 'public.fn_acessa_tela(''marketing'')', 'public.fn_acessa_tela(''marketing'')');
select public._tc_regras('mkt_diario', 'public.fn_acessa_tela(''marketing'',''indicadores'')', 'public.fn_acessa_tela(''marketing'')', 'public.fn_acessa_tela(''marketing'') and origem = ''manual''', 'public.fn_acessa_tela(''marketing'') and origem = ''manual''');
select public._tc_regras('mkt_integracoes', 'public.fn_acessa_tela(''marketing'')', null, 'public.fn_eh_gestor()', null);
select public._tc_regras('leads', 'public.fn_acessa_tela(''marketing'',''clientes'',''ordens'')', 'public.fn_acessa_tela(''marketing'',''clientes'',''ordens'',''agenda'')', 'public.fn_acessa_tela(''marketing'',''clientes'',''ordens'',''agenda'')', 'public.fn_acessa_tela(''marketing'')');

drop function public._tc_regras(text, text, text, text, text);

-- ===== Auditoria em todas as tabelas de negocio =====
do $$
declare t text;
begin
  foreach t in array array['perfis','perfil_telas','usuarios','usuario_telas_extra','seguranca_config','loja_redes','horario_funcionamento','parametros',
    'clientes','veiculos','fornecedores','produtos','servicos','funcionarios','funcionarios_pagamento','folhas','folha_itens','folha_lancamentos',
    'eventos_folha','emprestimos','tabelas_legais','ordens','ordem_itens','ordem_pagamentos','caixas','caixa_movimentos','contas_bancarias',
    'categorias_financeiras','formas_pagamento','lancamentos','recorrencias','extrato_linhas','mkt_canais','mkt_campanhas','mkt_integracoes','leads']
  loop
    execute format('drop trigger if exists auditar on public.%I', t);
    execute format('create trigger auditar after insert or update or delete on public.%I for each row execute function public.fn_auditoria_registrar()', t);
  end loop;
end $$;

-- ===== Tempo real: todas as tabelas que aparecem em tela =====
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public'
           and tablename not in ('auditoria','acessos_log','sessao_unica') loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

select
  (select count(*) from pg_tables where schemaname='public') as tabelas,
  (select count(*) from pg_tables where schemaname='public' and not rowsecurity) as sem_rls,
  (select count(*) from pg_publication_tables where pubname='supabase_realtime' and schemaname='public') as ao_vivo,
  (select count(*) from pg_policies where schemaname='public' and policyname='sessao_obrigatoria') as com_sessao;
