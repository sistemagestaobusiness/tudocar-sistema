-- TUDOCAR - 05 FINANCEIRO, FLUXO, CONCILIACAO E PDV (padrao Business + Drogarema + Gran Sabor)

-- ===== Cadastros financeiros =====
create table if not exists public.contas_bancarias (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  tipo text not null default 'banco' check (tipo in ('banco','caixa','cofre','aplicacao')),
  banco text, agencia text, conta text,
  saldo_inicial numeric(14,2) not null default 0,
  data_saldo_inicial date not null default current_date,
  no_fluxo boolean not null default true,
  ativa boolean not null default true,
  criado_em timestamptz not null default now()
);

create table if not exists public.grupos_financeiros (
  numero int primary key,
  nome text not null,
  dre_linha text not null check (dre_linha in ('receita','deducao','custo','pessoal','despesa','marketing','financeiro','investimento','fora'))
);

create table if not exists public.categorias_financeiras (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique,
  nome text not null,
  grupo int not null references public.grupos_financeiros(numero),
  tipo text not null check (tipo in ('receita','despesa')),
  natureza text not null default 'variavel' check (natureza in ('fixa','variavel')),
  fora_fluxo boolean not null default false,
  ativo boolean not null default true
);

create table if not exists public.feriados (
  data date primary key,
  nome text not null
);

create table if not exists public.formas_pagamento (
  codigo text primary key,
  nome text not null,
  taxa_pct numeric(5,2) not null default 0,
  prazo_dias int not null default 0,
  a_prazo boolean not null default false,  -- vira conta a receber em aberto
  conta_bancaria_id uuid references public.contas_bancarias(id) on delete set null,
  ativo boolean not null default true,
  ordem int not null default 0
);

insert into public.grupos_financeiros (numero, nome, dre_linha) values
  (1,'Receitas','receita'),(2,'Deduções da receita','deducao'),(3,'Custos (CMV)','custo'),(4,'Pessoal','pessoal'),
  (5,'Ocupação','despesa'),(6,'Administrativas','despesa'),(7,'Marketing','marketing'),(8,'Financeiras','financeiro'),
  (9,'Investimentos','investimento'),(10,'Movimentações entre contas','fora')
on conflict (numero) do nothing;

insert into public.categorias_financeiras (codigo, nome, grupo, tipo, natureza, fora_fluxo) values
  ('1.01','Serviços de oficina',1,'receita','variavel',false),
  ('1.02','Serviços de estética',1,'receita','variavel',false),
  ('1.03','Venda de peças e produtos',1,'receita','variavel',false),
  ('1.04','Outras receitas',1,'receita','variavel',false),
  ('2.01','Impostos sobre vendas (Simples)',2,'despesa','variavel',false),
  ('2.02','Taxas de cartão / maquininha',2,'despesa','variavel',false),
  ('3.01','Compra de peças e mercadorias',3,'despesa','variavel',false),
  ('3.02','Materiais e produtos de estética',3,'despesa','variavel',false),
  ('3.03','Serviços de terceiros (retífica, torno...)',3,'despesa','variavel',false),
  ('4.01','Salários',4,'despesa','fixa',false),
  ('4.02','Comissões',4,'despesa','variavel',false),
  ('4.03','Encargos (INSS, FGTS)',4,'despesa','fixa',false),
  ('4.04','Vale-transporte e benefícios',4,'despesa','fixa',false),
  ('4.05','Férias e 13º',4,'despesa','fixa',false),
  ('4.06','Pró-labore',4,'despesa','fixa',false),
  ('5.01','Aluguel',5,'despesa','fixa',false),
  ('5.02','Energia elétrica',5,'despesa','fixa',false),
  ('5.03','Água',5,'despesa','fixa',false),
  ('5.04','Internet e telefone',5,'despesa','fixa',false),
  ('6.01','Contabilidade',6,'despesa','fixa',false),
  ('6.02','Sistemas e softwares',6,'despesa','fixa',false),
  ('6.03','Manutenção e ferramentas',6,'despesa','variavel',false),
  ('6.04','Outras despesas administrativas',6,'despesa','variavel',false),
  ('7.01','Google Ads',7,'despesa','variavel',false),
  ('7.02','Meta Ads (Instagram / Facebook)',7,'despesa','variavel',false),
  ('7.03','Outros marketing (agência, brindes, impressos)',7,'despesa','variavel',false),
  ('8.01','Tarifas bancárias',8,'despesa','fixa',false),
  ('8.02','Juros e multas',8,'despesa','variavel',false),
  ('8.03','Empréstimos e financiamentos',8,'despesa','fixa',false),
  ('9.01','Equipamentos e ferramentas (investimento)',9,'despesa','variavel',false),
  ('10.01','Transferência / sangria entre contas (saída)',10,'despesa','variavel',true),
  ('10.02','Transferência / suprimento entre contas (entrada)',10,'receita','variavel',true)
on conflict (codigo) do nothing;

insert into public.contas_bancarias (nome, tipo) select 'Caixa da loja (dinheiro)', 'caixa'
where not exists (select 1 from public.contas_bancarias where tipo = 'caixa');
insert into public.contas_bancarias (nome, tipo) select 'Conta corrente principal', 'banco'
where not exists (select 1 from public.contas_bancarias where tipo = 'banco');

insert into public.formas_pagamento (codigo, nome, taxa_pct, prazo_dias, a_prazo, conta_bancaria_id, ordem) values
  ('dinheiro','Dinheiro',0,0,false,(select id from public.contas_bancarias where tipo='caixa' limit 1),1),
  ('pix','Pix',0,0,false,(select id from public.contas_bancarias where tipo='banco' limit 1),2),
  ('debito','Cartão de débito',1.50,1,false,(select id from public.contas_bancarias where tipo='banco' limit 1),3),
  ('credito','Cartão de crédito à vista',3.50,30,false,(select id from public.contas_bancarias where tipo='banco' limit 1),4),
  ('credito_parc','Cartão de crédito parcelado',4.50,30,false,(select id from public.contas_bancarias where tipo='banco' limit 1),5),
  ('boleto','Boleto',0,0,true,(select id from public.contas_bancarias where tipo='banco' limit 1),6),
  ('prazo','A prazo / fiado',0,0,true,(select id from public.contas_bancarias where tipo='banco' limit 1),7)
on conflict (codigo) do nothing;

insert into public.feriados (data, nome) values
  ('2026-12-25','Natal'),('2027-01-01','Confraternização Universal'),('2027-02-08','Carnaval'),('2027-02-09','Carnaval'),
  ('2027-03-26','Sexta-feira Santa'),('2027-04-21','Tiradentes'),('2027-05-01','Dia do Trabalho'),('2027-05-27','Corpus Christi'),
  ('2027-09-07','Independência'),('2027-10-12','Nossa Senhora Aparecida'),('2027-11-02','Finados'),('2027-11-15','Proclamação da República'),
  ('2027-11-20','Consciência Negra'),('2027-12-25','Natal')
on conflict (data) do nothing;

-- ===== Lancamentos (contas a pagar / receber / realizados) =====
create table if not exists public.recorrencias (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('entrada','saida')),
  descricao text not null,
  categoria_id uuid not null references public.categorias_financeiras(id),
  conta_bancaria_id uuid references public.contas_bancarias(id) on delete set null,
  fornecedor_id uuid references public.fornecedores(id) on delete set null,
  valor numeric(14,2) not null check (valor > 0),
  dia int not null check (dia between 1 and 31),
  inicio date not null default current_date,
  fim date,
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

create table if not exists public.lancamentos (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('entrada','saida')),
  descricao text not null,
  categoria_id uuid references public.categorias_financeiras(id),
  conta_bancaria_id uuid references public.contas_bancarias(id) on delete set null,
  valor numeric(14,2) not null check (valor > 0),
  vencimento date not null default current_date,
  data_pagamento date,
  status text not null default 'PREVISTO' check (status in ('PREVISTO','REALIZADO','CONCILIADO')),
  forma_pagamento text references public.formas_pagamento(codigo),
  cliente_id uuid references public.clientes(id) on delete set null,
  fornecedor_id uuid references public.fornecedores(id) on delete set null,
  funcionario_id uuid references public.funcionarios(id) on delete set null,
  ordem_id uuid references public.ordens(id) on delete set null,
  caixa_id uuid,
  folha_id uuid references public.folhas(id) on delete set null,
  recorrencia_id uuid references public.recorrencias(id) on delete set null,
  parcela text,
  origem text not null default 'manual' check (origem in ('manual','ordem','taxa','folha','comissao','recorrencia','caixa','extrato','marketing')),
  documento text,
  observacao text,
  excluido_em timestamptz,
  criado_por text default lower(coalesce(auth.jwt() ->> 'email','')),
  criado_em timestamptz not null default now()
);
create index if not exists lanc_venc_idx on public.lancamentos(vencimento) where excluido_em is null;
create index if not exists lanc_pag_idx on public.lancamentos(data_pagamento) where excluido_em is null;
create index if not exists lanc_ordem_idx on public.lancamentos(ordem_id);

create table if not exists public.extrato_linhas (
  id uuid primary key default gen_random_uuid(),
  conta_bancaria_id uuid not null references public.contas_bancarias(id) on delete cascade,
  fitid text not null,
  data date not null,
  valor numeric(14,2) not null,       -- com sinal: credito +, debito -
  descricao text,
  documento text,
  lancamento_id uuid unique references public.lancamentos(id) on delete set null,
  ignorada boolean not null default false,
  importado_por text default lower(coalesce(auth.jwt() ->> 'email','')),
  importado_em timestamptz not null default now(),
  unique (conta_bancaria_id, fitid)
);

create table if not exists public.estornos (
  id uuid primary key default gen_random_uuid(),
  lancamento_id uuid references public.lancamentos(id) on delete set null,
  antes jsonb not null,
  motivo text not null,
  por text default lower(coalesce(auth.jwt() ->> 'email','')),
  em timestamptz not null default now()
);

-- ===== PDV =====
create table if not exists public.caixas (
  id uuid primary key default gen_random_uuid(),
  numero bigserial unique,
  operador_id uuid references public.usuarios(id) on delete set null,
  operador_nome text,
  conta_bancaria_id uuid not null references public.contas_bancarias(id),
  fundo_troco numeric(12,2) not null default 0,
  aberto_em timestamptz not null default now(),
  status text not null default 'ABERTO' check (status in ('ABERTO','FECHADO')),
  fechado_em timestamptz,
  contado jsonb,     -- {forma: valor} informado as cegas
  esperado jsonb,    -- calculado no fechamento
  diferenca numeric(12,2),
  observacao text
);
create unique index if not exists caixa_aberto_por_operador on public.caixas(operador_id) where status = 'ABERTO';

create table if not exists public.caixa_movimentos (
  id uuid primary key default gen_random_uuid(),
  caixa_id uuid not null references public.caixas(id) on delete cascade,
  tipo text not null check (tipo in ('sangria','suprimento')),
  valor numeric(12,2) not null check (valor > 0),
  motivo text,
  destino_conta_id uuid references public.contas_bancarias(id),
  por text default lower(coalesce(auth.jwt() ->> 'email','')),
  em timestamptz not null default now()
);

create table if not exists public.ordem_pagamentos (
  id uuid primary key default gen_random_uuid(),
  ordem_id uuid not null references public.ordens(id) on delete cascade,
  forma text not null references public.formas_pagamento(codigo),
  valor numeric(12,2) not null check (valor > 0),
  parcelas int not null default 1 check (parcelas between 1 and 24),
  vencimento date,          -- para boleto / a prazo
  caixa_id uuid references public.caixas(id) on delete set null,
  criado_em timestamptz not null default now()
);
create index if not exists ordpag_ordem_idx on public.ordem_pagamentos(ordem_id);

alter table public.lancamentos drop constraint if exists lancamentos_caixa_fk;
alter table public.lancamentos add constraint lancamentos_caixa_fk foreign key (caixa_id) references public.caixas(id) on delete set null;

-- Origem do cliente / da ordem (marketing) - colunas usadas no 06
alter table public.ordens add column if not exists caixa_id uuid references public.caixas(id) on delete set null;

-- ===== Funcoes utilitarias =====
create or replace function public.fn_dia_util(p_data date) returns date
language plpgsql stable set search_path = public as $$
declare d date := p_data;
begin
  while extract(dow from d) in (0,6) or exists (select 1 from public.feriados f where f.data = d) loop
    d := d + 1;
  end loop;
  return d;
end $$;

create or replace function public.fn_categoria(p_codigo text) returns uuid
language sql stable set search_path = public as $$ select id from public.categorias_financeiras where codigo = p_codigo; $$;

-- Lancamento: pago => REALIZADO; sem pagamento => PREVISTO; conciliado so por funcao
create or replace function public.trg_lancamento_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and old.status = 'CONCILIADO' and coalesce(current_setting('tc.conciliacao', true),'') <> 'on' then
    if new.valor <> old.valor or new.data_pagamento is distinct from old.data_pagamento or new.conta_bancaria_id is distinct from old.conta_bancaria_id
       or new.tipo <> old.tipo or new.excluido_em is distinct from old.excluido_em then
      raise exception 'Lançamento conciliado com o extrato: desfaça a conciliação antes de alterar.';
    end if;
  end if;
  if tg_op = 'UPDATE' and old.status in ('REALIZADO','CONCILIADO') and new.status = 'PREVISTO'
     and coalesce(current_setting('tc.estorno', true),'') <> 'on' and coalesce(current_setting('tc.conciliacao', true),'') <> 'on' then
    raise exception 'Para desfazer uma baixa use Estornar (com motivo).';
  end if;
  if new.status <> 'CONCILIADO' then
    if new.data_pagamento is not null then
      if new.conta_bancaria_id is null then raise exception 'Informe a conta/caixa do pagamento.'; end if;
      new.status := 'REALIZADO';
    else
      new.status := 'PREVISTO';
    end if;
  end if;
  if new.categoria_id is null and new.origem = 'manual' then raise exception 'Informe a categoria.'; end if;
  return new;
end $$;

drop trigger if exists lancamento_before on public.lancamentos;
create trigger lancamento_before before insert or update on public.lancamentos
  for each row execute function public.trg_lancamento_before();

-- Nao se apaga lancamento baixado: exclusao logica so de previstos
create or replace function public.trg_lancamento_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.status <> 'PREVISTO' and coalesce(current_setting('tc.sistema', true),'') <> 'on' then
    raise exception 'Lançamento baixado não pode ser apagado. Estorne antes.';
  end if;
  return old;
end $$;

drop trigger if exists lancamento_delete on public.lancamentos;
create trigger lancamento_delete before delete on public.lancamentos
  for each row execute function public.trg_lancamento_delete();

-- Estorno de baixa (motivo obrigatorio, guarda copia)
create or replace function public.fn_estornar_baixa(p_lancamento uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
declare l record;
begin
  if not public.fn_sessao_ok() or not public.fn_acessa_tela('financeiro','caixa') then raise exception 'Sem permissão.'; end if;
  if length(trim(coalesce(p_motivo,''))) < 5 then raise exception 'Escreva o motivo do estorno (mínimo 5 letras).'; end if;
  select * into l from public.lancamentos where id = p_lancamento for update;
  if l.id is null then raise exception 'Lançamento não encontrado.'; end if;
  if l.status = 'CONCILIADO' then raise exception 'Está conciliado com o extrato. Desfaça a conciliação antes.'; end if;
  if l.status <> 'REALIZADO' then raise exception 'Este lançamento não está baixado.'; end if;
  insert into public.estornos (lancamento_id, antes, motivo) values (l.id, to_jsonb(l), trim(p_motivo));
  perform set_config('tc.estorno','on', true);
  update public.lancamentos set data_pagamento = null where id = l.id;
  perform set_config('tc.estorno','off', true);
end $$;

-- ===== Recorrencias =====
create or replace function public.fn_gerar_recorrencias(p_ate date) returns int
language plpgsql security definer set search_path = public as $$
declare r record; m date; v_venc date; n int := 0;
begin
  if not public.fn_sessao_ok() or not public.fn_acessa_tela('financeiro') then raise exception 'Sem permissão.'; end if;
  for r in select * from public.recorrencias where ativo loop
    m := date_trunc('month', greatest(r.inicio, current_date))::date;
    while m <= least(p_ate, coalesce(r.fim, p_ate)) loop
      v_venc := public.fn_dia_util(least(m + (r.dia - 1), (m + interval '1 month' - interval '1 day')::date));
      if v_venc >= r.inicio and not exists (select 1 from public.lancamentos l where l.recorrencia_id = r.id
             and date_trunc('month', l.vencimento) = date_trunc('month', v_venc) and l.excluido_em is null) then
        insert into public.lancamentos (tipo, descricao, categoria_id, conta_bancaria_id, fornecedor_id, valor, vencimento, recorrencia_id, origem, parcela)
        values (r.tipo, r.descricao, r.categoria_id, r.conta_bancaria_id, r.fornecedor_id, r.valor, v_venc, r.id, 'recorrencia', to_char(m,'MM/YYYY'));
        n := n + 1;
      end if;
      m := (m + interval '1 month')::date;
    end loop;
  end loop;
  return n;
end $$;

-- ===== Conciliacao =====
create or replace function public.fn_conciliar(p_linha uuid, p_lancamento uuid) returns void
language plpgsql security definer set search_path = public as $$
declare e record; l record;
begin
  if not public.fn_sessao_ok() or not public.fn_acessa_tela('conciliacao') then raise exception 'Sem permissão.'; end if;
  select * into e from public.extrato_linhas where id = p_linha for update;
  select * into l from public.lancamentos where id = p_lancamento for update;
  if e.id is null or l.id is null then raise exception 'Linha ou lançamento não encontrado.'; end if;
  if e.lancamento_id is not null then raise exception 'Esta linha do extrato já está conciliada.'; end if;
  if l.status = 'CONCILIADO' then raise exception 'Este lançamento já está conciliado.'; end if;
  if l.excluido_em is not null then raise exception 'Lançamento excluído.'; end if;
  if (e.valor > 0 and l.tipo <> 'entrada') or (e.valor < 0 and l.tipo <> 'saida') then
    raise exception 'O sinal não bate: crédito no extrato só concilia com entrada; débito só com saída.'; end if;
  if abs(abs(e.valor) - l.valor) > 0.009 then
    raise exception 'Valores diferentes (extrato %, lançamento %). Ajuste o lançamento ou divida a linha.', abs(e.valor), l.valor; end if;
  perform set_config('tc.conciliacao','on', true);
  update public.lancamentos set status = 'CONCILIADO', data_pagamento = e.data, conta_bancaria_id = e.conta_bancaria_id where id = l.id;
  update public.extrato_linhas set lancamento_id = l.id, ignorada = false where id = e.id;
  perform set_config('tc.conciliacao','off', true);
end $$;

create or replace function public.fn_desconciliar(p_linha uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_lanc uuid;
begin
  if not public.fn_sessao_ok() or not public.fn_acessa_tela('conciliacao') then raise exception 'Sem permissão.'; end if;
  select lancamento_id into v_lanc from public.extrato_linhas where id = p_linha for update;
  if v_lanc is null then return; end if;
  perform set_config('tc.conciliacao','on', true);
  update public.extrato_linhas set lancamento_id = null where id = p_linha;
  update public.lancamentos set status = 'REALIZADO' where id = v_lanc;  -- trigger mantem REALIZADO pois tem data
  perform set_config('tc.conciliacao','off', true);
end $$;

-- Linha sem par vira lancamento ja conciliado
create or replace function public.fn_extrato_criar_lancamento(p_linha uuid, p_categoria uuid, p_descricao text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare e record; v_id uuid;
begin
  if not public.fn_sessao_ok() or not public.fn_acessa_tela('conciliacao') then raise exception 'Sem permissão.'; end if;
  select * into e from public.extrato_linhas where id = p_linha for update;
  if e.lancamento_id is not null then raise exception 'Linha já conciliada.'; end if;
  insert into public.lancamentos (tipo, descricao, categoria_id, conta_bancaria_id, valor, vencimento, data_pagamento, origem, documento)
  values (case when e.valor > 0 then 'entrada' else 'saida' end, coalesce(nullif(p_descricao,''), e.descricao, 'Extrato'),
          p_categoria, e.conta_bancaria_id, abs(e.valor), e.data, e.data, 'extrato', e.documento)
  returning id into v_id;
  perform public.fn_conciliar(p_linha, v_id);
  return v_id;
end $$;

-- Sugestoes (regras do Business): 1) mesmo dia e valor  2) mesmo valor ate 5 dias
create or replace function public.fn_conciliacao_sugestoes(p_conta uuid, p_ini date, p_fim date)
returns table (linha_id uuid, lancamento_id uuid, regra text, dias int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.fn_sessao_ok() or not public.fn_acessa_tela('conciliacao') then raise exception 'Sem permissão.'; end if;
  return query
  with linhas as (
    select * from public.extrato_linhas e where e.conta_bancaria_id = p_conta and e.data between p_ini and p_fim
      and e.lancamento_id is null and not e.ignorada
  ), cand as (
    select e.id lid, l.id lanc,
           abs(coalesce(l.data_pagamento, l.vencimento) - e.data) d,
           row_number() over (partition by e.id order by abs(coalesce(l.data_pagamento, l.vencimento) - e.data), l.criado_em) rn_e
    from linhas e
    join public.lancamentos l on l.excluido_em is null and l.status <> 'CONCILIADO'
      and l.tipo = case when e.valor > 0 then 'entrada' else 'saida' end
      and round(l.valor,2) = round(abs(e.valor),2)
      and abs(coalesce(l.data_pagamento, l.vencimento) - e.data) <= 5
      and (l.conta_bancaria_id is null or l.conta_bancaria_id = e.conta_bancaria_id)
  ), uma as (
    select c.*, row_number() over (partition by c.lanc order by c.d) rn_l from cand c where c.rn_e = 1
  )
  select u.lid, u.lanc, case when u.d = 0 then 'Mesmo dia e valor' else 'Mesmo valor, ' || u.d || ' dia(s) de diferença' end, u.d::int
  from uma u where u.rn_l = 1;
end $$;

-- Saldo de uma conta em uma data (saldo inicial + realizados)
create or replace function public.fn_saldo_conta(p_conta uuid, p_data date) returns numeric
language sql stable security definer set search_path = public as $$
  select c.saldo_inicial + coalesce((select sum(case when l.tipo = 'entrada' then l.valor else -l.valor end)
     from public.lancamentos l where l.conta_bancaria_id = c.id and l.excluido_em is null
       and l.data_pagamento is not null and l.data_pagamento > c.data_saldo_inicial and l.data_pagamento <= p_data), 0)
  from public.contas_bancarias c where c.id = p_conta;
$$;

-- Fluxo de caixa diario: realizado ate hoje, previsto a partir de hoje (vencidos em aberto entram hoje)
create or replace function public.fn_fluxo_caixa(p_ini date, p_fim date)
returns table (dia date, entradas numeric, saidas numeric, saldo numeric, previsto boolean)
language plpgsql stable security definer set search_path = public as $$
declare v_hoje date := (now() at time zone 'America/Sao_Paulo')::date; v_saldo numeric;
begin
  if not public.fn_sessao_ok() or not public.fn_acessa_tela('fluxo','financeiro','indicadores') then raise exception 'Sem permissão.'; end if;
  select coalesce(sum(public.fn_saldo_conta(c.id, p_ini - 1)),0) into v_saldo
    from public.contas_bancarias c where c.ativa and c.no_fluxo;
  return query
  with mov as (
    select case when l.data_pagamento is not null then l.data_pagamento
                when l.vencimento < v_hoje then v_hoje else l.vencimento end d,
           l.tipo, l.valor
    from public.lancamentos l
    left join public.categorias_financeiras cf on cf.id = l.categoria_id
    left join public.contas_bancarias cb on cb.id = l.conta_bancaria_id
    where l.excluido_em is null and coalesce(cf.fora_fluxo,false) = false
      and (l.data_pagamento is not null and coalesce(cb.no_fluxo,true) or l.data_pagamento is null)
  ), dias as (select generate_series(p_ini, p_fim, interval '1 day')::date d)
  select x.d, x.e, x.s,
         v_saldo + sum(x.e - x.s) over (order by x.d),
         x.d >= v_hoje
  from (select dd.d, coalesce(sum(m.valor) filter (where m.tipo='entrada'),0) e,
               coalesce(sum(m.valor) filter (where m.tipo='saida'),0) s
        from dias dd left join mov m on m.d = dd.d group by dd.d) x
  order by x.d;
end $$;

-- ===== Caixa do PDV =====
create or replace function public.fn_caixa_abrir(p_fundo numeric, p_conta uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_conta uuid := coalesce(p_conta, (select id from public.contas_bancarias where tipo='caixa' and ativa limit 1));
begin
  if not public.fn_sessao_ok() or not public.fn_acessa_tela('pdv','caixa') then raise exception 'Sem permissão.'; end if;
  if exists (select 1 from public.caixas where operador_id = auth.uid() and status = 'ABERTO') then
    raise exception 'Você já tem um caixa aberto.'; end if;
  insert into public.caixas (operador_id, operador_nome, conta_bancaria_id, fundo_troco)
  values (auth.uid(), (select nome from public.usuarios where id = auth.uid()), v_conta, coalesce(p_fundo,0))
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.fn_caixa_movimento(p_caixa uuid, p_tipo text, p_valor numeric, p_motivo text, p_destino uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare c record; v_dest uuid;
begin
  if not public.fn_sessao_ok() or not public.fn_acessa_tela('pdv','caixa') then raise exception 'Sem permissão.'; end if;
  select * into c from public.caixas where id = p_caixa;
  if c.status <> 'ABERTO' then raise exception 'Caixa fechado.'; end if;
  insert into public.caixa_movimentos (caixa_id, tipo, valor, motivo, destino_conta_id) values (p_caixa, p_tipo, p_valor, p_motivo, p_destino);
  v_dest := coalesce(p_destino, (select id from public.contas_bancarias where tipo in ('cofre','banco') and ativa order by tipo='cofre' desc limit 1));
  if p_tipo = 'sangria' then
    insert into public.lancamentos (tipo, descricao, categoria_id, conta_bancaria_id, valor, vencimento, data_pagamento, caixa_id, origem)
    values ('saida', 'Sangria caixa #' || c.numero || coalesce(' - ' || p_motivo,''), public.fn_categoria('10.01'), c.conta_bancaria_id, p_valor, current_date, current_date, p_caixa, 'caixa');
    if v_dest is not null then
      insert into public.lancamentos (tipo, descricao, categoria_id, conta_bancaria_id, valor, vencimento, data_pagamento, caixa_id, origem)
      values ('entrada', 'Sangria caixa #' || c.numero, public.fn_categoria('10.02'), v_dest, p_valor, current_date, current_date, p_caixa, 'caixa');
    end if;
  else
    insert into public.lancamentos (tipo, descricao, categoria_id, conta_bancaria_id, valor, vencimento, data_pagamento, caixa_id, origem)
    values ('entrada', 'Suprimento caixa #' || c.numero || coalesce(' - ' || p_motivo,''), public.fn_categoria('10.02'), c.conta_bancaria_id, p_valor, current_date, current_date, p_caixa, 'caixa');
  end if;
end $$;

-- Fechamento as cegas: operador informa o contado; o sistema calcula o esperado e a diferenca
create or replace function public.fn_caixa_fechar(p_caixa uuid, p_contado jsonb, p_obs text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c record; v_esp jsonb; v_din numeric; v_dif numeric;
begin
  if not public.fn_sessao_ok() or not public.fn_acessa_tela('pdv','caixa') then raise exception 'Sem permissão.'; end if;
  select * into c from public.caixas where id = p_caixa for update;
  if c.status <> 'ABERTO' then raise exception 'Caixa já fechado.'; end if;
  if c.operador_id <> auth.uid() and not public.fn_acessa_tela('caixa') then raise exception 'Só o operador ou quem gerencia caixas.'; end if;
  select coalesce(jsonb_object_agg(forma, total), '{}'::jsonb) into v_esp from (
    select p.forma, sum(p.valor) total from public.ordem_pagamentos p join public.ordens o on o.id = p.ordem_id
    where p.caixa_id = p_caixa and o.faturada group by p.forma) x;
  v_din := c.fundo_troco + coalesce((v_esp->>'dinheiro')::numeric,0)
         + coalesce((select sum(valor) from public.caixa_movimentos where caixa_id = p_caixa and tipo='suprimento'),0)
         - coalesce((select sum(valor) from public.caixa_movimentos where caixa_id = p_caixa and tipo='sangria'),0);
  v_esp := v_esp || jsonb_build_object('dinheiro', v_din);
  select coalesce(sum(coalesce((p_contado->>k)::numeric,0) - coalesce((v_esp->>k)::numeric,0)),0) into v_dif
  from (select jsonb_object_keys(v_esp || p_contado) k) ks;
  update public.caixas set status='FECHADO', fechado_em = now(), contado = p_contado, esperado = v_esp, diferenca = round(v_dif,2), observacao = p_obs
  where id = p_caixa;
  return jsonb_build_object('esperado', v_esp, 'contado', p_contado, 'diferenca', round(v_dif,2));
end $$;

-- ===== Faturamento da ordem (reescrito para lancamentos + pagamentos) =====
create or replace function public.trg_pagamentos_bloqueio() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select faturada from public.ordens where id = coalesce(new.ordem_id, old.ordem_id)) then
    raise exception 'Ordem já concluída: reabra a ordem para alterar os pagamentos.';
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists pagamentos_bloqueio on public.ordem_pagamentos;
create trigger pagamentos_bloqueio before insert or update or delete on public.ordem_pagamentos
  for each row execute function public.trg_pagamentos_bloqueio();

create or replace function public.trg_ordem_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_pago numeric;
begin
  new.total := greatest(new.total_servicos + new.total_pecas - coalesce(new.desconto,0), 0);

  if new.status in ('concluida','entregue') and not new.faturada then
    if not exists (select 1 from public.ordem_itens where ordem_id = new.id) then
      raise exception 'Inclua ao menos um item antes de concluir.';
    end if;
    select coalesce(sum(valor),0) into v_pago from public.ordem_pagamentos where ordem_id = new.id;
    if v_pago > new.total + 0.009 then
      raise exception 'Pagamentos (%) maiores que o total da ordem (%). Corrija os pagamentos (troco não entra).', v_pago, new.total;
    end if;
    new.faturada := true;
    new.data_conclusao := coalesce(new.data_conclusao, now());
  elsif tg_op = 'UPDATE' and old.faturada and new.status not in ('concluida','entregue') then
    if exists (select 1 from public.lancamentos where ordem_id = new.id and status <> 'PREVISTO' and excluido_em is null) then
      raise exception 'Esta ordem tem recebimentos baixados. Use "Cancelar/Reabrir com estorno" ou estorne no Financeiro antes.';
    end if;
    if exists (select 1 from public.comissoes where ordem_id = new.id and folha_id is not null) then
      raise exception 'As comissões desta ordem já entraram em uma folha fechada. Reabra a folha antes.';
    end if;
    new.faturada := false;
    new.data_conclusao := null;
  end if;
  return new;
end $$;

create or replace function public.trg_ordem_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  it record; p record; f record;
  v_func uuid; v_pct numeric; v_rotulo text; v_cat_serv uuid; v_cat_peca uuid;
  v_base numeric; v_serv numeric; v_parc numeric; v_i int; v_venc date; v_pago_total numeric := 0; v_resto numeric;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date; v_conta uuid; v_realizado boolean;
begin
  if new.faturada and (tg_op = 'INSERT' or not old.faturada) then
    v_rotulo := case new.tipo when 'balcao' then 'Venda #' when 'estetica' then 'Estética #' else 'OS #' end || new.numero;
    v_cat_serv := public.fn_categoria(case when new.tipo = 'estetica' then '1.02' else '1.01' end);
    v_cat_peca := public.fn_categoria('1.03');
    v_base := new.total_servicos + new.total_pecas;

    -- baixa de estoque
    insert into public.estoque_movimentos (produto_id, tipo, quantidade, custo_unit, ordem_id, observacao)
    select i.produto_id, 'saida', i.quantidade, pr.custo, new.id, v_rotulo
    from public.ordem_itens i join public.produtos pr on pr.id = i.produto_id
    where i.ordem_id = new.id and i.tipo = 'peca' and i.produto_id is not null;

    -- recebimentos: cada pagamento vira lancamento(s), dividido entre servico e peca para a DRE
    for p in select * from public.ordem_pagamentos where ordem_id = new.id loop
      select * into f from public.formas_pagamento where codigo = p.forma;
      v_pago_total := v_pago_total + p.valor;
      v_conta := case when p.forma = 'dinheiro' and p.caixa_id is not null
                      then (select conta_bancaria_id from public.caixas where id = p.caixa_id) else f.conta_bancaria_id end;
      for v_i in 1..p.parcelas loop
        v_parc := case when v_i < p.parcelas then round(p.valor / p.parcelas, 2) else p.valor - round(p.valor / p.parcelas, 2) * (p.parcelas - 1) end;
        if f.a_prazo then
          v_venc := coalesce(p.vencimento, v_hoje + 30) + (v_i - 1) * 30; v_realizado := false;
        else
          v_venc := public.fn_dia_util(v_hoje + f.prazo_dias + (v_i - 1) * 30);
          v_realizado := f.prazo_dias = 0;
        end if;
        v_serv := case when v_base > 0 then round(v_parc * new.total_servicos / v_base, 2) else 0 end;
        if v_serv > 0 then
          insert into public.lancamentos (tipo, descricao, categoria_id, conta_bancaria_id, valor, vencimento, data_pagamento, forma_pagamento, cliente_id, ordem_id, caixa_id, origem, parcela)
          values ('entrada', v_rotulo || ' - serviços', v_cat_serv, v_conta, v_serv, v_venc, case when v_realizado then v_hoje end, p.forma, new.cliente_id, new.id, p.caixa_id, 'ordem',
                  case when p.parcelas > 1 then v_i || '/' || p.parcelas end);
        end if;
        if v_parc - v_serv > 0 then
          insert into public.lancamentos (tipo, descricao, categoria_id, conta_bancaria_id, valor, vencimento, data_pagamento, forma_pagamento, cliente_id, ordem_id, caixa_id, origem, parcela)
          values ('entrada', v_rotulo || ' - peças', v_cat_peca, v_conta, v_parc - v_serv, v_venc, case when v_realizado then v_hoje end, p.forma, new.cliente_id, new.id, p.caixa_id, 'ordem',
                  case when p.parcelas > 1 then v_i || '/' || p.parcelas end);
        end if;
        if f.taxa_pct > 0 then
          insert into public.lancamentos (tipo, descricao, categoria_id, conta_bancaria_id, valor, vencimento, data_pagamento, forma_pagamento, ordem_id, origem, parcela)
          values ('saida', 'Taxa ' || f.nome || ' - ' || v_rotulo, public.fn_categoria('2.02'), v_conta, round(v_parc * f.taxa_pct / 100, 2), v_venc,
                  case when v_realizado then v_hoje end, p.forma, new.id, 'taxa', case when p.parcelas > 1 then v_i || '/' || p.parcelas end);
        end if;
      end loop;
    end loop;

    -- sem pagamento informado (ou parcial): saldo fica a receber
    v_resto := new.total - v_pago_total;
    if v_resto > 0.009 then
      v_serv := case when v_base > 0 then round(v_resto * new.total_servicos / v_base, 2) else 0 end;
      if v_serv > 0 then
        insert into public.lancamentos (tipo, descricao, categoria_id, valor, vencimento, cliente_id, ordem_id, origem, forma_pagamento)
        values ('entrada', v_rotulo || ' - serviços (a receber)', v_cat_serv, v_serv, v_hoje, new.cliente_id, new.id, 'ordem', 'prazo');
      end if;
      if v_resto - v_serv > 0 then
        insert into public.lancamentos (tipo, descricao, categoria_id, valor, vencimento, cliente_id, ordem_id, origem, forma_pagamento)
        values ('entrada', v_rotulo || ' - peças (a receber)', v_cat_peca, v_resto - v_serv, v_hoje, new.cliente_id, new.id, 'ordem', 'prazo');
      end if;
    end if;

    -- comissoes
    for it in select * from public.ordem_itens where ordem_id = new.id loop
      v_func := coalesce(it.funcionario_id, new.responsavel_id);
      continue when v_func is null;
      select case when it.tipo = 'servico' then comissao_servico_pct else comissao_peca_pct end
        into v_pct from public.funcionarios_pagamento where funcionario_id = v_func;
      continue when coalesce(v_pct,0) <= 0;
      insert into public.comissoes (funcionario_id, ordem_id, ordem_item_id, tipo, base, percentual, valor, competencia)
      values (v_func, new.id, it.id, it.tipo, it.total, v_pct, round(it.total * v_pct / 100, 2),
              date_trunc('month', coalesce(new.data_conclusao, now()))::date);
    end loop;

  elsif tg_op = 'UPDATE' and old.faturada and not new.faturada then
    -- estoque nunca se apaga: estorno e um movimento contrario (padrao Gran Sabor)
    insert into public.estoque_movimentos (produto_id, tipo, quantidade, custo_unit, ordem_id, observacao)
    select m.produto_id, 'entrada', sum(case when m.tipo='saida' then m.quantidade else -m.quantidade end), null, new.id,
           'Estorno ' || case new.tipo when 'balcao' then 'Venda #' when 'estetica' then 'Estética #' else 'OS #' end || new.numero
    from public.estoque_movimentos m
    where m.ordem_id = new.id and (m.tipo = 'saida' or (m.tipo = 'entrada' and m.observacao like 'Estorno %'))
    group by m.produto_id
    having sum(case when m.tipo='saida' then m.quantidade else -m.quantidade end) > 0;
    perform set_config('tc.sistema','on', true);
    delete from public.lancamentos where ordem_id = new.id and status = 'PREVISTO';
    perform set_config('tc.sistema','off', true);
    delete from public.comissoes where ordem_id = new.id and folha_id is null;
  end if;
  return null;
end $$;

-- Cancelar ou reabrir com estorno automatico dos recebimentos baixados (nao conciliados)
create or replace function public.fn_ordem_reabrir(p_ordem uuid, p_novo_status text, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
declare l record;
begin
  if not public.fn_sessao_ok() or not public.fn_acessa_tela('ordens','pdv') then raise exception 'Sem permissão.'; end if;
  if p_novo_status not in ('aberta','cancelada') then raise exception 'Status inválido.'; end if;
  if length(trim(coalesce(p_motivo,''))) < 5 then raise exception 'Escreva o motivo (mínimo 5 letras).'; end if;
  if exists (select 1 from public.lancamentos where ordem_id = p_ordem and status = 'CONCILIADO' and excluido_em is null) then
    raise exception 'Há recebimento desta ordem conciliado com o extrato. Desfaça a conciliação antes.'; end if;
  for l in select * from public.lancamentos where ordem_id = p_ordem and status = 'REALIZADO' and excluido_em is null loop
    insert into public.estornos (lancamento_id, antes, motivo) values (l.id, to_jsonb(l), 'Ordem ' || p_novo_status || ': ' || trim(p_motivo));
    perform set_config('tc.estorno','on', true);
    update public.lancamentos set data_pagamento = null where id = l.id;
    perform set_config('tc.estorno','off', true);
  end loop;
  update public.ordens set status = p_novo_status,
    observacoes = concat_ws(E'\n', observacoes, to_char(now() at time zone 'America/Sao_Paulo','DD/MM/YYYY HH24:MI') || ' ' || p_novo_status || ': ' || trim(p_motivo))
  where id = p_ordem;
end $$;

-- Remove a tabela "contas" da v1 (substituida por lancamentos)
drop table if exists public.contas cascade;
