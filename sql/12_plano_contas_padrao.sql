-- 12 · Plano de contas padrão (modelo Margix) + estrutura de importação do Oficina Inteligente (04/12/2026)
-- Mantém os códigos que as funções já usam: 1.01 1.02 1.03 2.01 2.02 3.01 4.01 4.02 4.07 10.01 10.02 10.03

update public.grupos_financeiros set nome = 'Custos por área (CMV)' where numero = 3;
update public.grupos_financeiros set nome = 'Fora do resultado (movimentações)' where numero = 10;

insert into public.categorias_financeiras (codigo, nome, grupo, tipo, natureza, fora_fluxo) values
  ('1.01','Serviços auto center (mecânica, elétrica, alinhamento)',1,'receita','variavel',false),
  ('1.02','Estética e lavagem',1,'receita','variavel',false),
  ('1.03','Venda de peças e acessórios',1,'receita','variavel',false),
  ('1.04','Outras receitas',1,'receita','variavel',false),
  ('1.05','Funilaria e pintura',1,'receita','variavel',false),
  ('1.06','Película',1,'receita','variavel',false),
  ('1.07','Som e acessórios (instalação)',1,'receita','variavel',false),
  ('1.08','Recebimentos de OS - histórico Oficina Inteligente (sem área)',1,'receita','variavel',false),
  ('2.01','Simples Nacional (DAS)',2,'despesa','variavel',false),
  ('2.02','Taxas de cartão e maquininha',2,'despesa','variavel',false),
  ('2.03','ISS',2,'despesa','variavel',false),
  ('2.04','Garantias, cortesias e reembolsos a clientes',2,'despesa','variavel',false),
  ('2.05','Descontos e abatimentos',2,'despesa','variavel',false),
  ('3.01','Peças auto center (compra)',3,'despesa','variavel',false),
  ('3.02','Estética (produtos)',3,'despesa','variavel',false),
  ('3.03','Serviços de terceiros (retífica, torno, terceirizados)',3,'despesa','variavel',false),
  ('3.04','Auto peças - balcão (compra)',3,'despesa','variavel',false),
  ('3.05','Som e acessórios (compra)',3,'despesa','variavel',false),
  ('3.06','Funilaria e pintura (tintas e materiais)',3,'despesa','variavel',false),
  ('3.07','Película (material)',3,'despesa','variavel',false),
  ('4.01','Salários',4,'despesa','fixa',false),
  ('4.02','Comissões',4,'despesa','variavel',false),
  ('4.03','Encargos (INSS, FGTS)',4,'despesa','fixa',false),
  ('4.04','Vale-transporte',4,'despesa','fixa',false),
  ('4.05','Férias, 13º e rescisões',4,'despesa','fixa',false),
  ('4.06','Pró-labore',4,'despesa','fixa',false),
  ('4.07','Impostos retidos da folha (INSS / IRRF)',4,'despesa','fixa',false),
  ('4.08','Vale-refeição e cesta',4,'despesa','fixa',false),
  ('4.09','Exames, EPI e uniformes',4,'despesa','variavel',false),
  ('4.10','Contribuição sindical',4,'despesa','fixa',false),
  ('4.11','Ações e acordos trabalhistas',4,'despesa','variavel',false),
  ('5.01','Aluguel',5,'despesa','fixa',false),
  ('5.02','Energia elétrica',5,'despesa','fixa',false),
  ('5.03','Água e esgoto',5,'despesa','fixa',false),
  ('5.04','IPTU e taxas municipais',5,'despesa','fixa',false),
  ('5.05','Alarme e monitoramento',5,'despesa','fixa',false),
  ('5.06','Manutenção do imóvel',5,'despesa','variavel',false),
  ('5.07','Seguro do imóvel',5,'despesa','fixa',false),
  ('6.01','Contabilidade',6,'despesa','fixa',false),
  ('6.02','Sistemas e softwares',6,'despesa','fixa',false),
  ('6.03','Ferramentas e pequenos equipamentos',6,'despesa','variavel',false),
  ('6.04','Outras despesas administrativas',6,'despesa','variavel',false),
  ('6.05','Internet e telefone',6,'despesa','fixa',false),
  ('6.06','Advogado e consultorias',6,'despesa','variavel',false),
  ('6.07','Consultas de crédito (Serasa)',6,'despesa','variavel',false),
  ('6.08','Material de escritório e limpeza',6,'despesa','variavel',false),
  ('6.09','Veículo da empresa (combustível, pedágio)',6,'despesa','variavel',false),
  ('6.10','Cartório e correio',6,'despesa','variavel',false),
  ('7.01','Google Ads',7,'despesa','variavel',false),
  ('7.02','Meta Ads e redes sociais',7,'despesa','variavel',false),
  ('7.03','Outros marketing (gráfica, agência)',7,'despesa','variavel',false),
  ('7.04','Brindes',7,'despesa','variavel',false),
  ('8.01','Tarifas bancárias',8,'despesa','fixa',false),
  ('8.02','Juros, multas e IOF',8,'despesa','variavel',false),
  ('8.03','Seguro de empréstimo',8,'despesa','fixa',false),
  ('9.01','Máquinas e equipamentos',9,'despesa','variavel',false),
  ('9.02','Ferramentas de oficina',9,'despesa','variavel',false),
  ('9.03','Móveis e informática',9,'despesa','variavel',false),
  ('9.04','Obras e reformas',9,'despesa','variavel',false),
  ('9.05','Veículos',9,'despesa','variavel',false),
  ('10.01','Transferência / sangria entre contas (saída)',10,'despesa','variavel',true),
  ('10.02','Transferência / suprimento entre contas (entrada)',10,'receita','variavel',true),
  ('10.03','Adiantamento e vale a funcionário',10,'despesa','variavel',false),
  ('10.04','Pagamento de empréstimos e financiamentos (principal)',10,'despesa','fixa',false),
  ('10.05','Fatura do cartão de crédito da empresa (a detalhar)',10,'despesa','variavel',false),
  ('10.06','Aporte de sócios',10,'receita','variavel',false),
  ('10.07','Retirada de sócios',10,'despesa','variavel',false),
  ('10.08','Entrada de empréstimos e financiamentos',10,'receita','variavel',false)
on conflict (codigo) do update set nome = excluded.nome, grupo = excluded.grupo, tipo = excluded.tipo,
  natureza = excluded.natureza, fora_fluxo = excluded.fora_fluxo, ativo = true;

-- Contas: cofre (dinheiro guardado) e a conta só de histórico (fora do fluxo e dos saldos atuais)
insert into public.contas_bancarias (nome, tipo, no_fluxo) select 'Cofre', 'cofre', true
where not exists (select 1 from public.contas_bancarias where tipo = 'cofre');
insert into public.contas_bancarias (nome, tipo, no_fluxo, ativa, data_saldo_inicial)
select 'Histórico - Oficina Inteligente', 'banco', false, false, date '2021-01-01'
where not exists (select 1 from public.contas_bancarias where nome = 'Histórico - Oficina Inteligente');

-- ===== Importação =====
alter table public.lancamentos drop constraint if exists lancamentos_origem_check;
alter table public.lancamentos add constraint lancamentos_origem_check
  check (origem in ('manual','ordem','taxa','folha','comissao','recorrencia','caixa','extrato','marketing','importacao'));
alter table public.lancamentos add column if not exists externo text;
alter table public.lancamentos add column if not exists categoria_origem text;
create unique index if not exists lanc_externo_uq on public.lancamentos(externo) where externo is not null;

-- linhas brutas como vieram do sistema antigo (guardadas para auditoria e reimportação)
create table if not exists public.importacao_registros (
  id uuid primary key default gen_random_uuid(),
  sistema text not null,            -- 'oi' = Oficina Inteligente
  tipo text not null,               -- 'pagar' | 'receber' | 'os' | 'os_pagamento'
  chave text not null,              -- identificador no sistema de origem
  dados jsonb not null,
  lancamento_id uuid references public.lancamentos(id) on delete set null,
  importado_por text default lower(coalesce(auth.jwt() ->> 'email','')),
  importado_em timestamptz not null default now(),
  atualizado_em timestamptz,
  unique (sistema, tipo, chave)
);

-- de-para: categoria do sistema antigo -> categoria padrão (pessoa_contem corrige lançamentos feitos na categoria errada)
create table if not exists public.importacao_depara (
  id uuid primary key default gen_random_uuid(),
  sistema text not null,
  tipo text not null,
  origem text not null,
  pessoa_contem text not null default '',
  categoria_codigo text not null references public.categorias_financeiras(codigo) on update cascade,
  forma_pagamento text references public.formas_pagamento(codigo),
  observacao text,
  unique (sistema, tipo, origem, pessoa_contem)
);

alter table public.importacao_registros enable row level security;
alter table public.importacao_depara enable row level security;
drop policy if exists ler on public.importacao_registros;
create policy ler on public.importacao_registros for select to authenticated
  using (public.fn_sessao_ok() and public.fn_acessa_tela('financeiro'));
drop policy if exists ler on public.importacao_depara;
create policy ler on public.importacao_depara for select to authenticated
  using (public.fn_sessao_ok() and public.fn_acessa_tela('financeiro'));
drop policy if exists editar on public.importacao_depara;
create policy editar on public.importacao_depara for all to authenticated
  using (public.fn_sessao_ok() and public.fn_acessa_tela('financeiro'))
  with check (public.fn_sessao_ok() and public.fn_acessa_tela('financeiro'));
grant select on public.importacao_registros to authenticated;
grant select, insert, update, delete on public.importacao_depara to authenticated;

drop trigger if exists auditar on public.importacao_depara;
create trigger auditar after insert or update or delete on public.importacao_depara
  for each row execute function public.fn_auditoria_registrar();
do $$
declare t text;
begin
  foreach t in array array['importacao_registros','importacao_depara'] loop
    if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- categoria padrão para uma linha do sistema antigo
create or replace function public.fn_depara_categoria(p_sistema text, p_tipo text, p_origem text, p_pessoa text)
returns text language sql stable set search_path = public as $$
  select d.categoria_codigo from public.importacao_depara d
  where d.sistema = p_sistema and d.tipo = p_tipo and upper(d.origem) = upper(trim(p_origem))
    and (d.pessoa_contem = '' or upper(coalesce(p_pessoa,'')) like '%' || upper(d.pessoa_contem) || '%')
  order by length(d.pessoa_contem) desc limit 1;
$$;
