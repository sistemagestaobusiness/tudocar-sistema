-- 20 · Fecha o SELECT direto em nfe_xml. NÃO aplicar antes de o front novo (notas_entrada.js, que usa fn_nfe_baixar_xml) estar no ar.
revoke select on public.nfe_xml from authenticated;
