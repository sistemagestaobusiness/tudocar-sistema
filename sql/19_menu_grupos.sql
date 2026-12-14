-- 19 · Novo menu (04/12/2026): grupos recolhíveis; abas viram telas; pagar e receber separados;
--      grupo Indicadores (DRE) e grupo Marketing.
-- telas.base: a tela nova herda as regras de acesso do banco da tela de origem (ex.: 'receber' usa as
--   mesmas permissões de dados de 'financeiro'). telas.oculta: sai do menu, mas o código continua
--   valendo como permissão (ex.: 'indicadores').

alter table public.telas add column if not exists base text;
alter table public.telas add column if not exists oculta boolean not null default false;

-- quem tem uma tela "filha" passa nas regras que pedem a tela de origem
create or replace function public.fn_acessa_tela(variadic p_telas text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.usuarios u join public.perfis p on p.codigo = u.perfil and p.ativo
    where u.id = auth.uid() and u.ativo
      and (p.todas_telas
           or exists (select 1 from public.perfil_telas pt left join public.telas t on t.codigo = pt.tela
                      where pt.perfil = u.perfil and (pt.tela = any(p_telas) or t.base = any(p_telas)))
           or exists (select 1 from public.usuario_telas_extra ue left join public.telas t on t.codigo = ue.tela
                      where ue.usuario_id = u.id and (ue.tela = any(p_telas) or t.base = any(p_telas))))
  );
$$;

-- telas novas
insert into public.telas (codigo, nome, grupo, ordem, base) values
  ('inventario',       'Inventário',                'Estoque',    31, 'estoque'),
  ('receber',          'Contas a receber',          'Financeiro', 51, 'financeiro'),
  ('contas_bancarias', 'Contas bancárias e caixa',  'Financeiro', 52, 'financeiro'),
  ('categorias',       'Categorias (plano de contas)', 'Financeiro', 53, 'financeiro'),
  ('formas_pagamento', 'Formas de pagamento',       'Financeiro', 54, 'financeiro'),
  ('mkt_diario',       'Investimento e resultados', 'Marketing',  71, 'marketing'),
  ('mkt_campanhas',    'Campanhas',                 'Marketing',  72, 'marketing'),
  ('mkt_canais',       'Canais',                    'Marketing',  73, 'marketing'),
  ('mkt_integracoes',  'Integrações',               'Marketing',  74, 'marketing')
on conflict (codigo) do update set nome = excluded.nome, grupo = excluded.grupo, ordem = excluded.ordem, base = excluded.base;

-- telas existentes: nome, grupo e ordem novos
update public.telas t set nome = v.nome, grupo = v.grupo, ordem = v.ordem, oculta = v.oculta
from (values
  ('estoque',       'Saldo e movimentos',      'Estoque',    30, false),
  ('notas_entrada', 'Entrada por NF-e',        'Estoque',    32, false),
  ('financeiro',    'Contas a pagar',          'Financeiro', 50, false),
  ('fluxo',         'Fluxo de caixa',          'Financeiro', 55, false),
  ('conciliacao',   'Conciliação bancária',    'Financeiro', 56, false),
  ('dre',           'DRE',                     'Indicadores', 60, false),
  ('indicadores',   'Indicadores (antiga)',    'Indicadores', 69, true),
  ('marketing',     'Leads e contatos',        'Marketing',  70, false),
  ('trib_apuracao', 'Apuração de impostos',    'Tributário', 80, false),
  ('trib_notas',    'Notas fiscais',           'Tributário', 81, false),
  ('trib_obrigacoes','Guias e obrigações',     'Tributário', 82, false)
) v(codigo, nome, grupo, ordem, oculta) where t.codigo = v.codigo;

-- quem já via a tela de origem passa a ver as telas novas (pode tirar depois em Usuários e perfis)
insert into public.perfil_telas (perfil, tela)
select pt.perfil, t.codigo from public.perfil_telas pt join public.telas t on t.base = pt.tela
on conflict do nothing;
insert into public.usuario_telas_extra (usuario_id, tela, concedido_por)
select ue.usuario_id, t.codigo, 'novo menu' from public.usuario_telas_extra ue join public.telas t on t.base = ue.tela
on conflict do nothing;

-- menu ao vivo quando o gestor mexer nas telas
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='telas') then
    alter publication supabase_realtime add table public.telas;
  end if;
end $$;

-- grupo Indicadores: cada indicador da antiga tela vira uma tela (permissão herdada de 'indicadores')
insert into public.telas (codigo, nome, grupo, ordem, base) values
  ('ind_faturamento',   'Faturamento e ticket',        'Indicadores', 61, 'indicadores'),
  ('ind_resultado',     'Resultado estimado',          'Indicadores', 62, 'indicadores'),
  ('ind_caixa',         'Caixa e projeção',            'Indicadores', 63, 'indicadores'),
  ('ind_mais_vendidos', 'Serviços e peças mais vendidos', 'Indicadores', 64, 'indicadores'),
  ('ind_equipe',        'Vendas por funcionário',      'Indicadores', 65, 'indicadores'),
  ('ind_marketing',     'Marketing: CAC e ROAS',       'Indicadores', 66, 'indicadores')
on conflict (codigo) do update set nome = excluded.nome, grupo = excluded.grupo, ordem = excluded.ordem, base = excluded.base;
insert into public.perfil_telas (perfil, tela)
select pt.perfil, t.codigo from public.perfil_telas pt join public.telas t on t.base = pt.tela and t.codigo like 'ind\_%'
on conflict do nothing;
insert into public.usuario_telas_extra (usuario_id, tela, concedido_por)
select ue.usuario_id, t.codigo, 'novo menu' from public.usuario_telas_extra ue join public.telas t on t.base = ue.tela and t.codigo like 'ind\_%'
on conflict do nothing;
