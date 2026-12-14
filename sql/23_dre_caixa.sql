-- 23 · DRE pelo regime de caixa (04/12/2026)
-- Competência (fn_dre): receita pelas OS concluídas, despesa pelo vencimento, peça pelo CMV.
-- Caixa (fn_dre_caixa): só o que foi efetivamente recebido e pago no período (data do pagamento),
-- por categoria e já com o rateio; compras de peças entram quando são pagas; taxas pelo dia do débito.
-- Devolve o mesmo formato do fn_dre (mais 'receitas' por categoria) para a tela usar a mesma grade.

create or replace function public.fn_dre_caixa(p_ini date, p_fim date)
returns json language plpgsql stable security definer set search_path = public as $$
declare r json;
begin
  if not public.fn_sessao_ok() or not public.fn_acessa_tela('dre','indicadores') then raise exception 'Sem permissão.'; end if;
  with l as (
    select l.tipo, l.cat_id, l.valor_cat, c.codigo, c.nome, g.numero grupo, g.nome grupo_nome, g.dre_linha
    from vw_lancamento_categorias l
    join categorias_financeiras c on c.id = l.cat_id join grupos_financeiros g on g.numero = c.grupo
    where l.excluido_em is null and l.data_pagamento between p_ini and p_fim and g.dre_linha <> 'fora')
  select json_build_object(
    'regime', 'caixa',
    'receita_servicos_oficina', 0, 'receita_estetica', 0, 'receita_pecas', 0, 'descontos', 0,
    'imposto_estimado', 0, 'taxas_cartao', 0, 'cmv_pecas', 0,
    'imposto_lancado', (select coalesce(sum(valor_cat), 0) from l where tipo = 'saida' and codigo = '2.01'),
    'receitas', coalesce((select json_agg(x order by x.codigo) from (
        select codigo, nome, sum(case when tipo = 'entrada' then valor_cat else -valor_cat end) valor
        from l where dre_linha = 'receita' group by codigo, nome) x), '[]'::json),
    'linhas', coalesce((select json_agg(x order by x.codigo) from (
        select codigo, nome, grupo, grupo_nome, dre_linha, sum(case when tipo = 'saida' then valor_cat else -valor_cat end) valor
        from l where dre_linha <> 'receita' and codigo <> '2.01' group by codigo, nome, grupo, grupo_nome, dre_linha) x), '[]'::json)
  ) into r;
  return r;
end $$;
revoke execute on function public.fn_dre_caixa(date, date) from public, anon;
grant execute on function public.fn_dre_caixa(date, date) to authenticated;
