import { sb, q, rpc, esc, h, R$, N, pct, numero, dataBR, dataHoraBR, hojeISO, addDias, inicioMes, fimMes, toast, erro, lista, pode, estado,
  abrirModal, formulario, lerFormulario, tabelaHTML, graficoBarras, tagStatus, STATUS_ORDEM, crud, criarCtx, confirmar } from '../core.js';
import { novaOrdem } from './operacao.js';

const varia = (a, b) => b ? ((a - b) / b * 100) : null;
const seta = v => v == null ? '' : `<small class="${v >= 0 ? 'pos' : 'neg'}">${v >= 0 ? '▲' : '▼'} ${pct(Math.abs(v))}</small>`;

// ===================== PAINEL (inicio) =====================
export async function painel(ctx) {
  const el = ctx.el;
  const verInd = pode('indicadores', 'painel');
  el.innerHTML = `<div class="barra"><b style="font-size:18px">Olá, ${esc((estado.usuario.nome || '').split(' ')[0] || '')}</b><span class="espaco"></span>
    ${pode('ordens') ? '<button class="btn primario" data-os>+ Nova OS</button>' : ''}${pode('pdv') ? '<a class="btn" href="#/pdv">Abrir PDV</a>' : ''}${pode('agenda') ? '<a class="btn" href="#/agenda">Agenda</a>' : ''}</div>
    <div class="kpis" data-kpis></div><div class="grade g2"><div class="card"><h2>Faturamento do mês por dia</h2><div data-graf></div></div>
    <div class="card"><h2>Ordens em andamento</h2><div data-abertas></div></div></div>
    <div class="grade g2"><div class="card"><h2>Agenda de hoje</h2><div data-hoje></div></div><div class="card"><h2>Alertas</h2><div data-alertas></div></div></div>`;
  const b = el.querySelector('[data-os]'); if (b) b.onclick = () => novaOrdem();
  const carregar = async () => {
    try {
      const hoje = hojeISO();
      const ag = await q(sb.from('ordens').select('id, numero, tipo, status, data_agendada, clientes(nome), veiculos(placa, modelo)')
        .gte('data_agendada', hoje + 'T00:00:00-03:00').lt('data_agendada', addDias(hoje, 1) + 'T00:00:00-03:00').neq('status', 'cancelada').order('data_agendada'));
      el.querySelector('[data-hoje]').innerHTML = tabelaHTML(ag, [{ t: 'Hora', v: o => new Date(o.data_agendada).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }) },
        { t: 'Cliente', v: o => esc(o.clientes?.nome || '') }, { t: 'Veículo', v: o => esc((o.veiculos?.placa || '') + ' ' + (o.veiculos?.modelo || '')) }, { t: '', v: o => tagStatus(o.status) }], { clicavel: true, vazio: 'Nada agendado para hoje.' });
      el.querySelectorAll('[data-hoje] tbody tr').forEach(tr => tr.onclick = () => { location.hash = '#/ordens?id=' + ag[tr.dataset.i].id; });
      if (!verInd) { el.querySelector('[data-kpis]').innerHTML = ''; return; }
      const d = await rpc('fn_indicadores', { p_ini: inicioMes(), p_fim: hoje });
      const meta = Number(d.meta_faturamento || 0);
      el.querySelector('[data-kpis]').innerHTML = `
        <div class="kpi"><small>Faturamento do mês</small><b>${R$(d.faturamento)}</b>${meta ? `<small>${pct(d.faturamento / meta * 100)} da meta</small>` : seta(varia(d.faturamento, d.faturamento_anterior))}</div>
        <div class="kpi"><small>Ordens faturadas</small><b>${N(d.qtd)}</b><small>ticket ${R$(d.ticket)}</small></div>
        <div class="kpi"><small>Saldo em contas</small><b>${R$(d.saldo_hoje)}</b></div>
        <div class="kpi ${d.receber_vencido > 0 ? 'laranja' : ''}"><small>A receber</small><b>${R$(d.receber_aberto)}</b><small>${R$(d.receber_vencido)} vencido</small></div>
        <div class="kpi ${d.pagar_vencido > 0 ? 'vermelho' : ''}"><small>A pagar</small><b>${R$(d.pagar_aberto)}</b><small>${R$(d.pagar_vencido)} vencido</small></div>`;
      el.querySelector('[data-graf]').innerHTML = graficoBarras(d.por_dia, { rotulo: x => dataBR(x.dia).slice(0, 2), valor: x => Number(x.valor) });
      const ab = Object.entries(d.ordens_abertas || {});
      el.querySelector('[data-abertas]').innerHTML = ab.length ? `<div class="kpis">${ab.map(([s, n]) => `<a class="kpi" href="#/ordens"><small>${STATUS_ORDEM[s]?.[0] || s}</small><b>${n}</b></a>`).join('')}</div>` : '<div class="vazio">Nenhuma ordem em andamento.</div>';
      const al = [];
      if (d.estoque_baixo > 0) al.push(`<a href="#/estoque">${d.estoque_baixo} produto(s) com estoque no mínimo ou abaixo</a>`);
      if (d.pagar_vencido > 0) al.push(`<a href="#/financeiro">${R$(d.pagar_vencido)} em contas a pagar vencidas</a>`);
      if (d.receber_vencido > 0) al.push(`<a href="#/financeiro">${R$(d.receber_vencido)} a receber em atraso</a>`);
      if (d.projecao.d30 < 0) al.push(`<a href="#/fluxo" class="neg">Saldo projetado negativo em 30 dias: ${R$(d.projecao.d30)}</a>`);
      el.querySelector('[data-alertas]').innerHTML = al.length ? '<ul>' + al.map(a => `<li>${a}</li>`).join('') + '</ul>' : '<div class="vazio">Tudo em dia.</div>';
    } catch (e) { erro(e); }
  };
  ctx.vivo(['ordens', 'lancamentos', 'produtos', 'parametros', 'estoque_movimentos'], carregar);
  await carregar();
}

// ===================== INDICADORES =====================
export async function indicadores(ctx) {
  const el = ctx.el;
  el.innerHTML = `<div class="barra"><label>De<input type="date" data-de value="${inicioMes()}"></label><label>Até<input type="date" data-ate value="${hojeISO()}"></label>
    <button class="btn" data-p="mes">Mês atual</button><button class="btn" data-p="ant">Mês anterior</button><button class="btn" data-p="90">Últimos 90 dias</button><span class="espaco"></span>
    ${pode('indicadores') ? '<button class="btn" data-metas>Metas e parâmetros</button>' : ''}</div><div data-cont><div class="vazio">Carregando…</div></div>`;
  const carregar = async () => {
    try {
      const [d, ps] = await Promise.all([rpc('fn_indicadores', { p_ini: el.querySelector('[data-de]').value, p_fim: el.querySelector('[data-ate]').value }),
        q(sb.from('parametros').select('chave, valor'))]);
      const par = Object.fromEntries(ps.map(p => [p.chave, Number(p.valor)]));
      d.meta_ticket = par.meta_ticket || 0;
      const metaCmv = par.meta_cmv_pct || 60;
      const fat = Number(d.faturamento), meta = Number(d.meta_faturamento || 0);
      const pecas = Number(d.pecas), cmv = Number(d.cmv);
      const cmvPct = pecas ? cmv / pecas * 100 : 0;
      const desp = d.despesas || {};
      const totDesp = ['pessoal', 'despesa', 'marketing', 'financeiro', 'custo'].reduce((s, k) => s + Number(desp[k] || 0), 0);
      const resultado = fat - cmv - Number(d.taxas_cartao) - Number(d.imposto_estimado) - totDesp;
      const m = d.marketing, inv = Number(m.investimento);
      const cac = m.novos_pagos ? inv / m.novos_pagos : null, roas = inv ? Number(m.faturamento_pago) / inv : null, cpl = m.leads ? inv / m.leads : null;
      const cor = (ok) => ok == null ? '' : ok ? 'verde' : 'vermelho';
      el.querySelector('[data-cont]').innerHTML = `
      <h2>Vendas</h2><div class="kpis">
        <div class="kpi ${meta ? cor(fat >= meta * (d.periodo.dias / 30)) : ''}"><small>Faturamento</small><b>${R$(fat)}</b>${seta(varia(fat, d.faturamento_anterior))}${meta ? `<small>meta ${R$(meta)} · ${pct(fat / meta * 100)}</small>` : ''}</div>
        <div class="kpi"><small>Ordens / vendas</small><b>${N(d.qtd)}</b></div>
        <div class="kpi ${d.meta_ticket ? cor(d.ticket >= d.meta_ticket) : ''}"><small>Ticket médio</small><b>${R$(d.ticket)}</b></div>
        <div class="kpi"><small>Serviços</small><b>${R$(d.servicos)}</b><small>${fat ? pct(d.servicos / (Number(d.servicos) + pecas) * 100) : ''}</small></div>
        <div class="kpi"><small>Peças</small><b>${R$(pecas)}</b></div><div class="kpi"><small>Descontos</small><b>${R$(d.descontos)}</b></div></div>
      <div class="kpis">${Object.entries(d.por_tipo || {}).map(([t, v]) => `<div class="kpi"><small>${{ oficina: 'Oficina', estetica: 'Estética', balcao: 'Balcão' }[t] || t}</small><b>${R$(v.valor)}</b><small>${v.qtd} ordens · ticket ${R$(v.valor / v.qtd)}</small></div>`).join('')}</div>
      <h2>Resultado estimado do período</h2><div class="kpis">
        <div class="kpi ${(pecas ? cor(cmvPct <= metaCmv) : '')}"><small>CMV de peças</small><b>${R$(cmv)}</b><small>${pct(cmvPct)} da venda de peças</small></div>
        <div class="kpi"><small>Taxas de cartão</small><b>${R$(d.taxas_cartao)}</b></div><div class="kpi"><small>Impostos (estimado)</small><b>${R$(d.imposto_estimado)}</b></div>
        <div class="kpi"><small>Pessoal</small><b>${R$(desp.pessoal || 0)}</b></div><div class="kpi"><small>Despesas operacionais</small><b>${R$(Number(desp.despesa || 0) + Number(desp.custo || 0))}</b></div>
        <div class="kpi ${cor(resultado >= 0)}"><small>Resultado</small><b>${R$(resultado)}</b><small>${fat ? pct(resultado / fat * 100) + ' de margem' : ''}</small></div></div>
      <h2>Caixa</h2><div class="kpis">
        <div class="kpi"><small>Saldo hoje</small><b>${R$(d.saldo_hoje)}</b></div>
        <div class="kpi ${cor(d.projecao.d30 >= 0)}"><small>Projeção 30 dias</small><b>${R$(d.projecao.d30)}</b></div><div class="kpi ${cor(d.projecao.d60 >= 0)}"><small>60 dias</small><b>${R$(d.projecao.d60)}</b></div>
        <div class="kpi ${cor(d.projecao.d90 >= 0)}"><small>90 dias</small><b>${R$(d.projecao.d90)}</b></div>
        <div class="kpi"><small>A receber</small><b>${R$(d.receber_aberto)}</b><small class="neg">${R$(d.receber_vencido)} vencido</small></div>
        <div class="kpi"><small>A pagar</small><b>${R$(d.pagar_aberto)}</b><small class="neg">${R$(d.pagar_vencido)} vencido</small></div></div>
      <h2>Marketing (Google Ads, redes sociais e origem dos clientes)</h2><div class="kpis">
        <div class="kpi"><small>Investimento em anúncios</small><b>${R$(inv)}</b></div><div class="kpi"><small>Leads</small><b>${N(m.leads)}</b><small>${cpl != null ? 'custo por lead ' + R$(cpl) : ''}</small></div>
        <div class="kpi"><small>Cliques</small><b>${N(m.cliques)}</b></div><div class="kpi"><small>Clientes novos</small><b>${N(m.novos_clientes)}</b><small>${N(m.novos_pagos)} vieram de anúncio</small></div>
        <div class="kpi"><small>CAC (custo por cliente de anúncio)</small><b>${cac != null ? R$(cac) : '—'}</b></div>
        <div class="kpi ${roas != null ? cor(roas >= 3) : ''}"><small>ROAS (faturamento ÷ investimento)</small><b>${roas != null ? N(roas.toFixed(2)) + 'x' : '—'}</b></div></div>
      ${tabelaHTML(m.por_canal, [{ t: 'Canal', v: c => esc(c.nome) + (c.pago ? ' <span class="tag laranja">pago</span>' : '') }, { t: 'Investimento', v: c => R$(c.investimento), num: true },
        { t: 'Leads', v: c => N(c.leads), num: true }, { t: 'Clientes novos', v: c => N(c.novos_clientes), num: true }, { t: 'Faturamento', v: c => R$(c.faturamento), num: true },
        { t: 'ROAS', v: c => c.investimento > 0 ? N((c.faturamento / c.investimento).toFixed(2)) + 'x' : '', num: true }], { vazio: '' })}
      <div class="grade g2" style="margin-top:16px"><div class="card"><h2>Faturamento por dia</h2>${graficoBarras(d.por_dia, { rotulo: x => dataBR(x.dia).slice(0, 5), valor: x => Number(x.valor) })}</div>
        <div class="card"><h2>Por funcionário</h2>${tabelaHTML(d.por_funcionario, [{ t: 'Funcionário', v: x => esc(x.nome) }, { t: 'Ordens', v: x => x.ordens, num: true }, { t: 'Vendido', v: x => R$(x.valor), num: true }], { vazio: 'Sem vendas.' })}</div></div>
      <div class="grade g2"><div class="card"><h2>Serviços mais vendidos</h2>${tabelaHTML(d.top_servicos, [{ t: 'Serviço', v: x => esc(x.descricao) }, { t: 'Qtd', v: x => N(x.qtd), num: true }, { t: 'Valor', v: x => R$(x.valor), num: true }], { vazio: '—' })}</div>
        <div class="card"><h2>Peças mais vendidas</h2>${tabelaHTML(d.top_pecas, [{ t: 'Peça', v: x => esc(x.descricao) }, { t: 'Qtd', v: x => N(x.qtd), num: true }, { t: 'Valor', v: x => R$(x.valor), num: true }], { vazio: '—' })}</div></div>`;
    } catch (e) { erro(e); }
  };
  el.querySelectorAll('input').forEach(i => i.onchange = carregar);
  el.querySelectorAll('[data-p]').forEach(b => b.onclick = () => {
    const p = b.dataset.p, hoje = hojeISO();
    const [de, ate] = p === 'mes' ? [inicioMes(), hoje] : p === 'ant' ? [inicioMes(addDias(inicioMes(), -1)), addDias(inicioMes(), -1)] : [addDias(hoje, -89), hoje];
    el.querySelector('[data-de]').value = de; el.querySelector('[data-ate]').value = ate; carregar();
  });
  const bm = el.querySelector('[data-metas]');
  if (bm) bm.onclick = async () => {
    const ps = await q(sb.from('parametros').select('*').order('chave'));
    const campos = ps.map(p => ({ nome: p.chave, rotulo: p.nome, tipo: 'money' }));
    abrirModal({ titulo: 'Metas e parâmetros', corpo: formulario(campos, Object.fromEntries(ps.map(p => [p.chave, p.valor]))), botoes: [{ texto: 'Cancelar' }, { texto: 'Salvar', classe: 'primario', acao: async c => {
      const d = lerFormulario(c, campos);
      for (const p of ps) if (Number(d[p.chave] ?? 0) !== Number(p.valor)) await q(sb.from('parametros').update({ valor: d[p.chave] ?? 0 }).eq('chave', p.chave));
      toast('Salvo.', 'ok');
    } }] });
  };
  ctx.vivo(['ordens', 'lancamentos', 'parametros', 'mkt_diario', 'leads', 'clientes', 'contas_bancarias'], carregar);
  await carregar();
}

// ===================== MARKETING =====================
export async function marketing(ctx) {
  const el = ctx.el;
  el.innerHTML = `<div class="abas"><button class="aba ativa" data-aba="leads">Leads / contatos</button><button class="aba" data-aba="diario">Investimento e resultados</button>
    <button class="aba" data-aba="camp">Campanhas</button><button class="aba" data-aba="canais">Canais</button><button class="aba" data-aba="integ">Integrações</button></div><div data-cont></div>`;
  let sub = null;
  const abrir = async aba => {
    el.querySelectorAll('[data-aba]').forEach(x => x.classList.toggle('ativa', x.dataset.aba === aba));
    if (sub) sub.destruir(); sub = criarCtx(el.querySelector('[data-cont]'));
    await ({ leads: abaLeads, diario: abaDiario, camp: abaCampanhas, canais: abaCanais, integ: abaIntegracoes })[aba](sub);
  };
  ctx.aoSair(() => sub && sub.destruir());
  el.querySelectorAll('[data-aba]').forEach(b => b.onclick = () => abrir(b.dataset.aba));
  await abrir('leads');
}

const ST_LEAD = { novo: ['Novo', 'azul'], contato: ['Em contato', 'laranja'], orcamento: ['Orçamento', 'amarelo'], convertido: ['Virou cliente', 'verde'], perdido: ['Perdido', 'cinza'] };
async function abaLeads(ctx) {
  const canais = await lista('mkt_canais', { ordem: 'ordem' }), camps = await lista('mkt_campanhas');
  const c = await crud(ctx, { tabela: 'leads', titulo: 'lead', ordem: 'criado_em', asc: false, select: '*, mkt_canais(nome), mkt_campanhas(nome)', busca: ['nome', 'telefone', 'observacao'],
    filtrosHTML: `<label>Situação<select data-filtro="st"><option value="">Todas</option>${Object.entries(ST_LEAD).map(([k, [t]]) => `<option value="${k}">${t}</option>`).join('')}</select></label>
      <label>Canal<select data-filtro="canal"><option value="">Todos</option>${canais.map(x => `<option value="${x.codigo}">${esc(x.nome)}</option>`).join('')}</select></label>`,
    filtro: (qb, el) => { const s = el.querySelector('[data-filtro=st]').value, k = el.querySelector('[data-filtro=canal]').value; if (s) qb = qb.eq('status', s); if (k) qb = qb.eq('canal', k); return qb; },
    colunas: [{ t: 'Data', v: l => dataBR(l.data) }, { t: 'Nome', v: l => `<b>${esc(l.nome)}</b>` }, { t: 'Telefone', v: l => l.telefone ? `<a href="https://wa.me/55${l.telefone.replace(/\D/g, '')}" target="_blank" rel="noopener" onclick="event.stopPropagation()">${esc(l.telefone)}</a>` : '' },
      { t: 'Canal', v: l => esc(l.mkt_canais?.nome || '') }, { t: 'Campanha', v: l => esc(l.mkt_campanhas?.nome || '') }, { t: 'Interesse', v: l => esc(l.interesse || '') },
      { t: 'Situação', v: l => { const [t, cor] = ST_LEAD[l.status] || [l.status, 'cinza']; return `<span class="tag ${cor}">${t}</span>`; } }],
    campos: [{ nome: 'nome', rotulo: 'Nome', req: true }, { nome: 'telefone', rotulo: 'Telefone / WhatsApp', tipo: 'tel' }, { nome: 'data', rotulo: 'Data', tipo: 'date', padrao: hojeISO() },
      { nome: 'canal', rotulo: 'Canal', tipo: 'select', opcoes: canais.map(x => ({ v: x.codigo, t: x.nome })) }, { nome: 'campanha_id', rotulo: 'Campanha', tipo: 'select', opcoes: camps.map(x => ({ v: x.id, t: x.nome })) },
      { nome: 'interesse', rotulo: 'Interesse', tipo: 'select', opcoes: [{ v: 'oficina', t: 'Oficina' }, { v: 'estetica', t: 'Estética' }, { v: 'pecas', t: 'Peças' }] },
      { nome: 'status', rotulo: 'Situação', tipo: 'select', vazio: false, opcoes: Object.entries(ST_LEAD).map(([v, [t]]) => ({ v, t })) }, { nome: 'observacao', rotulo: 'Observação', tipo: 'textarea' }],
    padroes: { status: 'novo', data: hojeISO() }, podeApagar: true,
    extra: (l) => {
      if (l.cliente_id) return h(`<p class="suave">Já convertido em cliente.</p>`);
      const b = h('<button class="btn verde" style="margin-top:10px">Converter em cliente</button>');
      b.onclick = async (ev) => { ev.preventDefault();
        try {
          const cli = await q(sb.from('clientes').insert({ nome: l.nome, telefone: l.telefone, origem_canal: l.canal }).select().single());
          await q(sb.from('leads').update({ status: 'convertido', cliente_id: cli.id }).eq('id', l.id));
          toast('Cliente cadastrado com a origem do lead.', 'ok'); document.querySelector('#modal [data-fechar]').click();
        } catch (e) { erro(e); } };
      return b;
    } });
  return c;
}

async function abaDiario(ctx) {
  const el = ctx.el;
  const canais = (await lista('mkt_canais', { ordem: 'ordem' })).filter(c => c.pago);
  el.innerHTML = `<div class="barra"><label>De<input type="date" data-de value="${inicioMes()}"></label><label>Até<input type="date" data-ate value="${hojeISO()}"></label>
    <span class="suave">Os dados de Google Ads e Meta Ads entram sozinhos quando a integração estiver ativa. Aqui você também pode lançar à mão.</span><span class="espaco"></span><button class="btn primario" data-novo>+ Lançar dia</button></div><div data-lista></div>`;
  const campos = async () => [{ nome: 'data', rotulo: 'Data', tipo: 'date', req: true, padrao: hojeISO() },
    { nome: 'canal', rotulo: 'Canal', tipo: 'select', req: true, opcoes: canais.map(c => ({ v: c.codigo, t: c.nome })) },
    { nome: 'campanha_id', rotulo: 'Campanha', tipo: 'select', opcoes: (await lista('mkt_campanhas')).map(c => ({ v: c.id, t: c.nome })) },
    { nome: 'investimento', rotulo: 'Investimento (R$)', tipo: 'money', req: true }, { nome: 'impressoes', rotulo: 'Impressões', tipo: 'number' }, { nome: 'cliques', rotulo: 'Cliques', tipo: 'number' },
    { nome: 'leads', rotulo: 'Leads / mensagens', tipo: 'number' }, { nome: 'conversoes', rotulo: 'Conversões', tipo: 'number' }];
  const editar = async (r) => {
    const cs = await campos();
    if (r && r.origem !== 'manual') return toast('Linha importada automaticamente: não se edita à mão.', '');
    abrirModal({ titulo: r ? 'Editar dia' : 'Lançar investimento do dia', corpo: formulario(cs, r || {}), botoes: [
      ...(r ? [{ texto: 'Excluir', classe: 'perigo', acao: async () => { if (!(await confirmar('Excluir esta linha?'))) return false; await q(sb.from('mkt_diario').delete().eq('id', r.id)); } }] : []),
      { texto: 'Cancelar' }, { texto: 'Salvar', classe: 'primario', acao: async c => {
        const d = lerFormulario(c, cs); ['impressoes', 'cliques', 'leads', 'conversoes'].forEach(k => d[k] = d[k] || 0);
        if (r) await q(sb.from('mkt_diario').update(d).eq('id', r.id)); else await q(sb.from('mkt_diario').insert({ ...d, origem: 'manual' }));
        toast('Salvo.', 'ok');
      } }] });
  };
  const carregar = async () => {
    try {
      const ls = await q(sb.from('mkt_diario').select('*, mkt_canais(nome), mkt_campanhas(nome)').gte('data', el.querySelector('[data-de]').value).lte('data', el.querySelector('[data-ate]').value).order('data', { ascending: false }));
      const cont = el.querySelector('[data-lista]');
      const s = k => l => N(l.reduce((a, x) => a + Number(x[k]), 0));
      cont.innerHTML = tabelaHTML(ls, [{ t: 'Data', v: l => dataBR(l.data) }, { t: 'Canal', v: l => esc(l.mkt_canais?.nome || l.canal) }, { t: 'Campanha', v: l => esc(l.mkt_campanhas?.nome || '') },
        { t: 'Investimento', v: l => R$(l.investimento), num: true, total: l => R$(l.reduce((a, x) => a + Number(x.investimento), 0)) },
        { t: 'Impressões', v: l => N(l.impressoes), num: true, total: s('impressoes') }, { t: 'Cliques', v: l => N(l.cliques), num: true, total: s('cliques') },
        { t: 'CPC', v: l => l.cliques ? R$(l.investimento / l.cliques) : '', num: true }, { t: 'Leads', v: l => N(l.leads), num: true, total: s('leads') },
        { t: 'Origem', v: l => l.origem === 'manual' ? 'manual' : '<span class="tag azul">automática</span>' }], { clicavel: true, rodape: true, vazio: 'Nenhum dado no período.' });
      cont.querySelectorAll('tbody tr').forEach(tr => tr.onclick = () => editar(ls[tr.dataset.i]));
    } catch (e) { erro(e); }
  };
  el.querySelectorAll('input').forEach(i => i.onchange = carregar);
  el.querySelector('[data-novo]').onclick = () => editar(null);
  ctx.vivo(['mkt_diario', 'mkt_campanhas'], carregar);
  await carregar();
}

async function abaCampanhas(ctx) {
  const canais = await lista('mkt_canais', { ordem: 'ordem' });
  await crud(ctx, { tabela: 'mkt_campanhas', titulo: 'campanha', busca: ['nome', 'id_externo'], select: '*, mkt_canais(nome)',
    colunas: [{ t: 'Campanha', v: c => `<b>${esc(c.nome)}</b>` }, { t: 'Canal', v: c => esc(c.mkt_canais?.nome || '') }, { t: 'ID na plataforma', v: c => esc(c.id_externo || '') }, { t: 'Situação', v: c => c.ativa ? 'ativa' : 'parada' }],
    campos: [{ nome: 'nome', rotulo: 'Nome', req: true }, { nome: 'canal', rotulo: 'Canal', tipo: 'select', req: true, opcoes: canais.map(c => ({ v: c.codigo, t: c.nome })) },
      { nome: 'id_externo', rotulo: 'ID na plataforma (opcional)' }, { nome: 'ativa', rotulo: 'Ativa', tipo: 'check', padrao: true }], padroes: { ativa: true } });
}

async function abaCanais(ctx) {
  await crud(ctx, { tabela: 'mkt_canais', titulo: 'canal', ordem: 'ordem', chave: 'codigo', busca: ['nome'],
    colunas: [{ t: 'Canal', v: c => `<b>${esc(c.nome)}</b>` }, { t: 'Tipo', v: c => c.pago ? '<span class="tag laranja">anúncio pago</span>' : 'orgânico' }, { t: 'Situação', v: c => c.ativo ? 'ativo' : 'inativo' }],
    campos: (c) => [...(c ? [] : [{ nome: 'codigo', rotulo: 'Código (sem espaço)', req: true }]), { nome: 'nome', rotulo: 'Nome', req: true }, { nome: 'pago', rotulo: 'É anúncio pago', tipo: 'check' },
      { nome: 'ativo', rotulo: 'Ativo', tipo: 'check', padrao: true }, { nome: 'ordem', rotulo: 'Ordem', tipo: 'number' }],
    antesSalvar: d => ({ ...d, ordem: d.ordem || 0 }), padroes: { ativo: true } });
}

async function abaIntegracoes(ctx) {
  const el = ctx.el;
  const carregar = async () => {
    try {
      const is = await q(sb.from('mkt_integracoes').select('*, mkt_canais(nome)'));
      const ST = { nao_configurada: ['Não configurada', 'cinza'], ativa: ['Ativa', 'verde'], erro: ['Com erro', 'vermelho'], pausada: ['Pausada', 'amarelo'] };
      el.innerHTML = `<p class="suave">A sincronização roda no servidor (Supabase Edge Function), uma vez por hora, e grava o investimento, cliques e leads de cada dia. As chaves de acesso do Google Ads e da Meta ficam guardadas só no servidor, nunca nesta tela.</p>` +
        tabelaHTML(is, [{ t: 'Plataforma', v: i => `<b>${esc(i.mkt_canais?.nome || i.canal)}</b>` }, { t: 'Situação', v: i => { const [t, c] = ST[i.status] || [i.status, 'cinza']; return `<span class="tag ${c}">${t}</span>`; } },
          { t: 'Conta de anúncios', v: i => esc(i.conta_externa || '—') }, { t: 'Última sincronização', v: i => i.ultima_sync ? dataHoraBR(i.ultima_sync) : '—' }, { t: 'Último erro', v: i => esc(i.ultimo_erro || '') }]);
    } catch (e) { erro(e); }
  };
  ctx.vivo(['mkt_integracoes'], carregar);
  await carregar();
}
