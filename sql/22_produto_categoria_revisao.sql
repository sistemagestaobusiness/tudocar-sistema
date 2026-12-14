-- 22 · Pente fino da categoria financeira dos produtos + campo obrigatório (04/12/2026)
-- Classifica pelo NOME (mesma regra para nomes parecidos), não só pela área do Oficina Inteligente,
-- porque há peças cadastradas na área "som" (filtro, óleo, flexível de freio...) e vice-versa.

create or replace function public.fn_produto_categoria_sugerida(p_descricao text, p_area text) returns uuid
language sql stable set search_path = public as $$
  with d as (select ' ' || translate(upper(coalesce(p_descricao, '')), 'ÁÀÂÃÉÊÍÓÔÕÚÇ', 'AAAAEEIOOOUC') || ' ' s)
  select public.fn_categoria(case
    -- serviços feitos por terceiros (retífica, recuperação, martelinho)
    when s ~ '(RETIFICA|RECUPERACAO|MARTELINHO)' then '3.03'
    -- película e PPF
    when s ~ '(PELICULA|INSULFILME|INSUFILME|PPF|ENVELOPAMENTO)' then '3.07'
    -- estética: higienização, aromatizante, produtos de limpeza do carro
    when s ~ '(HIGIENIZACAO|AROMATIZ|LIMPA AR COND|POLIMENTO|CARPETE)' then '3.02'
    -- som e acessórios (eletrônicos instalados)
    when s ~ '(ALARME|FALANTE|TRIAXIAL|SUBWOOFER|MULTIMIDIA|ANTENA|CAMERA|TRAVA ELETRICA|MODULO AUTOMATIZADOR|MODULO ENGATE|CHICOTE KENWOOD|ULTRALED|RAYX| LED |KIT LED|BRAVOX|JBL)' then '3.05'
    -- o resto é peça / insumo de oficina vendido na OS
    else '3.01' end)
  from d;
$$;

-- aplica em todos os cadastros (inclusive os que já tinham categoria pela área)
update public.produtos p set categoria_financeira_id = public.fn_produto_categoria_sugerida(p.descricao, p.area)
where p.categoria_financeira_id is distinct from public.fn_produto_categoria_sugerida(p.descricao, p.area);

-- obrigatório daqui em diante: sem categoria, usa a sugestão pelo nome; o banco não aceita vazio
create or replace function public.trg_produto_categoria() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.categoria_financeira_id is null then
    new.categoria_financeira_id := public.fn_produto_categoria_sugerida(new.descricao, new.area);
  end if;
  if new.categoria_financeira_id is null then raise exception 'Informe a categoria financeira do produto.'; end if;
  return new;
end $$;
drop trigger if exists produto_categoria on public.produtos;
create trigger produto_categoria before insert or update on public.produtos
for each row execute function public.trg_produto_categoria();
alter table public.produtos alter column categoria_financeira_id set not null;
