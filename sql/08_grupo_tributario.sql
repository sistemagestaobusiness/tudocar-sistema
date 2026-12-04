-- Tudocar 08: grupo Tributário no menu (telas em construção)
insert into public.telas (codigo, nome, grupo, ordem) values
  ('trib_apuracao','Apuração de impostos','Tributário',70),
  ('trib_notas','Notas fiscais','Tributário',71),
  ('trib_obrigacoes','Guias e obrigações','Tributário',72)
on conflict (codigo) do update set nome = excluded.nome, grupo = excluded.grupo, ordem = excluded.ordem;

insert into public.perfil_telas (perfil, tela) values
  ('FINANCEIRO','trib_apuracao'),('FINANCEIRO','trib_notas'),('FINANCEIRO','trib_obrigacoes')
on conflict do nothing;

select codigo, nome, grupo from public.telas where grupo = 'Tributário' order by ordem;
