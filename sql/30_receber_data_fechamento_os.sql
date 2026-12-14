-- 30 · Carga do Oficina Inteligente: recebimento de OS entra na data de fechamento da OS (05/12/2026, regra do usuário)
-- Vale para o contas a receber importado do OI (origem 'importacao') ligado a uma OS importada e faturada.
-- A data original do OI fica guardada em data_pagamento_oi (para conciliar com o banco no futuro, se precisar).
-- O gatilho aplica a regra agora e em toda importação futura (OS ou receber), sem precisar lembrar.
-- Desfazer: drop trigger lancamento_data_os on public.lancamentos;
--           update public.lancamentos set data_pagamento = data_pagamento_oi where data_pagamento_oi is not null;

alter table public.lancamentos add column if not exists data_pagamento_oi date;
comment on column public.lancamentos.data_pagamento_oi is 'Data de recebimento original do Oficina Inteligente, antes da regra "recebido no fechamento da OS"';

create or replace function public.trg_lancamento_data_os() returns trigger
language plpgsql security definer set search_path = public as $$
declare d date;
begin
  if new.tipo = 'entrada' and new.origem = 'importacao' and new.ordem_id is not null
     and new.data_pagamento is not null and new.status <> 'CONCILIADO' then
    select (o.data_conclusao at time zone 'America/Sao_Paulo')::date into d
      from public.ordens o where o.id = new.ordem_id and o.origem = 'importacao' and o.faturada and o.data_conclusao is not null;
    if d is not null and new.data_pagamento <> d then
      new.data_pagamento_oi := new.data_pagamento;
      new.data_pagamento := d;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists lancamento_data_os on public.lancamentos;
create trigger lancamento_data_os before insert or update on public.lancamentos
  for each row execute function public.trg_lancamento_data_os();

-- aplica na carga que já está no banco (o gatilho faz a troca e guarda a data original)
update public.lancamentos l set data_pagamento = l.data_pagamento
  from public.ordens o
 where o.id = l.ordem_id and o.origem = 'importacao' and o.faturada
   and l.tipo = 'entrada' and l.origem = 'importacao' and l.excluido_em is null and l.data_pagamento is not null
   and l.data_pagamento <> (o.data_conclusao at time zone 'America/Sao_Paulo')::date;
