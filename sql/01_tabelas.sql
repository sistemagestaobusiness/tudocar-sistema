-- TUDOCAR - 01 TABELAS
create extension if not exists pgcrypto;

-- Usuarios do sistema
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  nome text not null default '',
  email text,
  papel text not null default 'atendente' check (papel in ('admin','gerente','atendente')),
  ativo boolean not null default false,
  created_at timestamptz not null default now()
);

-- Funcionarios (dados visiveis a todos)
create table if not exists public.funcionarios (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  cargo text,
  setor text not null default 'oficina' check (setor in ('oficina','estetica','autopecas','administrativo')),
  telefone text,
  admissao date,
  ativo boolean not null default true,
  created_at timestamptz not null default now()
);

-- Remuneracao (somente gestores)
create table if not exists public.funcionarios_pagamento (
  funcionario_id uuid primary key references public.funcionarios(id) on delete cascade,
  cpf text,
  pix text,
  salario_base numeric(12,2) not null default 0,
  comissao_servico_pct numeric(5,2) not null default 0,
  comissao_peca_pct numeric(5,2) not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists public.clientes (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  cpf_cnpj text,
  telefone text,
  email text,
  endereco text,
  observacoes text,
  created_at timestamptz not null default now()
);

create table if not exists public.veiculos (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.clientes(id) on delete cascade,
  placa text not null,
  marca text,
  modelo text,
  ano text,
  cor text,
  km integer,
  created_at timestamptz not null default now()
);
create index if not exists veiculos_cliente_idx on public.veiculos(cliente_id);

create table if not exists public.fornecedores (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  cnpj text,
  telefone text,
  email text,
  created_at timestamptz not null default now()
);

create table if not exists public.produtos (
  id uuid primary key default gen_random_uuid(),
  codigo text,
  descricao text not null,
  categoria text,
  unidade text not null default 'UN',
  custo numeric(12,2) not null default 0,
  preco_venda numeric(12,2) not null default 0,
  estoque numeric(12,3) not null default 0,
  estoque_minimo numeric(12,3) not null default 0,
  ativo boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.servicos (
  id uuid primary key default gen_random_uuid(),
  descricao text not null,
  setor text not null default 'oficina' check (setor in ('oficina','estetica')),
  preco numeric(12,2) not null default 0,
  duracao_min integer,
  ativo boolean not null default true,
  created_at timestamptz not null default now()
);

-- Ordens de servico / agendamentos de estetica / vendas de balcao
create table if not exists public.ordens (
  id uuid primary key default gen_random_uuid(),
  numero bigserial unique,
  tipo text not null default 'oficina' check (tipo in ('oficina','estetica','balcao')),
  status text not null default 'aberta' check (status in ('orcamento','agendada','aberta','em_execucao','aguardando_peca','concluida','entregue','cancelada')),
  cliente_id uuid references public.clientes(id) on delete set null,
  veiculo_id uuid references public.veiculos(id) on delete set null,
  responsavel_id uuid references public.funcionarios(id) on delete set null,
  data_abertura timestamptz not null default now(),
  data_agendada timestamptz,
  data_conclusao timestamptz,
  km integer,
  problema text,
  observacoes text,
  desconto numeric(12,2) not null default 0,
  total_servicos numeric(12,2) not null default 0,
  total_pecas numeric(12,2) not null default 0,
  total numeric(12,2) not null default 0,
  forma_pagamento text,
  faturada boolean not null default false,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists ordens_status_idx on public.ordens(status);
create index if not exists ordens_cliente_idx on public.ordens(cliente_id);

create table if not exists public.ordem_itens (
  id uuid primary key default gen_random_uuid(),
  ordem_id uuid not null references public.ordens(id) on delete cascade,
  tipo text not null check (tipo in ('servico','peca')),
  produto_id uuid references public.produtos(id) on delete set null,
  servico_id uuid references public.servicos(id) on delete set null,
  funcionario_id uuid references public.funcionarios(id) on delete set null,
  descricao text not null,
  quantidade numeric(12,3) not null default 1 check (quantidade > 0),
  valor_unit numeric(12,2) not null default 0,
  total numeric(12,2) generated always as (round(quantidade * valor_unit, 2)) stored,
  created_at timestamptz not null default now()
);
create index if not exists ordem_itens_ordem_idx on public.ordem_itens(ordem_id);

create table if not exists public.estoque_movimentos (
  id uuid primary key default gen_random_uuid(),
  produto_id uuid not null references public.produtos(id) on delete cascade,
  tipo text not null check (tipo in ('entrada','saida','ajuste')),
  quantidade numeric(12,3) not null, -- entrada/saida: positivo; ajuste: +/- diferenca
  custo_unit numeric(12,2),
  fornecedor_id uuid references public.fornecedores(id) on delete set null,
  ordem_id uuid references public.ordens(id) on delete set null,
  observacao text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists estmov_produto_idx on public.estoque_movimentos(produto_id);

create table if not exists public.folhas (
  id uuid primary key default gen_random_uuid(),
  competencia date not null unique, -- sempre dia 1 do mes
  status text not null default 'aberta' check (status in ('aberta','fechada')),
  fechada_em timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.folha_itens (
  id uuid primary key default gen_random_uuid(),
  folha_id uuid not null references public.folhas(id) on delete cascade,
  funcionario_id uuid not null references public.funcionarios(id) on delete cascade,
  salario_base numeric(12,2) not null default 0,
  comissoes numeric(12,2) not null default 0,
  horas_extras numeric(12,2) not null default 0,
  outros_proventos numeric(12,2) not null default 0,
  inss numeric(12,2) not null default 0,
  irrf numeric(12,2) not null default 0,
  adiantamentos numeric(12,2) not null default 0,
  outros_descontos numeric(12,2) not null default 0,
  liquido numeric(12,2) generated always as (
    salario_base + comissoes + horas_extras + outros_proventos - inss - irrf - adiantamentos - outros_descontos
  ) stored,
  unique (folha_id, funcionario_id)
);

create table if not exists public.comissoes (
  id uuid primary key default gen_random_uuid(),
  funcionario_id uuid not null references public.funcionarios(id) on delete cascade,
  ordem_id uuid references public.ordens(id) on delete cascade,
  ordem_item_id uuid references public.ordem_itens(id) on delete set null,
  tipo text not null check (tipo in ('servico','peca')),
  base numeric(12,2) not null,
  percentual numeric(5,2) not null,
  valor numeric(12,2) not null,
  competencia date not null,
  folha_id uuid references public.folhas(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists comissoes_comp_idx on public.comissoes(competencia);

create table if not exists public.contas (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('receber','pagar')),
  descricao text not null,
  categoria text,
  cliente_id uuid references public.clientes(id) on delete set null,
  fornecedor_id uuid references public.fornecedores(id) on delete set null,
  funcionario_id uuid references public.funcionarios(id) on delete set null,
  ordem_id uuid references public.ordens(id) on delete set null,
  folha_id uuid references public.folhas(id) on delete set null,
  valor numeric(12,2) not null check (valor >= 0),
  vencimento date not null default current_date,
  pago boolean not null default false,
  data_pagamento date,
  forma_pagamento text,
  created_at timestamptz not null default now()
);
create index if not exists contas_venc_idx on public.contas(vencimento);

-- Faixas de INSS / IRRF (editaveis)
create table if not exists public.faixas_impostos (
  id uuid primary key default gen_random_uuid(),
  imposto text not null check (imposto in ('inss','irrf')),
  ate numeric(12,2), -- null = sem teto (ultima faixa)
  aliquota numeric(5,2) not null,
  deducao numeric(12,2) not null default 0,
  ordem integer not null
);

insert into public.faixas_impostos (imposto, ate, aliquota, deducao, ordem)
select * from (values
  ('inss', 1518.00, 7.5, 0, 1),
  ('inss', 2793.88, 9.0, 0, 2),
  ('inss', 4190.83, 12.0, 0, 3),
  ('inss', 8157.41, 14.0, 0, 4),
  ('irrf', 2428.80, 0, 0, 1),
  ('irrf', 2826.65, 7.5, 182.16, 2),
  ('irrf', 3751.05, 15.0, 394.16, 3),
  ('irrf', 4664.68, 22.5, 675.49, 4),
  ('irrf', null, 27.5, 908.73, 5)
) v(imposto, ate, aliquota, deducao, ordem)
where not exists (select 1 from public.faixas_impostos);
