-- TUDOCAR - 06 FOLHA (tabelas legais 2026), MARKETING E INDICADORES

-- ===== Tabelas legais (mesmo formato da Drogarema) =====
drop table if exists public.faixas_impostos cascade;
drop function if exists public.calc_inss(numeric);
drop function if exists public.calc_irrf(numeric);
drop function if exists public.painel_indicadores(date, date);

create table if not exists public.tabelas_legais (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('INSS','IRRF')),
  vigencia_ini date not null,
  fonte text,
  dados jsonb not null,
  unique (tipo, vigencia_ini)
);

insert into public.tabelas_legais (tipo, vigencia_ini, fonte, dados) values
 ('INSS','2026-01-01','Portaria Interministerial MPS/MF nº 13, de 09/01/2026',
  '{"teto":8475.55,"faixas":[[1621,0.075],[2902.84,0.09],[4354.27,0.12],[8475.55,0.14]]}'),
 ('IRRF','2026-01-01','Tabela progressiva mensal 2026 (Lei 15.191/2025) e redução da Lei 15.270/2025',
  '{"faixas":[[2428.8,0,0],[2826.65,0.075,182.16],[3751.05,0.15,394.16],[4664.68,0.225,675.49],[999999999,0.275,908.73]],"redutor":{"a":978.62,"b":0.133145,"ate":7350,"max":312.89,"isento_ate":5000},"dependente":189.59,"simplificado":607.2}')
on conflict (tipo, vigencia_ini) do nothing;

create or replace function public.fn_tabela_legal(p_tipo text, p_data date) returns jsonb
language sql stable security definer set search_path = public as $$
  select t.dados from public.tabelas_legais t where t.tipo = p_tipo and t.vigencia_ini <= p_data order by t.vigencia_ini desc limit 1
$$;

create or replace function public.fn_inss_tabela(p_base numeric, p_data date) returns numeric
language plpgsql stable security definer set search_path = public as $$
declare t jsonb := public.fn_tabela_legal('INSS', p_data); f jsonb; anterior numeric := 0; total numeric := 0; b numeric;
begin
  if t is null or p_base is null then return 0; end if;
  b := least(p_base, (t->>'teto')::numeric);
  for f in select * from jsonb_array_elements(t->'faixas') loop
    exit when b <= anterior;
    total := total + (least(b, (f->>0)::numeric) - anterior) * (f->>1)::numeric;
    anterior := (f->>0)::numeric;
  end loop;
  return round(total, 2);
end $$;

-- Igual a Drogarema: faixa progressiva + redutor da Lei 15.270/2025
create or replace function public.fn_irrf_tabela(p_base numeric, p_bruto numeric, p_data date) returns numeric
language plpgsql stable security definer set search_path = public as $$
declare t jsonb := public.fn_tabela_legal('IRRF', p_data); f jsonb; v_ir numeric := 0; r jsonb; v_red numeric := 0;
begin
  if t is null or p_base is null then return 0; end if;
  for f in select * from jsonb_array_elements(t -> 'faixas') loop
    if p_base <= (f ->> 0)::numeric then v_ir := greatest(0, p_base * (f ->> 1)::numeric - (f ->> 2)::numeric); exit; end if;
  end loop;
  r := t -> 'redutor';
  if r is not null and p_bruto is not null then
    if p_bruto <= (r ->> 'isento_ate')::numeric then v_red := least(v_ir, (r ->> 'max')::numeric);
    elsif p_bruto <= (r ->> 'ate')::numeric then v_red := greatest(0, (r ->> 'a')::numeric - (r ->> 'b')::numeric * p_bruto); end if;
  end if;
  return round(greatest(0, v_ir - v_red), 2);
end $$;

-- ===== Eventos e lancamentos da folha =====
create table if not exists public.eventos_folha (
  codigo text primary key,
  descricao text not null,
  tipo text not null check (tipo in ('PROVENTO','DESCONTO')),
  incide_inss boolean not null default true,
  automatico boolean not null default false,
  ativo boolean not null default true
);

insert into public.eventos_folha (codigo, descricao, tipo, incide_inss, automatico) values
  ('SALARIO','Salário base','PROVENTO',true,true),
  ('COMISSAO','Comissões do mês','PROVENTO',true,true),
  ('HE50','Horas extras 50%','PROVENTO',true,false),
  ('HE100','Horas extras 100%','PROVENTO',true,false),
  ('PREMIO','Prêmio / bonificação','PROVENTO',true,false),
  ('AJUDA','Ajuda de custo (sem INSS)','PROVENTO',false,false),
  ('INSS','INSS','DESCONTO',false,true),
  ('IRRF','IRRF','DESCONTO',false,true),
  ('ADIANT','Adiantamento salarial','DESCONTO',false,false),
  ('EMPREST','Parcela de empréstimo','DESCONTO',false,false),
  ('FALTA','Faltas e atrasos','DESCONTO',true,false),
  ('VT','Vale-transporte (6%)','DESCONTO',false,false),
  ('CONSUMO','Consumo / peças compradas','DESCONTO',false,false),
  ('OUTROS','Outros descontos','DESCONTO',false,false)
on conflict (codigo) do nothing;

insert into public.categorias_financeiras (codigo, nome, grupo, tipo, natureza, fora_fluxo) values
  ('10.03','Empréstimo / adiantamento a funcionário',10,'despesa','variavel',false),
  ('4.07','Impostos retidos da folha (INSS / IRRF)',4,'despesa','fixa',false)
on conflict (codigo) do nothing;

create table if not exists public.emprestimos (
  id uuid primary key default gen_random_uuid(),
  funcionario_id uuid not null references public.funcionarios(id) on delete cascade,
  valor_total numeric(12,2) not null check (valor_total > 0),
  parcelas int not null check (parcelas between 1 and 24),
  competencia_inicio date not null,
  observacao text,
  criado_por text default lower(coalesce(auth.jwt() ->> 'email','')),
  criado_em timestamptz not null default now()
);

create table if not exists public.folha_lancamentos (
  id uuid primary key default gen_random_uuid(),
  competencia date not null,       -- dia 1 do mes
  funcionario_id uuid not null references public.funcionarios(id) on delete cascade,
  evento text not null references public.eventos_folha(codigo),
  valor numeric(12,2) not null check (valor > 0),
  referencia text,                 -- ex.: 10h, 2 dias
  observacao text,
  emprestimo_id uuid references public.emprestimos(id) on delete cascade,
  origem text not null default 'manual' check (origem in ('manual','emprestimo','adiantamento')),
  criado_por text default lower(coalesce(auth.jwt() ->> 'email','')),
  criado_em timestamptz not null default now()
);
create index if not exists folhalanc_comp_idx on public.folha_lancamentos(competencia, funcionario_id);

-- competencia fechada nao aceita lancamento (padrao Drogarema)
create or replace function public.trg_folha_lanc_bloqueio() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_comp date := date_trunc('month', coalesce(new.competencia, old.competencia))::date;
begin
  if tg_op <> 'DELETE' then new.competencia := date_trunc('month', new.competencia)::date; end if;
  if exists (select 1 from public.folhas where competencia = v_comp and status = 'fechada')
     or (tg_op = 'UPDATE' and exists (select 1 from public.folhas where competencia = date_trunc('month', old.competencia)::date and status = 'fechada')) then
    raise exception 'A folha de % está fechada. Reabra para alterar.', to_char(v_comp,'MM/YYYY');
  end if;
  if tg_op <> 'DELETE' and (select automatico from public.eventos_folha where codigo = new.evento) then
    raise exception 'O evento % é calculado pelo sistema.', new.evento;
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists folha_lanc_bloqueio on public.folha_lancamentos;
create trigger folha_lanc_bloqueio before insert or update or delete on public.folha_lancamentos
  for each row execute function public.trg_folha_lanc_bloqueio();

-- Emprestimo: gera parcelas na folha e a saida do dinheiro no financeiro
create or replace function public.trg_emprestimo_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare i int; v_parc numeric;
begin
  for i in 1..new.parcelas loop
    v_parc := case when i < new.parcelas then round(new.valor_total / new.parcelas, 2)
                   else new.valor_total - round(new.valor_total / new.parcelas, 2) * (new.parcelas - 1) end;
    insert into public.folha_lancamentos (competencia, funcionario_id, evento, valor, referencia, emprestimo_id, origem)
    values ((date_trunc('month', new.competencia_inicio) + (i - 1) * interval '1 month')::date, new.funcionario_id, 'EMPREST', v_parc,
            i || '/' || new.parcelas, new.id, 'emprestimo');
  end loop;
  insert into public.lancamentos (tipo, descricao, categoria_id, valor, vencimento, funcionario_id, origem)
  values ('saida', 'Empréstimo a ' || (select nome from public.funcionarios where id = new.funcionario_id),
          public.fn_categoria('10.03'), new.valor_total, current_date, new.funcionario_id, 'folha');
  return null;
end $$;
drop trigger if exists emprestimo_after on public.emprestimos;
create trigger emprestimo_after after insert on public.emprestimos
  for each row execute function public.trg_emprestimo_after();

-- Adiantamento (vale do dia 20): desconto na folha + conta a pagar
create or replace function public.fn_adiantamento_lancar(p_funcionario uuid, p_competencia date, p_valor numeric, p_pagamento date) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.fn_sessao_ok() or not public.fn_acessa_tela('folha') then raise exception 'Sem permissão.'; end if;
  insert into public.folha_lancamentos (competencia, funcionario_id, evento, valor, origem)
  values (date_trunc('month', p_competencia)::date, p_funcionario, 'ADIANT', p_valor, 'adiantamento');
  insert into public.lancamentos (tipo, descricao, categoria_id, valor, vencimento, funcionario_id, origem)
  values ('saida', 'Adiantamento ' || to_char(p_competencia,'MM/YYYY') || ' - ' || (select nome from public.funcionarios where id = p_funcionario),
          public.fn_categoria('4.01'), p_valor, coalesce(p_pagamento, current_date), p_funcionario, 'folha');
end $$;

-- ===== Calculo, fechamento e reabertura da folha =====
create or replace function public.gerar_folha(p_competencia date) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_comp date := date_trunc('month', p_competencia)::date; v_id uuid; v_status text; f record;
        v_com numeric; v_prov_inss numeric; v_prov_livre numeric; v_adiant numeric; v_desc_inss numeric; v_desc numeric;
        v_bruto_inss numeric; v_inss numeric; v_base_ir numeric; v_t jsonb;
begin
  if not public.fn_sessao_ok() or not public.fn_acessa_tela('folha') then raise exception 'Sem permissão.'; end if;
  select id, status into v_id, v_status from public.folhas where competencia = v_comp;
  if v_id is null then
    insert into public.folhas (competencia) values (v_comp) returning id into v_id;
  elsif v_status = 'fechada' then
    raise exception 'A folha deste mês já está fechada.';
  end if;
  v_t := public.fn_tabela_legal('IRRF', v_comp);

  for f in select fu.id, coalesce(fp.salario_base,0) sal
           from public.funcionarios fu left join public.funcionarios_pagamento fp on fp.funcionario_id = fu.id
           where fu.ativo or exists (select 1 from public.folha_lancamentos fl where fl.funcionario_id = fu.id and fl.competencia = v_comp) loop
    select coalesce(sum(valor),0) into v_com from public.comissoes
      where funcionario_id = f.id and competencia = v_comp and (folha_id is null or folha_id = v_id);
    select coalesce(sum(fl.valor) filter (where e.tipo='PROVENTO' and e.incide_inss),0),
           coalesce(sum(fl.valor) filter (where e.tipo='PROVENTO' and not e.incide_inss),0),
           coalesce(sum(fl.valor) filter (where fl.evento='ADIANT'),0),
           coalesce(sum(fl.valor) filter (where e.tipo='DESCONTO' and e.incide_inss),0),
           coalesce(sum(fl.valor) filter (where e.tipo='DESCONTO' and fl.evento <> 'ADIANT'),0)
      into v_prov_inss, v_prov_livre, v_adiant, v_desc_inss, v_desc
      from public.folha_lancamentos fl join public.eventos_folha e on e.codigo = fl.evento
      where fl.funcionario_id = f.id and fl.competencia = v_comp;
    v_bruto_inss := greatest(f.sal + v_com + v_prov_inss - v_desc_inss, 0);
    v_inss := public.fn_inss_tabela(v_bruto_inss, v_comp);
    v_base_ir := greatest(v_bruto_inss - greatest(v_inss, coalesce((v_t->>'simplificado')::numeric,0)), 0);
    insert into public.folha_itens (folha_id, funcionario_id, salario_base, comissoes, horas_extras, outros_proventos, inss, irrf, adiantamentos, outros_descontos)
    values (v_id, f.id, f.sal, v_com, v_prov_inss, v_prov_livre, v_inss, public.fn_irrf_tabela(v_base_ir, v_bruto_inss, v_comp), v_adiant, v_desc)
    on conflict (folha_id, funcionario_id) do update set
      salario_base = excluded.salario_base, comissoes = excluded.comissoes, horas_extras = excluded.horas_extras,
      outros_proventos = excluded.outros_proventos, inss = excluded.inss, irrf = excluded.irrf,
      adiantamentos = excluded.adiantamentos, outros_descontos = excluded.outros_descontos;
  end loop;
  return v_id;
end $$;

create or replace function public.fn_quinto_dia_util(p_mes date) returns date
language plpgsql stable set search_path = public as $$
declare d date := date_trunc('month', p_mes)::date; n int := 0;
begin
  loop
    if extract(dow from d) not in (0) and not exists (select 1 from public.feriados f where f.data = d) then n := n + 1; end if;  -- sabado conta (CLT)
    exit when n = 5;
    d := d + 1;
  end loop;
  return d;
end $$;

create or replace function public.fechar_folha(p_folha uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_comp date; v_status text; v_venc date; v_ret numeric;
begin
  if not public.fn_sessao_ok() or not public.fn_acessa_tela('folha') then raise exception 'Sem permissão.'; end if;
  select competencia, status into v_comp, v_status from public.folhas where id = p_folha;
  if v_status is distinct from 'aberta' then raise exception 'Folha não está aberta.'; end if;
  perform public.gerar_folha(v_comp);   -- recalcula antes de fechar
  v_venc := public.fn_quinto_dia_util((v_comp + interval '1 month')::date);

  update public.comissoes c set folha_id = p_folha
  where c.competencia = v_comp and c.folha_id is null
    and exists (select 1 from public.folha_itens fi where fi.folha_id = p_folha and fi.funcionario_id = c.funcionario_id);

  -- salario liquido: parte comissao (4.02) e parte salario (4.01)
  insert into public.lancamentos (tipo, descricao, categoria_id, funcionario_id, folha_id, valor, vencimento, origem)
  select 'saida', 'Comissões ' || to_char(v_comp,'MM/YYYY') || ' - ' || fu.nome, public.fn_categoria('4.02'),
         fi.funcionario_id, p_folha, least(fi.comissoes, fi.liquido), v_venc, 'comissao'
  from public.folha_itens fi join public.funcionarios fu on fu.id = fi.funcionario_id
  where fi.folha_id = p_folha and least(fi.comissoes, fi.liquido) > 0;

  insert into public.lancamentos (tipo, descricao, categoria_id, funcionario_id, folha_id, valor, vencimento, origem)
  select 'saida', 'Salário ' || to_char(v_comp,'MM/YYYY') || ' - ' || fu.nome, public.fn_categoria('4.01'),
         fi.funcionario_id, p_folha, fi.liquido - least(fi.comissoes, fi.liquido), v_venc, 'folha'
  from public.folha_itens fi join public.funcionarios fu on fu.id = fi.funcionario_id
  where fi.folha_id = p_folha and fi.liquido - least(fi.comissoes, fi.liquido) > 0;

  -- guia de INSS/IRRF retidos (dia 20 do mes seguinte)
  select coalesce(sum(inss + irrf),0) into v_ret from public.folha_itens where folha_id = p_folha;
  if v_ret > 0 then
    insert into public.lancamentos (tipo, descricao, categoria_id, folha_id, valor, vencimento, origem)
    values ('saida', 'INSS/IRRF retidos ' || to_char(v_comp,'MM/YYYY'), public.fn_categoria('4.07'), p_folha, v_ret,
            public.fn_dia_util((v_comp + interval '1 month' + interval '19 days')::date), 'folha');
  end if;

  update public.folhas set status = 'fechada', fechada_em = now() where id = p_folha;
end $$;

create or replace function public.reabrir_folha(p_folha uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.fn_sessao_ok() or not public.fn_acessa_tela('folha') then raise exception 'Sem permissão.'; end if;
  if exists (select 1 from public.lancamentos where folha_id = p_folha and status <> 'PREVISTO' and excluido_em is null) then
    raise exception 'Há pagamentos desta folha já baixados. Estorne no Financeiro antes.';
  end if;
  perform set_config('tc.sistema','on', true);
  delete from public.lancamentos where folha_id = p_folha;
  perform set_config('tc.sistema','off', true);
  update public.comissoes set folha_id = null where folha_id = p_folha;
  update public.folhas set status = 'aberta', fechada_em = null where id = p_folha;
end $$;

-- ===== Marketing =====
create table if not exists public.mkt_canais (
  codigo text primary key,
  nome text not null,
  pago boolean not null default false,
  ativo boolean not null default true,
  ordem int not null default 0
);
insert into public.mkt_canais (codigo, nome, pago, ordem) values
  ('google_ads','Google Ads',true,1),('meta_ads','Instagram / Facebook Ads',true,2),
  ('instagram','Instagram (orgânico)',false,3),('facebook','Facebook (orgânico)',false,4),
  ('google_perfil','Google Perfil da Empresa / Maps',false,5),('whatsapp','WhatsApp',false,6),
  ('indicacao','Indicação de cliente',false,7),('passante','Passou na frente',false,8),('retorno','Cliente antigo',false,9),('outros','Outros',false,10)
on conflict (codigo) do nothing;

alter table public.clientes add column if not exists origem_canal text references public.mkt_canais(codigo);
alter table public.ordens add column if not exists origem_canal text references public.mkt_canais(codigo);

create table if not exists public.mkt_campanhas (
  id uuid primary key default gen_random_uuid(),
  canal text not null references public.mkt_canais(codigo),
  id_externo text,
  nome text not null,
  ativa boolean not null default true,
  unique (canal, id_externo)
);

create table if not exists public.mkt_diario (
  id uuid primary key default gen_random_uuid(),
  data date not null,
  canal text not null references public.mkt_canais(codigo),
  campanha_id uuid references public.mkt_campanhas(id) on delete cascade,
  investimento numeric(12,2) not null default 0,
  impressoes int not null default 0,
  cliques int not null default 0,
  conversoes numeric(12,2) not null default 0,
  leads int not null default 0,
  origem text not null default 'manual' check (origem in ('manual','google_ads','meta')),
  atualizado_em timestamptz not null default now()
);
create unique index if not exists mkt_diario_uk on public.mkt_diario (data, canal, coalesce(campanha_id, '00000000-0000-0000-0000-000000000000'::uuid));

create table if not exists public.mkt_integracoes (
  canal text primary key references public.mkt_canais(codigo),
  status text not null default 'nao_configurada' check (status in ('nao_configurada','ativa','erro','pausada')),
  conta_externa text,      -- id da conta de anuncios (sem segredos: tokens ficam nos Secrets da Edge Function)
  ultima_sync timestamptz,
  ultimo_erro text,
  atualizado_em timestamptz not null default now()
);
insert into public.mkt_integracoes (canal) values ('google_ads'),('meta_ads') on conflict do nothing;

create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  data date not null default current_date,
  nome text not null,
  telefone text,
  canal text references public.mkt_canais(codigo),
  campanha_id uuid references public.mkt_campanhas(id) on delete set null,
  interesse text check (interesse in ('oficina','estetica','pecas')),
  status text not null default 'novo' check (status in ('novo','contato','orcamento','convertido','perdido')),
  cliente_id uuid references public.clientes(id) on delete set null,
  ordem_id uuid references public.ordens(id) on delete set null,
  observacao text,
  criado_em timestamptz not null default now()
);

-- ===== Parametros dos indicadores =====
create table if not exists public.parametros (
  chave text primary key,
  nome text not null,
  valor numeric(14,2) not null
);
insert into public.parametros (chave, nome, valor) values
  ('meta_faturamento','Meta de faturamento mensal (R$)',0),
  ('imposto_pct','Imposto sobre vendas estimado (%)',6),
  ('meta_cmv_pct','Meta de CMV de peças (% da venda de peças)',60),
  ('meta_ticket','Meta de ticket médio (R$)',0)
on conflict (chave) do nothing;

-- ===== Imutabilidade do estoque =====
create or replace function public.trg_estoque_imutavel() returns trigger
language plpgsql as $$
begin
  raise exception 'Movimento de estoque não se altera nem se apaga: lance um ajuste/estorno.';
end $$;
drop trigger if exists estoque_imutavel on public.estoque_movimentos;
create trigger estoque_imutavel before update or delete on public.estoque_movimentos
  for each row execute function public.trg_estoque_imutavel();

-- ===== Indicadores (painel) =====
create or replace function public.fn_indicadores(p_ini date, p_fim date) returns json
language plpgsql stable security definer set search_path = public as $$
declare r json; v_dias int := p_fim - p_ini + 1; a_ini date := p_ini - (p_fim - p_ini + 1); a_fim date := p_ini - 1;
        v_hoje date := (now() at time zone 'America/Sao_Paulo')::date; v_saldo numeric;
begin
  if not public.fn_sessao_ok() or not public.fn_acessa_tela('indicadores','painel') then raise exception 'Sem permissão.'; end if;
  select coalesce(sum(public.fn_saldo_conta(id, v_hoje)),0) into v_saldo from public.contas_bancarias where ativa and no_fluxo;

  with o as (select * from ordens where faturada and (data_conclusao at time zone 'America/Sao_Paulo')::date between p_ini and p_fim),
       oa as (select * from ordens where faturada and (data_conclusao at time zone 'America/Sao_Paulo')::date between a_ini and a_fim),
       cmv as (select coalesce(sum(m.quantidade * coalesce(m.custo_unit,0)),0) v from estoque_movimentos m join o on o.id = m.ordem_id where m.tipo='saida'),
       taxas as (select coalesce(sum(l.valor),0) v from lancamentos l join o on o.id = l.ordem_id where l.origem='taxa' and l.excluido_em is null),
       desp as (select g.dre_linha, coalesce(sum(l.valor),0) v from lancamentos l
                join categorias_financeiras c on c.id = l.categoria_id join grupos_financeiros g on g.numero = c.grupo
                where l.excluido_em is null and l.tipo='saida' and l.origem not in ('taxa') and g.dre_linha in ('pessoal','despesa','marketing','financeiro','custo') and c.codigo <> '3.01'
                  and l.vencimento between p_ini and p_fim group by g.dre_linha),
       mk as (select coalesce(sum(investimento),0) inv, coalesce(sum(leads),0) leads, coalesce(sum(cliques),0) cliques from mkt_diario where data between p_ini and p_fim),
       novos as (select origem_canal, count(*) n from clientes where (created_at at time zone 'America/Sao_Paulo')::date between p_ini and p_fim group by origem_canal)
  select json_build_object(
    'periodo', json_build_object('ini', p_ini, 'fim', p_fim, 'dias', v_dias),
    'faturamento', (select coalesce(sum(total),0) from o),
    'faturamento_anterior', (select coalesce(sum(total),0) from oa),
    'meta_faturamento', (select valor from parametros where chave='meta_faturamento'),
    'qtd', (select count(*) from o),
    'ticket', (select coalesce(round(avg(total),2),0) from o),
    'servicos', (select coalesce(sum(total_servicos),0) from o),
    'pecas', (select coalesce(sum(total_pecas),0) from o),
    'descontos', (select coalesce(sum(desconto),0) from o),
    'por_tipo', coalesce((select json_object_agg(tipo, json_build_object('valor', v, 'qtd', n)) from (select tipo, sum(total) v, count(*) n from o group by tipo) x), '{}'::json),
    'cmv', (select v from cmv),
    'taxas_cartao', (select v from taxas),
    'imposto_estimado', round((select coalesce(sum(total),0) from o) * (select valor from parametros where chave='imposto_pct') / 100, 2),
    'despesas', coalesce((select json_object_agg(dre_linha, v) from desp), '{}'::json),
    'saldo_hoje', v_saldo,
    'receber_aberto', (select coalesce(sum(valor),0) from lancamentos where tipo='entrada' and status='PREVISTO' and excluido_em is null),
    'pagar_aberto', (select coalesce(sum(valor),0) from lancamentos where tipo='saida' and status='PREVISTO' and excluido_em is null),
    'receber_vencido', (select coalesce(sum(valor),0) from lancamentos where tipo='entrada' and status='PREVISTO' and excluido_em is null and vencimento < v_hoje),
    'pagar_vencido', (select coalesce(sum(valor),0) from lancamentos where tipo='saida' and status='PREVISTO' and excluido_em is null and vencimento < v_hoje),
    'projecao', json_build_object(
       'd30', v_saldo + (select coalesce(sum(case when tipo='entrada' then valor else -valor end),0) from lancamentos where status='PREVISTO' and excluido_em is null and vencimento <= v_hoje + 30),
       'd60', v_saldo + (select coalesce(sum(case when tipo='entrada' then valor else -valor end),0) from lancamentos where status='PREVISTO' and excluido_em is null and vencimento <= v_hoje + 60),
       'd90', v_saldo + (select coalesce(sum(case when tipo='entrada' then valor else -valor end),0) from lancamentos where status='PREVISTO' and excluido_em is null and vencimento <= v_hoje + 90)),
    'ordens_abertas', coalesce((select json_object_agg(status, n) from (select status, count(*) n from ordens where status not in ('concluida','entregue','cancelada') group by status) x), '{}'::json),
    'estoque_baixo', (select count(*) from produtos where ativo and estoque <= estoque_minimo),
    'por_dia', coalesce((select json_agg(json_build_object('dia', d, 'valor', v) order by d) from (select (data_conclusao at time zone 'America/Sao_Paulo')::date d, sum(total) v from o group by 1) x), '[]'::json),
    'top_servicos', coalesce((select json_agg(x) from (select i.descricao, sum(i.quantidade) qtd, sum(i.total) valor from ordem_itens i join o on o.id = i.ordem_id where i.tipo='servico' group by i.descricao order by 3 desc limit 5) x), '[]'::json),
    'top_pecas', coalesce((select json_agg(x) from (select i.descricao, sum(i.quantidade) qtd, sum(i.total) valor from ordem_itens i join o on o.id = i.ordem_id where i.tipo='peca' group by i.descricao order by 3 desc limit 5) x), '[]'::json),
    'por_funcionario', coalesce((select json_agg(x order by x.valor desc) from (
        select f.nome, sum(i.total) valor, count(distinct o.id) ordens from ordem_itens i join o on o.id = i.ordem_id
        join funcionarios f on f.id = coalesce(i.funcionario_id, o.responsavel_id) group by f.nome) x), '[]'::json),
    'marketing', json_build_object(
       'investimento', (select inv from mk), 'leads', (select leads from mk), 'cliques', (select cliques from mk),
       'novos_clientes', (select coalesce(sum(n),0) from novos),
       'novos_pagos', (select coalesce(sum(n),0) from novos join mkt_canais c on c.codigo = novos.origem_canal where c.pago),
       'faturamento_pago', (select coalesce(sum(o.total),0) from o left join clientes cl on cl.id = o.cliente_id
                            join mkt_canais c on c.codigo = coalesce(o.origem_canal, cl.origem_canal) where c.pago),
       'por_canal', coalesce((select json_agg(x) from (
          select c.codigo, c.nome, c.pago,
            (select coalesce(sum(investimento),0) from mkt_diario d where d.canal = c.codigo and d.data between p_ini and p_fim) investimento,
            (select coalesce(sum(leads),0) from mkt_diario d where d.canal = c.codigo and d.data between p_ini and p_fim)
              + (select count(*) from leads le where le.canal = c.codigo and le.data between p_ini and p_fim) leads,
            (select coalesce(n,0) from novos where novos.origem_canal = c.codigo) novos_clientes,
            (select coalesce(sum(o.total),0) from o left join clientes cl on cl.id = o.cliente_id where coalesce(o.origem_canal, cl.origem_canal) = c.codigo) faturamento
          from mkt_canais c where c.ativo order by c.ordem) x), '[]'::json))
  ) into r;
  return r;
end $$;

-- DRE gerencial do periodo (regime de competencia simplificado)
create or replace function public.fn_dre(p_ini date, p_fim date) returns json
language plpgsql stable security definer set search_path = public as $$
declare r json;
begin
  if not public.fn_sessao_ok() or not public.fn_acessa_tela('dre','indicadores') then raise exception 'Sem permissão.'; end if;
  with o as (select * from ordens where faturada and (data_conclusao at time zone 'America/Sao_Paulo')::date between p_ini and p_fim),
       linhas as (
         select c.codigo, c.nome, g.numero grupo, g.nome grupo_nome, g.dre_linha, sum(l.valor) valor
         from lancamentos l join categorias_financeiras c on c.id = l.categoria_id join grupos_financeiros g on g.numero = c.grupo
         where l.excluido_em is null and l.tipo = 'saida' and l.origem <> 'taxa' and g.dre_linha not in ('fora','receita') and c.codigo <> '3.01'
           and l.vencimento between p_ini and p_fim
         group by c.codigo, c.nome, g.numero, g.nome, g.dre_linha)
  select json_build_object(
    'receita_servicos_oficina', (select coalesce(sum(total_servicos),0) from o where tipo <> 'estetica'),
    'receita_estetica', (select coalesce(sum(total_servicos),0) from o where tipo = 'estetica'),
    'receita_pecas', (select coalesce(sum(total_pecas),0) from o),
    'descontos', (select coalesce(sum(desconto),0) from o),
    'imposto_estimado', round((select coalesce(sum(total),0) from o) * (select valor from parametros where chave='imposto_pct') / 100, 2),
    'imposto_lancado', (select coalesce(sum(valor),0) from linhas where codigo = '2.01'),
    'taxas_cartao', (select coalesce(sum(l.valor),0) from lancamentos l join o on o.id = l.ordem_id where l.origem='taxa' and l.excluido_em is null),
    'cmv_pecas', (select coalesce(sum(m.quantidade * coalesce(m.custo_unit,0)),0) from estoque_movimentos m join o on o.id = m.ordem_id where m.tipo='saida'),
    'linhas', coalesce((select json_agg(x order by x.codigo) from linhas x where x.codigo <> '2.01'), '[]'::json)
  ) into r;
  return r;
end $$;
