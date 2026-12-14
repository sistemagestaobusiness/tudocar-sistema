-- 28 · Contas pessoais do sócio pagas pela empresa → 10.07 Retirada de sócios (aprovado em 04/12/2026)
-- Saem do resultado (DRE/indicadores) e continuam no fluxo de caixa como saída.
-- Cada troca fica em categoria_correcoes (lote '28'); para desfazer:
--   update lancamentos l set categoria_id = c.categoria_antiga from categoria_correcoes c where c.lancamento_id = l.id and c.lote = '28';
-- Mantidos de propósito (ambíguos, conferir com o usuário): pró-labore de fato, Hélio (fornecedor de peças),
-- Pix Maurício (funcionário), e-Social, advogado Andari, cartão/Nubank, "diferença", "1019+700", "restante da entrada",
-- "sobra da retirada", aluguel "ALUGUEL ROGERIO" (pode ser o aluguel da loja), DARE SP, Vivo "loja + Rogério".

with x as (
  select l.id, l.categoria_id antiga, c.codigo cod, upper(l.descricao) d
  from public.lancamentos l join public.categorias_financeiras c on c.id = l.categoria_id
  where l.tipo = 'saida' and l.excluido_em is null
    and not exists (select 1 from public.lancamento_rateios r where r.lancamento_id = l.id)),
r as (
  select id, antiga, case
    when cod = '4.06' and d like 'ROGERIO MIRANDA - %'
         and d !~ '(PRO-?LABORE|HELIO|MAURICIO|E SOCIAL|ADVOGADO ANDARI|DIFEREN|1019|RESTANTE|CART[AÃ]O|NUBANK|SOBRA DA RETIRADA)' then 'Despesa pessoal paga como pró-labore'
    when cod = '4.06' and d like 'ALUGUEL - RAFAELA%' then 'Aluguel familiar em pró-labore'
    when cod = '5.01' and d ~ '(CASA ROGERIO|RAFAELA)' then 'Aluguel da casa / família'
    when cod in ('5.02', '5.03', '5.04', '5.05') and d ~ '(CASA|ROGERIO|ROGÉRIO)' then 'Conta da casa do sócio'
    when cod = '2.03' and d ~ 'CASA ROGERIO' then 'IPTU da casa do sócio'
    when cod = '6.05' and d ~ '(CASA|ROGERIO|ROGÉRIO)' and d !~ 'LOJA' then 'Telefone / internet da casa e celular do sócio'
    when cod = '8.03' and d ~ '^SEGURO ROGERIO - (DAYANE|SAUDE)' then 'Seguro saúde / família do sócio'
  end regra from x),
alvo as (select id, antiga, public.fn_categoria('10.07') nova, regra from r where regra is not null),
log as (insert into public.categoria_correcoes (lote, lancamento_id, categoria_antiga, categoria_nova, regra)
        select '28', id, antiga, nova, regra from alvo where nova is not null and nova is distinct from antiga
        returning lancamento_id, categoria_nova)
update public.lancamentos l set categoria_id = log.categoria_nova from log where l.id = log.lancamento_id;
