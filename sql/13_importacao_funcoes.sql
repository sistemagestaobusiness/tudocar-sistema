-- 13 · Funções de importação do Oficina Inteligente (04/12/2026)
-- Linhas brutas entram por fn_importar_registros (tela ou script, com login do financeiro/gestor);
-- fn_importacao_historico transforma em lançamentos JÁ QUITADOS (decisão do usuário: histórico sem pendências).

alter table public.importacao_depara add column if not exists ignorar boolean not null default false;
alter table public.importacao_registros add column if not exists situacao text not null default 'pendente'
  check (situacao in ('pendente','importado','ignorado'));
alter table public.importacao_registros add column if not exists motivo text;
create index if not exists imp_reg_pend_idx on public.importacao_registros(sistema, tipo) where situacao = 'pendente';

create or replace function public.fn_importar_registros(p_sistema text, p_tipo text, p_linhas jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.fn_sessao_ok() or not public.fn_acessa_tela('financeiro') then raise exception 'Sem permissão.'; end if;
  if p_tipo not in ('pagar','receber','os','os_pagamento') then raise exception 'Tipo inválido.'; end if;
  insert into public.importacao_registros (sistema, tipo, chave, dados)
  select p_sistema, p_tipo, e->>'chave', e from jsonb_array_elements(p_linhas) e
  where coalesce(e->>'chave','') <> ''
  on conflict (sistema, tipo, chave) do update set dados = excluded.dados, atualizado_em = now()
    where public.importacao_registros.dados is distinct from excluded.dados;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.fn_importacao_historico(p_tipo text, p_limite int default 3000) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_conta uuid; v_ign int; v_ins int;
begin
  if not public.fn_sessao_ok() or not public.fn_eh_gestor() then raise exception 'Só o gestor importa histórico.'; end if;
  if p_tipo not in ('pagar','receber') then raise exception 'Tipo inválido.'; end if;
  select id into v_conta from public.contas_bancarias where nome = 'Histórico - Oficina Inteligente';

  create temp table if not exists _lote (reg_id uuid, chave text, d jsonb, cod text, forma text, ignorar boolean, valor numeric) on commit drop;
  truncate _lote;
  insert into _lote
  select r.id, r.chave, r.dados, dp.categoria_codigo, dp.forma_pagamento, coalesce(dp.ignorar,false),
         coalesce(nullif((r.dados->>'valor')::numeric,0), (r.dados->>'valor_pago')::numeric)
  from public.importacao_registros r
  left join lateral (
    select * from public.importacao_depara d
    where d.sistema = 'oi' and d.tipo = p_tipo and upper(d.origem) = upper(trim(r.dados->>'plano'))
      and (d.pessoa_contem = '' or upper(coalesce(r.dados->>'pessoa','')) like '%' || upper(d.pessoa_contem) || '%')
    order by length(d.pessoa_contem) desc limit 1) dp on true
  where r.sistema = 'oi' and r.tipo = p_tipo and r.situacao = 'pendente'
  limit p_limite;

  update public.importacao_registros r set situacao = 'ignorado',
    motivo = case when l.cod is null then 'Categoria sem de-para' when l.ignorar then 'Não é dinheiro novo (abatimento, garantia, crédito)' else 'Valor zero' end
  from _lote l where l.reg_id = r.id and (l.cod is null or l.ignorar or coalesce(l.valor,0) <= 0);
  get diagnostics v_ign = row_count;
  delete from _lote where cod is null or ignorar or coalesce(valor,0) <= 0;

  if p_tipo = 'pagar' then
    insert into public.fornecedores (nome)
    select distinct upper(trim(d->>'pessoa')) from _lote
    where trim(coalesce(d->>'pessoa','')) <> ''
      and not exists (select 1 from public.fornecedores f where upper(trim(f.nome)) = upper(trim(_lote.d->>'pessoa')));
  end if;

  insert into public.lancamentos (tipo, descricao, categoria_id, conta_bancaria_id, valor, vencimento, data_pagamento,
     forma_pagamento, fornecedor_id, parcela, origem, documento, observacao, externo, categoria_origem)
  select case when p_tipo = 'pagar' then 'saida' else 'entrada' end,
         left(trim(coalesce(l.d->>'pessoa','')) || ' - ' || coalesce(l.d->>'descricao',''), 300),
         public.fn_categoria(l.cod), v_conta, round(l.valor, 2),
         (l.d->>'previsao')::date,
         coalesce((l.d->>'data_pagto')::date, (l.d->>'previsao')::date),
         l.forma,
         case when p_tipo = 'pagar' then (select f.id from public.fornecedores f where upper(trim(f.nome)) = upper(trim(l.d->>'pessoa')) limit 1) end,
         nullif(l.d->>'parcela',''), 'importacao', nullif(l.d->>'documento',''),
         'Histórico importado do Oficina Inteligente (situação lá: ' || coalesce(l.d->>'status','?') || ')'
           || case when l.d->>'status' in ('PAG','REC') then '' else ' - baixa presumida na importação, sem conferência' end,
         'oi:' || p_tipo || ':' || l.chave, l.d->>'plano'
  from _lote l
  on conflict (externo) where externo is not null do nothing;
  get diagnostics v_ins = row_count;

  update public.importacao_registros r set situacao = 'importado', lancamento_id = x.id, motivo = null
  from _lote l join public.lancamentos x on x.externo = 'oi:' || p_tipo || ':' || l.chave
  where r.id = l.reg_id;

  return jsonb_build_object('importados', v_ins, 'ignorados', v_ign,
    'faltam', (select count(*) from public.importacao_registros where sistema='oi' and tipo=p_tipo and situacao='pendente'));
end $$;

revoke execute on function public.fn_importar_registros(text, text, jsonb) from public, anon;
revoke execute on function public.fn_importacao_historico(text, int) from public, anon;
grant execute on function public.fn_importar_registros(text, text, jsonb) to authenticated;
grant execute on function public.fn_importacao_historico(text, int) to authenticated;
