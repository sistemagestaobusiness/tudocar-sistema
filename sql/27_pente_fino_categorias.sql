-- 27 · Pente fino das categorias do contas a pagar (04/12/2026)
-- Corrige só os casos óbvios pela descrição. Cada troca fica registrada em categoria_correcoes
-- (categoria antiga e nova), então dá para desfazer:
--   update lancamentos l set categoria_id = c.categoria_antiga from categoria_correcoes c where c.lancamento_id = l.id and c.lote = '27';
-- Contas pessoais do sócio pagas pela empresa NÃO foram mexidas: aguardam decisão do usuário.

create table if not exists public.categoria_correcoes (
  id bigserial primary key,
  lote text not null,
  lancamento_id uuid not null references public.lancamentos(id) on delete cascade,
  categoria_antiga uuid references public.categorias_financeiras(id),
  categoria_nova uuid references public.categorias_financeiras(id),
  regra text not null,
  em timestamptz not null default now()
);
alter table public.categoria_correcoes enable row level security;
drop policy if exists ler on public.categoria_correcoes;
create policy ler on public.categoria_correcoes for select using (public.fn_sessao_ok() and public.fn_acessa_tela('financeiro'));
grant select on public.categoria_correcoes to authenticated;

with x as (
  select l.id, l.categoria_id antiga, c.codigo cod, upper(l.descricao) d
  from public.lancamentos l join public.categorias_financeiras c on c.id = l.categoria_id
  where l.tipo = 'saida' and l.excluido_em is null
    and not exists (select 1 from public.lancamento_rateios r where r.lancamento_id = l.id)),
r as (
  select id, antiga, case
    when d like 'AÇÃO THIAGO%' and cod <> '4.11' then '4.11|Ação trabalhista lançada como compra de peças'
    when d like 'CENTRAL DAS CORES%' and cod = '3.01' then '3.06|Central das Cores (tintas) em peças auto center'
    when d ~ '(TABELI|PROTESTO)' and cod <> '6.10' then '6.10|Cartório / protesto em outra categoria'
    when d ~ '\mGOOGLE\M' and cod = '7.02' then '7.01|Google lançado em Meta Ads'
    when cod = '2.03' and d ~ '(IPTU LOJA|TAXA DE LIXO|TAXA DE LICEN)' then '5.04|IPTU / taxas da loja em ISS'
    when cod = '2.01' and d ~ '\mISS\M' then '2.03|ISS em Simples Nacional'
    when cod = '2.03' and d ~ '^RECEITA FEDERAL' and d ~ '\mIRRF\M' then '4.07|IRRF da folha em ISS'
    when cod = '2.03' and d ~ '^RECEITA FEDERAL' and d !~ '\mISS\M' then '2.01|Imposto federal (Receita / PIS / IRPJ) em ISS'
    when cod = '4.03' and d ~ '(MULTA 40|RESCIS)' then '4.05|Multa 40% / FGTS rescisório em encargos'
    when d ~ 'PENS[AÃ]O' and cod in ('4.04', '4.11') then '4.01|Pensão descontada do salário em VT / ações'
    when cod in ('4.04', '10.03') and d ~ '(DECIMO|D[EÉ]CIMO| 13 1)' then '4.05|13º salário em VT / vale'
    when cod = '10.03' and d ~ 'ALMO[CÇ]O' then '4.08|Almoço em vale a funcionário'
    when cod in ('4.08', '6.02') and d ~ '^(NOGUTI|MOGIPEMEC)' then '3.04|Compra de peças em refeição / sistemas'
    when cod in ('4.09', '6.04') and d like 'HERMAN%' then '6.03|Herman (ferramentas) em EPI / outras'
    when cod = '6.04' and d ~ '^(TETRACOPY|IMPRESSION)' then '7.03|Gráfica / comunicação visual em outras'
    when cod = '3.01' and d ~ 'COMBUST' then '6.09|Combustível em peças'
  end regra from x),
alvo as (select id, antiga, public.fn_categoria(split_part(regra, '|', 1)) nova, split_part(regra, '|', 2) regra from r where regra is not null),
log as (insert into public.categoria_correcoes (lote, lancamento_id, categoria_antiga, categoria_nova, regra)
        select '27', id, antiga, nova, regra from alvo where nova is not null and nova is distinct from antiga returning lancamento_id, categoria_nova)
update public.lancamentos l set categoria_id = log.categoria_nova from log where l.id = log.lancamento_id;
