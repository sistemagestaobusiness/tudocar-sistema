-- TUDOCAR - 04 SEGURANCA (padrao Drogarema, com as correcoes)
-- Remove o modelo simples da v1 (profiles/papel)
drop trigger if exists on_auth_user_created on auth.users;
drop table if exists public.profiles cascade;

-- ===== Cadastros de acesso =====
create table if not exists public.perfis (
  codigo text primary key,
  nome text not null,
  todas_telas boolean not null default false,
  restrito boolean not null default false,   -- sujeito a rede da loja / horario / celular
  pagina_inicial text not null default 'painel',
  ativo boolean not null default true
);

create table if not exists public.telas (
  codigo text primary key,
  nome text not null,
  grupo text not null,
  ordem int not null default 0
);

create table if not exists public.perfil_telas (
  perfil text references public.perfis(codigo) on delete cascade,
  tela text references public.telas(codigo) on delete cascade,
  primary key (perfil, tela)
);

create table if not exists public.usuarios (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  nome text not null default '',
  perfil text not null default 'ATENDENTE' references public.perfis(codigo),
  funcionario_id uuid references public.funcionarios(id) on delete set null,
  ativo boolean not null default false,
  criado_em timestamptz not null default now()
);

create table if not exists public.usuario_telas_extra (
  usuario_id uuid references public.usuarios(id) on delete cascade,
  tela text references public.telas(codigo) on delete cascade,
  concedido_por text,
  concedido_em timestamptz not null default now(),
  primary key (usuario_id, tela)
);

create table if not exists public.seguranca_config (
  chave text primary key,
  valor text not null,
  descricao text
);

create table if not exists public.loja_redes (
  id uuid primary key default gen_random_uuid(),
  ip inet not null unique,
  descricao text,
  cadastrado_por text,
  cadastrado_em timestamptz not null default now()
);

create table if not exists public.horario_funcionamento (
  dia_semana int primary key check (dia_semana between 0 and 6), -- 0 = domingo
  aberta boolean not null default true,
  abre time not null default '08:00',
  fecha time not null default '18:00'
);

create table if not exists public.sessao_unica (
  user_id uuid primary key references auth.users(id) on delete cascade,
  session_id uuid not null,
  email text,
  desde timestamptz not null default now(),
  ultimo_em timestamptz not null default now(),
  ip text,
  user_agent text
);

create table if not exists public.acessos_log (
  id bigserial primary key,
  em timestamptz not null default now(),
  email text,
  perfil text,
  ip text,
  user_agent text,
  resultado text not null,   -- OK / BLOQUEADO / REGISTRADO
  motivo text
);

create table if not exists public.auditoria (
  id bigserial primary key,
  em timestamptz not null default now(),
  usuario text,
  tabela text not null,
  operacao text not null,
  registro text,
  antes jsonb,
  depois jsonb
);
create index if not exists auditoria_tabela_idx on public.auditoria(tabela, em desc);

-- ===== Dados iniciais =====
insert into public.perfis (codigo, nome, todas_telas, restrito, pagina_inicial) values
  ('GESTOR','Gestor', true, false, 'painel'),
  ('FINANCEIRO','Financeiro', false, false, 'financeiro'),
  ('GERENTE','Gerente de loja', false, false, 'ordens'),
  ('ATENDENTE','Atendente / Consultor', false, true, 'ordens'),
  ('CAIXA','Caixa (PDV)', false, true, 'pdv'),
  ('MECANICO','Mecânico / Técnico', false, true, 'ordens')
on conflict (codigo) do nothing;

insert into public.telas (codigo, nome, grupo, ordem) values
  ('painel','Painel','Início',1),
  ('ordens','Ordens de serviço','Operação',10),
  ('agenda','Agenda da estética','Operação',11),
  ('pdv','PDV / Balcão','Operação',12),
  ('caixa','Caixas do PDV','Operação',13),
  ('clientes','Clientes e veículos','Cadastros',20),
  ('produtos','Peças e produtos','Cadastros',21),
  ('servicos','Serviços','Cadastros',22),
  ('fornecedores','Fornecedores','Cadastros',23),
  ('estoque','Estoque','Estoque',30),
  ('funcionarios','Funcionários','Pessoas',40),
  ('folha','Folha de pagamento','Pessoas',41),
  ('comissoes','Comissões','Pessoas',42),
  ('financeiro','Contas a pagar e receber','Financeiro',50),
  ('fluxo','Fluxo de caixa','Financeiro',51),
  ('conciliacao','Conciliação bancária','Financeiro',52),
  ('dre','DRE','Financeiro',53),
  ('indicadores','Indicadores','Gestão',60),
  ('marketing','Marketing e anúncios','Gestão',61),
  ('usuarios','Usuários e perfis','Sistema',90),
  ('seguranca','Segurança','Sistema',91),
  ('auditoria','Auditoria','Sistema',92)
on conflict (codigo) do nothing;

insert into public.perfil_telas (perfil, tela) select p, t from (values
  ('FINANCEIRO','painel'),('FINANCEIRO','financeiro'),('FINANCEIRO','fluxo'),('FINANCEIRO','conciliacao'),('FINANCEIRO','dre'),
  ('FINANCEIRO','indicadores'),('FINANCEIRO','folha'),('FINANCEIRO','comissoes'),('FINANCEIRO','funcionarios'),('FINANCEIRO','caixa'),
  ('FINANCEIRO','fornecedores'),('FINANCEIRO','clientes'),('FINANCEIRO','marketing'),
  ('GERENTE','painel'),('GERENTE','ordens'),('GERENTE','agenda'),('GERENTE','pdv'),('GERENTE','caixa'),('GERENTE','clientes'),
  ('GERENTE','produtos'),('GERENTE','servicos'),('GERENTE','fornecedores'),('GERENTE','estoque'),('GERENTE','funcionarios'),
  ('GERENTE','comissoes'),('GERENTE','indicadores'),('GERENTE','marketing'),
  ('ATENDENTE','ordens'),('ATENDENTE','agenda'),('ATENDENTE','pdv'),('ATENDENTE','clientes'),('ATENDENTE','produtos'),('ATENDENTE','servicos'),('ATENDENTE','estoque'),
  ('CAIXA','pdv'),('CAIXA','clientes'),('CAIXA','produtos'),
  ('MECANICO','ordens'),('MECANICO','agenda')
) v(p,t) on conflict do nothing;

insert into public.seguranca_config (chave, valor, descricao) values
  ('rede_loja_modo','BLOQUEAR','Perfis restritos fora da internet da loja: BLOQUEAR ou REGISTRAR'),
  ('horario_loja_modo','BLOQUEAR','Perfis restritos fora do horário: BLOQUEAR ou REGISTRAR'),
  ('celular_modo','REGISTRAR','Perfis restritos pelo celular: BLOQUEAR ou REGISTRAR'),
  ('horario_folga_min','30','Minutos de tolerância antes de abrir e depois de fechar'),
  ('sessao_inativa_min','30','Minutos sem uso até sair sozinho'),
  ('mfa_exigir_para','NINGUEM','Código do app autenticador: NINGUEM, GESTOR_FINANCEIRO ou TODOS')
on conflict (chave) do nothing;

insert into public.horario_funcionamento (dia_semana, aberta, abre, fecha) values
  (0,false,'08:00','12:00'),(1,true,'08:00','18:00'),(2,true,'08:00','18:00'),(3,true,'08:00','18:00'),
  (4,true,'08:00','18:00'),(5,true,'08:00','18:00'),(6,true,'08:00','13:00')
on conflict (dia_semana) do nothing;

-- ===== Funcoes de identidade e permissao =====
create or replace function public.fn_cfg(p_chave text, p_padrao text default null) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select valor from public.seguranca_config where chave = p_chave), p_padrao);
$$;

create or replace function public.fn_meu_perfil() returns text
language sql stable security definer set search_path = public as $$
  select u.perfil from public.usuarios u join public.perfis p on p.codigo = u.perfil and p.ativo
  where u.id = auth.uid() and u.ativo;
$$;

create or replace function public.fn_mfa_ok() returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v_modo text := public.fn_cfg('mfa_exigir_para','NINGUEM'); v_perfil text := public.fn_meu_perfil();
begin
  if v_modo = 'NINGUEM' then return true; end if;
  if v_modo = 'GESTOR_FINANCEIRO' and coalesce(v_perfil,'') not in ('GESTOR','FINANCEIRO') then return true; end if;
  return coalesce(auth.jwt() ->> 'aal','') = 'aal2';
end $$;

-- Sessao valida: usada na regra RESTRITIVA de todas as tabelas (funciona tambem no tempo real)
create or replace function public.fn_sessao_ok() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.sessao_unica s
    join public.usuarios u on u.id = s.user_id and u.ativo
    where s.user_id = auth.uid()
      and s.session_id::text = coalesce(auth.jwt() ->> 'session_id','')
      and s.ultimo_em > now() - make_interval(mins => coalesce(nullif(public.fn_cfg('sessao_inativa_min','30'),'')::int, 30))
  ) and public.fn_mfa_ok();
$$;

create or replace function public.fn_acessa_tela(variadic p_telas text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.usuarios u join public.perfis p on p.codigo = u.perfil and p.ativo
    where u.id = auth.uid() and u.ativo
      and (p.todas_telas
           or exists (select 1 from public.perfil_telas pt where pt.perfil = u.perfil and pt.tela = any(p_telas))
           or exists (select 1 from public.usuario_telas_extra ue where ue.usuario_id = u.id and ue.tela = any(p_telas)))
  );
$$;

create or replace function public.fn_eh_gestor() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.fn_meu_perfil() = 'GESTOR', false);
$$;

create or replace function public.fn_minhas_telas() returns text[]
language sql stable security definer set search_path = public as $$
  select case when exists (select 1 from public.usuarios u join public.perfis p on p.codigo=u.perfil where u.id=auth.uid() and u.ativo and p.todas_telas)
    then array(select codigo from public.telas order by ordem)
    else array(select distinct t from (
      select pt.tela t from public.usuarios u join public.perfil_telas pt on pt.perfil = u.perfil where u.id = auth.uid() and u.ativo
      union select ue.tela from public.usuario_telas_extra ue where ue.usuario_id = auth.uid()) x) end;
$$;

-- ===== Rede / horario / aparelho =====
create or replace function public.fn_ip_cliente() returns text
language plpgsql stable set search_path = public as $$
declare h json;
begin
  begin h := nullif(current_setting('request.headers', true), '')::json; exception when others then return null; end;
  if h is null then return null; end if;
  return nullif(trim(coalesce(h ->> 'cf-connecting-ip', split_part(coalesce(h ->> 'x-forwarded-for',''), ',', 1), h ->> 'x-real-ip')), '');
end $$;

create or replace function public.fn_ua_cliente() returns text
language plpgsql stable set search_path = public as $$
declare h json;
begin
  begin h := nullif(current_setting('request.headers', true), '')::json; exception when others then return null; end;
  return nullif(h ->> 'user-agent', '');
end $$;

-- Devolve null se pode entrar; senao o motivo. Tambem registra em acessos_log.
create or replace function public.fn_acesso_bloqueio() returns text
language plpgsql security definer set search_path = public as $$
declare
  u record; v_restrito boolean; v_ip text := public.fn_ip_cliente(); v_ua text := public.fn_ua_cliente();
  v_agora timestamp := now() at time zone 'America/Sao_Paulo'; h record; v_folga int; v_min int;
  v_motivos text[] := '{}'; v_bloq text[] := '{}';
begin
  select * into u from public.usuarios where id = auth.uid();
  if u.id is null then return 'Usuário não cadastrado no sistema.'; end if;
  if not u.ativo then return 'Usuário aguardando liberação do gestor.'; end if;
  select restrito into v_restrito from public.perfis where codigo = u.perfil and ativo;
  if v_restrito is null then return 'Perfil inativo.'; end if;

  if v_restrito then
    -- internet da loja
    if v_ip is null or not exists (select 1 from public.loja_redes r where host(r.ip) = v_ip) then
      v_motivos := v_motivos || 'fora da internet da loja';
      if public.fn_cfg('rede_loja_modo') = 'BLOQUEAR' then v_bloq := v_bloq || 'fora da internet da loja'; end if;
    end if;
    -- horario
    v_folga := coalesce(nullif(public.fn_cfg('horario_folga_min','30'),'')::int, 30);
    select * into h from public.horario_funcionamento where dia_semana = extract(dow from v_agora)::int;
    v_min := extract(hour from v_agora)::int * 60 + extract(minute from v_agora)::int;
    if h.dia_semana is not null and (not h.aberta
        or v_min < extract(hour from h.abre)::int*60 + extract(minute from h.abre)::int - v_folga
        or v_min > extract(hour from h.fecha)::int*60 + extract(minute from h.fecha)::int + v_folga) then
      v_motivos := v_motivos || 'fora do horário da loja';
      if public.fn_cfg('horario_loja_modo') = 'BLOQUEAR' then v_bloq := v_bloq || 'fora do horário da loja'; end if;
    end if;
    -- aparelho
    if v_ua is not null and v_ua ~* '(android|iphone|ipad|mobile)' then
      v_motivos := v_motivos || 'acesso pelo celular';
      if public.fn_cfg('celular_modo') = 'BLOQUEAR' then v_bloq := v_bloq || 'acesso pelo celular'; end if;
    end if;
  end if;

  -- registra 1 linha por usuario/resultado a cada 10 min para nao inflar o log
  if not exists (select 1 from public.acessos_log l where l.email = u.email and l.em > now() - interval '10 minutes'
                 and l.resultado = case when cardinality(v_bloq) > 0 then 'BLOQUEADO' when cardinality(v_motivos) > 0 then 'REGISTRADO' else 'OK' end) then
    insert into public.acessos_log (email, perfil, ip, user_agent, resultado, motivo)
    values (u.email, u.perfil, v_ip, left(v_ua,300),
            case when cardinality(v_bloq) > 0 then 'BLOQUEADO' when cardinality(v_motivos) > 0 then 'REGISTRADO' else 'OK' end,
            nullif(array_to_string(v_motivos, ', '), ''));
  end if;

  if cardinality(v_bloq) > 0 then
    return 'Acesso bloqueado: ' || array_to_string(v_bloq, ', ') || '. Fale com o gestor.';
  end if;
  if not public.fn_mfa_ok() then return 'MFA_PENDENTE'; end if;
  return null;
end $$;

-- Login e "batimento" da tela (chamar ao entrar e a cada 2 min enquanto houver uso).
-- Retorna null = liberado; texto = motivo do bloqueio.
create or replace function public.fn_sessao_sinal() returns text
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_sid uuid; v_email text := lower(coalesce(auth.jwt() ->> 'email',''));
        r record; v_bloq text; v_min int := coalesce(nullif(public.fn_cfg('sessao_inativa_min','30'),'')::int, 30);
begin
  begin v_sid := nullif(auth.jwt() ->> 'session_id','')::uuid; exception when others then v_sid := null; end;
  if v_uid is null or v_sid is null then return 'Sessão inválida. Entre novamente.'; end if;

  v_bloq := public.fn_acesso_bloqueio();
  if v_bloq is not null then
    delete from public.sessao_unica where user_id = v_uid and session_id = v_sid;
    return v_bloq;
  end if;

  select * into r from public.sessao_unica where user_id = v_uid for update;
  if not found then
    insert into public.sessao_unica (user_id, session_id, email, ip, user_agent)
    values (v_uid, v_sid, v_email, public.fn_ip_cliente(), left(public.fn_ua_cliente(),300))
    on conflict (user_id) do nothing;
    return null;
  end if;
  if r.session_id = v_sid then
    update public.sessao_unica set ultimo_em = now(), ip = coalesce(public.fn_ip_cliente(), ip) where user_id = v_uid;
    return null;
  end if;
  if r.ultimo_em < now() - make_interval(mins => v_min) or not exists (select 1 from auth.sessions s where s.id = r.session_id) then
    update public.sessao_unica set session_id = v_sid, email = v_email, desde = now(), ultimo_em = now(),
      ip = public.fn_ip_cliente(), user_agent = left(public.fn_ua_cliente(),300) where user_id = v_uid;
    return null;
  end if;
  return 'SESSAO_EM_USO: este usuário já está aberto em outro computador desde '
    || to_char(r.desde at time zone 'America/Sao_Paulo','HH24:MI')
    || '. Clique em Sair no outro computador ou aguarde ' || v_min || ' minutos sem uso.';
end $$;

create or replace function public.fn_sessao_liberar() returns void
language sql security definer set search_path = public as $$
  delete from public.sessao_unica where user_id = auth.uid()
    and session_id::text = coalesce(auth.jwt() ->> 'session_id','');
$$;

-- Gestor cadastra a internet atual como "da loja" (fazer de dentro da loja)
create or replace function public.fn_loja_rede_salvar(p_descricao text default 'Loja') returns text
language plpgsql security definer set search_path = public as $$
declare v_ip text := public.fn_ip_cliente();
begin
  if not public.fn_eh_gestor() or not public.fn_sessao_ok() then raise exception 'Somente o gestor.'; end if;
  if v_ip is null then raise exception 'Não foi possível identificar a internet atual.'; end if;
  insert into public.loja_redes (ip, descricao, cadastrado_por)
  values (v_ip::inet, p_descricao, lower(auth.jwt() ->> 'email'))
  on conflict (ip) do update set descricao = excluded.descricao;
  return v_ip;
end $$;

create or replace function public.fn_meu_ip() returns text
language sql stable security definer set search_path = public as $$ select public.fn_ip_cliente(); $$;

-- Gestor altera configuracao de seguranca (lista fechada de chaves)
create or replace function public.fn_seguranca_config(p_chave text, p_valor text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.fn_eh_gestor() or not public.fn_sessao_ok() then raise exception 'Somente o gestor.'; end if;
  if p_chave in ('rede_loja_modo','horario_loja_modo','celular_modo') and p_valor not in ('BLOQUEAR','REGISTRAR') then
    raise exception 'Valor inválido.'; end if;
  if p_chave = 'mfa_exigir_para' and p_valor not in ('NINGUEM','GESTOR_FINANCEIRO','TODOS') then raise exception 'Valor inválido.'; end if;
  if p_chave = 'sessao_inativa_min' and (p_valor !~ '^\d+$' or p_valor::int not between 5 and 240) then raise exception 'Use de 5 a 240 minutos.'; end if;
  if p_chave = 'horario_folga_min' and (p_valor !~ '^\d+$' or p_valor::int not between 0 and 180) then raise exception 'Use de 0 a 180 minutos.'; end if;
  if p_chave not in ('rede_loja_modo','horario_loja_modo','celular_modo','mfa_exigir_para','sessao_inativa_min','horario_folga_min') then
    raise exception 'Configuração desconhecida.'; end if;
  update public.seguranca_config set valor = p_valor where chave = p_chave;
end $$;

-- Gestor libera / altera usuario (ninguem altera o proprio perfil)
create or replace function public.fn_usuario_salvar(p_id uuid, p_nome text, p_perfil text, p_ativo boolean, p_funcionario uuid default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.fn_eh_gestor() or not public.fn_sessao_ok() then raise exception 'Somente o gestor.'; end if;
  if p_id = auth.uid() and (p_perfil <> 'GESTOR' or not p_ativo) then raise exception 'Você não pode tirar o seu próprio acesso de gestor.'; end if;
  update public.usuarios set nome = p_nome, perfil = p_perfil, ativo = p_ativo, funcionario_id = p_funcionario where id = p_id;
  if not p_ativo then delete from public.sessao_unica where user_id = p_id; end if;
end $$;

-- Novo usuario do Auth: o primeiro vira GESTOR ativo; os demais aguardam liberacao
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare primeiro boolean;
begin
  select not exists (select 1 from public.usuarios) into primeiro;
  insert into public.usuarios (id, email, nome, perfil, ativo)
  values (new.id, lower(new.email), coalesce(new.raw_user_meta_data->>'nome', split_part(new.email,'@',1)),
          case when primeiro then 'GESTOR' else 'ATENDENTE' end, primeiro)
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ===== Auditoria imutavel =====
create or replace function public.fn_auditoria_registrar() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_old jsonb; v_new jsonb;
begin
  if tg_op in ('UPDATE','DELETE') then v_old := to_jsonb(old); end if;
  if tg_op in ('INSERT','UPDATE') then v_new := to_jsonb(new); end if;
  if tg_op = 'UPDATE' and v_old = v_new then return null; end if;
  insert into public.auditoria (usuario, tabela, operacao, registro, antes, depois)
  values (coalesce(nullif(lower(auth.jwt() ->> 'email'),''), current_user), tg_table_name, tg_op,
          coalesce(v_new ->> 'id', v_old ->> 'id', v_new ->> 'codigo', v_old ->> 'codigo', v_new ->> 'chave', v_old ->> 'chave'),
          v_old, v_new);
  return null;
end $$;

create or replace function public.fn_auditoria_imutavel() returns trigger
language plpgsql as $$
begin
  raise exception 'A auditoria não pode ser alterada nem apagada.';
end $$;

drop trigger if exists auditoria_imutavel on public.auditoria;
create trigger auditoria_imutavel before update or delete on public.auditoria
  for each row execute function public.fn_auditoria_imutavel();
drop trigger if exists auditoria_sem_truncate on public.auditoria;
create trigger auditoria_sem_truncate before truncate on public.auditoria
  for each statement execute function public.fn_auditoria_imutavel();

-- Remove funcoes da v1 baseadas em profiles
drop function if exists public.is_ativo() cascade;
drop function if exists public.is_gestor() cascade;
drop function if exists public.is_admin() cascade;
