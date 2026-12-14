// Grupo Indicadores: cada indicador é uma tela própria (ideia do sistema Business).
// Mesmo desenho em todas: período → cartões → evolução dos últimos 12 meses → detalhes → "Como ler".
import { sb, q, rpc, esc, R$, N, pct, dataBR, hojeISO, addDias, inicioMes, fimMes, toast, erro, pode,
  abrirModal, formulario, lerFormulario, tabelaHTML, graficoBarras, graficoLinha, curto } from '../core.js';

const varia = (a, b) => Number(b) ? ((Number(a) - Number(b)) / Math.abs(Number(b)) * 100) : null;
const seta = (v, subirEhBom = true) => v == null ? '' : `<small class="${(v >= 0) === subirEhBom ? 'pos' : 'neg'}">${v >= 0 ? '▲' : '▼'} ${pct(Math.abs(v))}</small>`;
const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const rotMes = iso => MES[Number(iso.slice(5, 7)) - 1] + '/' + iso.slice(2, 4);
const cor = ok => ok == null ? '' : ok ? 'verde' : 'vermelho';

// contas que vários indicadores usam
function calc(d, par = {}) {
  const fat = Number(d.faturamento), pecas = Number(d.pecas), cmv = Number(d.cmv), desp = d.despesas || {};
  const totDesp = ['pessoal', 'despesa', 'marketing', 'financeiro', 'custo'].reduce((s, k) => s + Number(desp[k] || 0), 0);
  const resultado = fat - cmv - Number(d.taxas_cartao) - Number(d.imposto_estimado) - totDesp;
  const m = d.marketing || {}, inv = Number(m.investimento || 0);
  return {
    fat, pecas, cmv, desp, totDesp, resultado, inv, m,
    cmvPct: pecas ? cmv / pecas * 100 : 0, margem: fat ? resultado / fat * 100 : null,
    cac: m.novos_pagos ? inv / m.novos_pagos : null, roas: inv ? Number(m.faturamento_pago) / inv : null, cpl: m.leads ? inv / m.leads : null,
    metaFat: Number(d.meta_faturamento || 0), metaTicket: Number(par.meta_ticket || 0), metaCmv: Number(par.meta_cmv_pct || 60)
  };
}

// últimos 12 meses fechados até o mês do fim do período (um fn_indicadores por mês)
async function serie12(fim) {
  const meses = []; let ini = inicioMes(fim);
  for (let i = 0; i < 12; i++) { meses.unshift(ini); ini = inicioMes(addDias(ini, -1)); }
  const hoje = hojeISO();
  const ds = await Promise.all(meses.map(m => { const f = fimMes(m); return rpc('fn_indicadores', { p_ini: m, p_fim: f > hoje ? hoje : f }); }));
  return meses.map((m, i) => ({ mes: m, d: ds[i] }));
}

async function editarMetas() {
  const ps = await q(sb.from('parametros').select('*').order('chave'));
  const campos = ps.map(p => ({ nome: p.chave, rotulo: p.nome, tipo: 'money' }));
  abrirModal({ titulo: 'Metas e parâmetros', corpo: formulario(campos, Object.fromEntries(ps.map(p => [p.chave, p.valor]))), botoes: [{ texto: 'Cancelar' }, { texto: 'Salvar', classe: 'primario', acao: async c => {
    const d = lerFormulario(c, campos);
    for (const p of ps) if (Number(d[p.chave] ?? 0) !== Number(p.valor)) await q(sb.from('parametros').update({ valor: d[p.chave] ?? 0 }).eq('chave', p.chave));
    toast('Salvo.', 'ok');
  } }] });
}

// esqueleto comum das telas de indicador
async function telaIndicador(ctx, def) {
  const el = ctx.el;
  el.innerHTML = `<div class="barra"><label>De<input type="date" data-de value="${inicioMes()}"></label><label>Até<input type="date" data-ate value="${hojeISO()}"></label>
    <button class="btn" data-p="mes">Mês atual</button><button class="btn" data-p="ant">Mês anterior</button><button class="btn" data-p="90">Últimos 90 dias</button><button class="btn" data-p="ano">Ano</button>
    <span class="espaco"></span>${pode('indicadores') ? '<button class="btn" data-metas>Metas e parâmetros</button>' : ''}</div>
    ${def.subtitulo ? `<p class="suave" style="margin-top:-6px">${def.subtitulo}</p>` : ''}
    <div data-cont><div class="vazio">Carregando…</div></div>`;
  let serie = null, fimSerie = null;
  const carregar = async () => {
    try {
      const de = el.querySelector('[data-de]').value, ate = el.querySelector('[data-ate]').value;
      const [d, ps] = await Promise.all([rpc('fn_indicadores', { p_ini: de, p_fim: ate }), q(sb.from('parametros').select('chave, valor'))]);
      const par = Object.fromEntries(ps.map(p => [p.chave, Number(p.valor)]));
      if (def.evolucao && (!serie || fimSerie !== inicioMes(ate))) { fimSerie = inicioMes(ate); serie = await serie12(ate); }
      const c = calc(d, par);
      const ev = def.evolucao ? serie.map(s => ({ mes: s.mes, v: def.evolucao.valor(s.d, calc(s.d, par)) })) : [];
      el.querySelector('[data-cont]').innerHTML = `
        <div class="kpis">${def.cartoes(d, c).join('')}</div>
        ${def.evolucao ? `<div class="grade g2"><div class="card"><h2>${esc(def.evolucao.titulo)} · últimos 12 meses</h2>
            ${(def.evolucao.linha ? graficoLinha : graficoBarras)(ev, { rotulo: x => rotMes(x.mes), valor: x => Number(x.v) || 0 })}</div>
          <div class="card"><h2>Mês a mês</h2>${tabelaHTML([...ev].reverse(), [{ t: 'Mês', v: x => rotMes(x.mes) },
            { t: def.evolucao.titulo, v: x => def.evolucao.formato ? def.evolucao.formato(x.v) : R$(x.v), num: true },
            { t: 'vs mês anterior', v: x => { const i = ev.indexOf(x); return i > 0 ? seta(varia(x.v, ev[i - 1].v), def.evolucao.subirEhBom !== false) : ''; }, num: true }])}</div></div>` : ''}
        ${def.detalhes ? def.detalhes(d, c) : ''}
        ${def.comoLer ? `<div class="card"><h2>Como ler</h2><p class="suave">${def.comoLer}</p></div>` : ''}`;
    } catch (e) { erro(e); }
  };
  el.querySelectorAll('input').forEach(i => i.onchange = carregar);
  el.querySelectorAll('[data-p]').forEach(b => b.onclick = () => {
    const p = b.dataset.p, hoje = hojeISO();
    const [de, ate] = p === 'mes' ? [inicioMes(), hoje] : p === 'ant' ? [inicioMes(addDias(inicioMes(), -1)), addDias(inicioMes(), -1)]
      : p === 'ano' ? [hoje.slice(0, 4) + '-01-01', hoje] : [addDias(hoje, -89), hoje];
    el.querySelector('[data-de]').value = de; el.querySelector('[data-ate]').value = ate; carregar();
  });
  const bm = el.querySelector('[data-metas]'); if (bm) bm.onclick = editarMetas;
  ctx.vivo(def.tabelas || ['ordens', 'lancamentos', 'parametros'], () => { serie = null; return carregar(); });
  await carregar();
}

// ===================== telas =====================
export const ind_faturamento = ctx => telaIndicador(ctx, {
  subtitulo: 'Quanto a loja vendeu, em quantas ordens, e o valor médio de cada uma.',
  cartoes: (d, c) => [
    `<div class="kpi ${c.metaFat ? cor(c.fat >= c.metaFat * (d.periodo.dias / 30)) : ''}"><small>Faturamento</small><b>${R$(c.fat)}</b>${seta(varia(c.fat, d.faturamento_anterior))}${c.metaFat ? `<small>meta ${R$(c.metaFat)} · ${pct(c.fat / c.metaFat * 100)}</small>` : ''}</div>`,
    `<div class="kpi"><small>Ordens / vendas</small><b>${N(d.qtd)}</b></div>`,
    `<div class="kpi ${c.metaTicket ? cor(d.ticket >= c.metaTicket) : ''}"><small>Ticket médio</small><b>${R$(d.ticket)}</b>${c.metaTicket ? `<small>meta ${R$(c.metaTicket)}</small>` : ''}</div>`,
    `<div class="kpi"><small>Serviços</small><b>${R$(d.servicos)}</b><small>${(Number(d.servicos) + c.pecas) ? pct(d.servicos / (Number(d.servicos) + c.pecas) * 100) + ' do total' : ''}</small></div>`,
    `<div class="kpi"><small>Peças</small><b>${R$(c.pecas)}</b></div>`, `<div class="kpi"><small>Descontos</small><b>${R$(d.descontos)}</b></div>`],
  evolucao: { titulo: 'Faturamento', valor: d => d.faturamento },
  detalhes: d => `<div class="grade g2"><div class="card"><h2>Por tipo de atendimento</h2>${tabelaHTML(Object.entries(d.por_tipo || {}).map(([t, v]) => ({ t, ...v })), [
      { t: 'Tipo', v: x => ({ oficina: 'Oficina', estetica: 'Estética', balcao: 'Balcão' }[x.t] || esc(x.t)) }, { t: 'Ordens', v: x => N(x.qtd), num: true },
      { t: 'Faturamento', v: x => R$(x.valor), num: true }, { t: 'Ticket', v: x => R$(x.valor / x.qtd), num: true }], { vazio: 'Sem vendas no período.' })}</div>
    <div class="card"><h2>Faturamento por dia</h2>${graficoBarras(d.por_dia || [], { rotulo: x => dataBR(x.dia).slice(0, 5), valor: x => Number(x.valor) })}</div></div>`,
  comoLer: 'Faturamento é a soma das ordens e vendas faturadas no período. A seta compara com o mesmo número de dias do período anterior. Ticket médio = faturamento ÷ número de ordens.'
});

// ===================== RESULTADO (12 meses, competência ou caixa) =====================
// Mesma base da DRE. Competência só tem receita a partir das OS no sistema (nov/2026);
// antes disso o histórico do Oficina Inteligente está no contas a receber, então o padrão é Caixa.
function resumoDRE(d) {
  const n = x => Number(x || 0), L = d.linhas || [];
  const g = (...ls) => L.filter(x => ls.includes(x.dre_linha)).reduce((a, x) => a + n(x.valor), 0);
  const receita = n(d.receita_servicos_oficina) + n(d.receita_estetica) + n(d.receita_pecas) + (d.receitas || []).reduce((a, x) => a + n(x.valor), 0);
  const imp = n(d.imposto_lancado) > 0 ? n(d.imposto_lancado) : n(d.imposto_estimado);
  const deducoes = n(d.descontos) + imp + n(d.taxas_cartao) + g('deducao');
  const custos = n(d.cmv_pecas) + g('custo'), pessoal = g('pessoal'), despesas = g('despesa'), marketing = g('marketing'), financeiro = g('financeiro');
  const resultado = receita - deducoes - custos - pessoal - despesas - marketing - financeiro;
  return { receita, deducoes, custos, pessoal, despesas, marketing, financeiro, resultado, investimentos: g('investimento') };
}

export async function ind_resultado(ctx) {
  const el = ctx.el, anoAtual = Number(hojeISO().slice(0, 4));
  el.innerHTML = `<div class="barra"><label>Ano<select data-ano>${[0, 1, 2, 3].map(i => `<option>${anoAtual - i}</option>`).join('')}</select></label>
    <label>Regime<select data-reg><option value="caixa">Caixa (recebido e pago)</option><option value="competencia">Competência (OS concluídas)</option></select></label>
    <span class="espaco"></span><a class="btn" href="#/dre">Abrir a DRE completa</a></div>
    <div data-cont><div class="vazio">Carregando…</div></div>`;
  const carregar = async () => {
    try {
      const ano = el.querySelector('[data-ano]').value, reg = el.querySelector('[data-reg]').value, hoje = hojeISO();
      const meses = []; for (let m = 1; m <= 12; m++) { const iso = `${ano}-${String(m).padStart(2, '0')}-01`; if (iso <= hoje) meses.push(iso); }
      const ds = await Promise.all(meses.map(m => rpc(reg === 'caixa' ? 'fn_dre_caixa' : 'fn_dre', { p_ini: m, p_fim: fimMes(m) > hoje ? hoje : fimMes(m) })));
      const rs = ds.map(resumoDRE), soma = k => rs.reduce((a, r) => a + r[k], 0);
      const semOS = reg === 'competencia' ? rs.map(r => r.receita === 0) : rs.map(() => false);
      const validos = rs.filter((_, i) => !semOS[i]);
      const n = rs.length, ult = n - 1, ant = n - 2;
      const totRec = validos.reduce((a, r) => a + r.receita, 0), totRes = validos.reduce((a, r) => a + r.resultado, 0);
      const marg = (r, rec) => rec ? pct(r / rec * 100) : '–';
      const linhas = [['Receita', 'receita', 1], ['(−) Impostos, taxas e deduções', 'deducoes', -1], ['(−) Custos (peças, materiais, terceiros)', 'custos', -1],
        ['(−) Pessoal', 'pessoal', -1], ['(−) Despesas de ocupação e administrativas', 'despesas', -1], ['(−) Marketing', 'marketing', -1], ['(−) Despesas financeiras', 'financeiro', -1]];
      const cel = (v, i, cls = '') => `<td class="num ${cls}">${semOS[i] ? '<span class="suave">–</span>' : v ? R$(v) : '<span class="suave">–</span>'}</td>`;
      el.querySelector('[data-cont]').innerHTML = `
        ${semOS.some(x => x) ? `<div class="card fx-alerta">No regime de competência a receita vem das OS concluídas, que só existem no sistema a partir de nov/2026 (antes, o histórico do Oficina Inteligente entrou como recebimentos). Meses sem OS aparecem com "–" e ficam fora dos totais. Para ver o ano inteiro use <b>Caixa</b>.</div>` : ''}
        <div class="kpis">
          <div class="kpi"><small>Receita ${semOS.some(x => x) ? 'dos meses com OS' : 'no ano'}</small><b>${R$(totRec)}</b></div>
          <div class="kpi ${cor(totRes >= 0)}"><small>Resultado ${semOS.some(x => x) ? 'dos meses com OS' : 'no ano'}</small><b>${R$(totRes)}</b><small>margem ${marg(totRes, totRec)}</small></div>
          <div class="kpi"><small>Média mensal</small><b>${R$(validos.length ? totRes / validos.length : 0)}</b><small>${validos.length} mês(es)</small></div>
          ${n ? `<div class="kpi ${semOS[ult] ? '' : cor(rs[ult].resultado >= 0)}"><small>Resultado de ${rotMes(meses[ult])}${meses[ult] === inicioMes(hoje) ? ' (até hoje)' : ''}</small><b>${semOS[ult] ? '–' : R$(rs[ult].resultado)}</b>${ant >= 0 && !semOS[ult] && !semOS[ant] ? seta(varia(rs[ult].resultado, rs[ant].resultado)) + '<small> vs mês anterior</small>' : ''}</div>` : ''}
        </div>
        <div class="card"><h2>Resultado por mês</h2>${graficoBarras(meses.map((m, i) => ({ r: rotMes(m), v: semOS[i] ? 0 : rs[i].resultado })), { cor: '#16a34a' })}
          <p class="suave">Verde: sobrou dinheiro no mês. Vermelho: faltou. Passe o mouse para ver o valor.</p></div>
        <div class="tabela-wrap fluxo-grade"><table class="fluxo">
          <tr><th class="fx-nome">Mês a mês · ${reg === 'caixa' ? 'caixa' : 'competência'}</th>${meses.map(m => `<th class="num">${rotMes(m)}</th>`).join('')}<th class="num">Total</th></tr>
          ${linhas.map(([nome, k, sinal], j) => `<tr class="${j === 0 ? 'fx-tipo' : ''}"><td class="fx-nome">${nome}</td>${rs.map((r, i) => cel(sinal * r[k], i)).join('')}<td class="num"><b>${R$(sinal * validos.reduce((a, r) => a + r[k], 0))}</b></td></tr>`).join('')}
          <tr class="fx-saldo"><td class="fx-nome">= Resultado</td>${rs.map((r, i) => cel(r.resultado, i, r.resultado < 0 ? 'neg' : '')).join('')}<td class="num"><b>${R$(totRes)}</b></td></tr>
          <tr><td class="fx-nome">Margem</td>${rs.map((r, i) => `<td class="num suave">${semOS[i] ? '–' : marg(r.resultado, r.receita)}</td>`).join('')}<td class="num">${marg(totRes, totRec)}</td></tr>
          <tr><td class="fx-nome suave">Investimentos (fora do resultado)</td>${rs.map((r, i) => cel(-r.investimentos, i, 'suave')).join('')}<td class="num suave">${R$(-soma('investimentos'))}</td></tr>
        </table></div>
        <div class="card"><h2>Como ler</h2><p class="suave"><b>Caixa:</b> o que de fato entrou e saiu das contas no mês (pela data do pagamento), por categoria. Compras de peças entram quando são pagas.
          <b>Competência:</b> receita das OS concluídas no mês, peças pelo custo de quem foi vendido (CMV) e despesas pelo vencimento. Transferências, empréstimos e retiradas de sócios ficam fora. O detalhe de cada linha está na DRE.</p></div>`;
    } catch (e) { erro(e); }
  };
  el.querySelectorAll('select').forEach(s => s.onchange = carregar);
  ctx.vivo(['lancamentos', 'lancamento_rateios', 'ordens', 'parametros'], carregar);
  await carregar();
}

// barra de período reaproveitada pelas telas de análise
function barraPeriodo(el, padrao = 'ano', extra = '') {
  const hoje = hojeISO(), ant = inicioMes(addDias(inicioMes(), -1)), ini = padrao === 'ano' ? hoje.slice(0, 4) + '-01-01' : padrao === '90' ? addDias(hoje, -89) : padrao === 'ant' ? ant : inicioMes(), fim = padrao === 'ant' ? addDias(inicioMes(), -1) : hoje;
  return `<div class="barra"><label>De<input type="date" data-de value="${ini}"></label><label>Até<input type="date" data-ate value="${fim}"></label>
    <button class="btn" data-p="mes">Mês atual</button><button class="btn" data-p="ant">Mês anterior</button><button class="btn" data-p="90">Últimos 90 dias</button><button class="btn" data-p="ano">Ano</button><button class="btn" data-p="12">12 meses</button>
    <span class="espaco"></span>${extra}</div>`;
}
function ligarPeriodo(el, carregar) {
  el.querySelectorAll('input[type=date]').forEach(i => i.onchange = carregar);
  el.querySelectorAll('[data-p]').forEach(b => b.onclick = () => {
    const p = b.dataset.p, hoje = hojeISO();
    const [de, ate] = p === 'mes' ? [inicioMes(), hoje] : p === 'ant' ? [inicioMes(addDias(inicioMes(), -1)), addDias(inicioMes(), -1)]
      : p === 'ano' ? [hoje.slice(0, 4) + '-01-01', hoje] : p === '12' ? [inicioMes(addDias(inicioMes(), -330)), hoje] : [addDias(hoje, -89), hoje];
    el.querySelector('[data-de]').value = de; el.querySelector('[data-ate]').value = ate; carregar();
  });
}
const pctDe = (a, b) => Number(b) ? pct(Number(a) / Number(b) * 100) : '–';

// ===================== TAXAS DE CARTÃO =====================
export async function ind_taxas(ctx) {
  const el = ctx.el;
  el.innerHTML = barraPeriodo(el, 'ano', pode('indicadores', 'ind_taxas') ? '<button class="btn primario" data-tx>Taxas contratadas</button>' : '')
    + `<p class="suave" style="margin-top:-6px">Quanto foi vendido em cada maquininha, a taxa que fica com ela e quanto tempo o dinheiro demora a cair.</p><div data-cont><div class="vazio">Carregando…</div></div>`;
  const carregar = async () => {
    try {
      const d = await rpc('fn_taxas_cartao', { p_ini: el.querySelector('[data-de]').value, p_fim: el.querySelector('[data-ate]').value });
      const bruto = Number(d.bruto), taxa = Number(d.taxa), outros = Object.values(d.outros_recebimentos || {}).reduce((a, v) => a + Number(v), 0);
      const efetiva = bruto ? taxa / bruto * 100 : 0;
      const lentos = (d.por_faixa || []).length ? (d.por_maquina || []).filter(m => Number(m.prazo) > 20) : [];
      el.querySelector('[data-cont]').innerHTML = `
        <div class="kpis">
          <div class="kpi"><small>Vendido no cartão</small><b>${R$(bruto)}</b><small>${N(d.vendas)} vendas · ${pctDe(bruto, bruto + outros)} do que entrou</small></div>
          <div class="kpi vermelho"><small>Taxa estimada (fica na maquininha)</small><b>${R$(taxa)}</b><small>${pct(efetiva)} do vendido no cartão</small></div>
          <div class="kpi"><small>Pix, dinheiro e boleto no período</small><b>${R$(outros)}</b><small>sem taxa de maquininha</small></div>
          <div class="kpi ${Number(d.prazo_medio) > 20 ? 'laranja' : ''}"><small>Prazo médio para cair</small><b>${d.prazo_medio == null ? '–' : Number(d.prazo_medio).toLocaleString('pt-BR')} dias</b><small>da venda até o recebimento</small></div>
        </div>
        ${lentos.length ? `<div class="card fx-alerta"><b>Atenção ao prazo:</b> ${lentos.map(m => `${esc(m.maquina)} leva em média ${Number(m.prazo).toLocaleString('pt-BR')} dias para pagar`).join('; ')}. Débito normalmente cai no dia seguinte: confira o plano contratado (planos de 30 dias costumam ter taxa menor; antecipar tem custo).</div>` : ''}
        <div class="grade g2">
          <div class="card"><h2>Por maquininha</h2>${tabelaHTML(d.por_maquina || [], [{ t: 'Maquininha', v: x => `<b>${esc(x.maquina)}</b>` },
            { t: 'Vendido', v: x => R$(x.bruto), num: true, total: () => R$(bruto) }, { t: '% do cartão', v: x => pctDe(x.bruto, bruto), num: true },
            { t: 'Vendas', v: x => N(x.vendas), num: true }, { t: 'Taxa estimada', v: x => R$(x.taxa), num: true, total: () => R$(taxa) },
            { t: 'Taxa efetiva', v: x => pctDe(x.taxa, x.bruto), num: true }, { t: 'Prazo', v: x => x.prazo != null ? Number(x.prazo).toLocaleString('pt-BR') + ' d' : '', num: true }], { rodape: true, vazio: 'Sem vendas no cartão no período.' })}</div>
          <div class="card"><h2>Taxa por modalidade</h2>${tabelaHTML(d.por_faixa || [], [{ t: 'Maquininha', v: x => esc(x.maquina) }, { t: 'Modalidade', v: x => esc(x.faixa) },
            { t: 'Taxa contratada', v: x => x.taxa_pct == null ? '<span class="tag laranja">não cadastrada</span>' : pct(x.taxa_pct), num: true },
            { t: 'Vendido', v: x => R$(x.bruto), num: true }, { t: 'Taxa', v: x => R$(x.taxa), num: true }], { vazio: '—' })}</div>
        </div>
        <div class="card"><h2>Mês a mês</h2>${graficoBarras((d.por_mes || []).map(m => ({ r: rotMes(m.mes + '-01'), v: Number(m.taxa) })), { cor: '#dc2626' })}
          ${tabelaHTML(d.por_mes || [], [{ t: 'Mês', v: m => rotMes(m.mes + '-01') }, { t: 'Débito', v: m => R$(m.debito || 0), num: true }, { t: 'Crédito à vista', v: m => R$(m.credito_vista || 0), num: true },
            { t: 'Crédito parcelado', v: m => R$(m.credito_parc || 0), num: true }, { t: 'Total no cartão', v: m => `<b>${R$(m.bruto)}</b>`, num: true },
            { t: 'Taxa estimada', v: m => R$(m.taxa), num: true }, { t: '%', v: m => pctDe(m.taxa, m.bruto), num: true }], { vazio: '—' })}</div>
        <div class="grade g2">
          <div class="card"><h2>Por bandeira</h2>${tabelaHTML(d.por_bandeira || [], [{ t: 'Maquininha', v: x => esc(x.maquina) }, { t: 'Bandeira', v: x => esc(x.bandeira) },
            { t: 'Tipo', v: x => x.modalidade === 'debito' ? 'Débito' : 'Crédito' }, { t: 'Vendido', v: x => R$(x.bruto), num: true }, { t: 'Taxa', v: x => R$(x.taxa), num: true }], { vazio: '—' })}</div>
          <div class="card"><h2>Crédito por número de parcelas</h2>${tabelaHTML(d.por_parcelas || [], [{ t: 'Parcelas', v: x => x.parcelas + 'x' }, { t: 'Vendas', v: x => N(x.vendas), num: true },
            { t: 'Vendido', v: x => R$(x.bruto), num: true }, { t: 'Taxa', v: x => R$(x.taxa), num: true }, { t: '%', v: x => pctDe(x.taxa, x.bruto), num: true }], { vazio: '—' })}</div>
        </div>
        <div class="card"><h2>Simulação</h2>
          <div class="barra"><label>Se a taxa média fosse (%)<input type="number" step="0.01" data-sim-taxa value="${(Math.max(efetiva - 0.5, 0)).toFixed(2)}"></label>
            <label>Se esta parte do cartão fosse para Pix (%)<input type="number" step="1" data-sim-pix value="10"></label></div>
          <div class="kpis" data-sim></div></div>
        <div class="card"><h2>Como ler</h2><p class="suave">O histórico do Oficina Inteligente traz o valor <b>bruto</b> de cada venda no cartão (maquininha, bandeira e parcelas), mas não traz quanto a maquininha descontou.
          Por isso a taxa aqui é <b>estimada</b> pela tabela de "Taxas contratadas": confira cada taxa no contrato ou no app da maquininha para o número ficar exato.
          Quando o extrato da conta Mercado Pago / PagSeguro for importado na Conciliação bancária, dá para comparar o que caiu de verdade com o que foi vendido e achar a taxa real.</p></div>`;
      const sim = () => {
        const t = Number(el.querySelector('[data-sim-taxa]').value || 0), p = Number(el.querySelector('[data-sim-pix]').value || 0);
        const ecoTaxa = taxa - bruto * t / 100, ecoPix = taxa * p / 100;
        el.querySelector('[data-sim]').innerHTML = `<div class="kpi verde"><small>Economia com taxa de ${pct(t)}</small><b>${R$(Math.max(ecoTaxa, 0))}</b><small>no período</small></div>
          <div class="kpi verde"><small>Economia levando ${pct(p)} do cartão para Pix</small><b>${R$(ecoPix)}</b><small>no período</small></div>`;
      };
      el.querySelectorAll('[data-sim-taxa], [data-sim-pix]').forEach(i => i.oninput = sim); sim();
    } catch (e) { erro(e); }
  };
  const editarTaxas = async () => {
    const ts = await q(sb.from('taxas_maquininha').select('*').order('maquina').order('modalidade').order('parcelas_min'));
    const corpo = document.createElement('div');
    const desenhar = () => {
      corpo.innerHTML = `<p class="suave">Taxa que cada maquininha cobra por modalidade e faixa de parcelas. Confira no contrato ou no app da maquininha.</p>
        <table class="tabela"><tr><th>Maquininha</th><th>Modalidade</th><th class="num">Parcelas de</th><th class="num">até</th><th class="num">Taxa %</th><th></th></tr>
        ${ts.map((t, i) => t._oculto ? '' : `<tr><td><input data-i="${i}" data-k="maquina" value="${esc(t.maquina)}"></td>
          <td><select data-i="${i}" data-k="modalidade"><option value="debito" ${t.modalidade === 'debito' ? 'selected' : ''}>Débito</option><option value="credito" ${t.modalidade === 'credito' ? 'selected' : ''}>Crédito</option></select></td>
          <td><input type="number" data-i="${i}" data-k="parcelas_min" value="${t.parcelas_min}" style="width:70px"></td><td><input type="number" data-i="${i}" data-k="parcelas_max" value="${t.parcelas_max}" style="width:70px"></td>
          <td><input type="number" step="0.01" data-i="${i}" data-k="taxa_pct" value="${t.taxa_pct}" style="width:90px"></td><td><button class="btn peq fantasma" data-del="${i}">Excluir</button></td></tr>`).join('')}</table>
        <button class="btn" data-mais style="margin-top:8px">+ Faixa</button>`;
      corpo.querySelectorAll('[data-k]').forEach(inp => inp.onchange = () => { const t = ts[inp.dataset.i]; t[inp.dataset.k] = inp.type === 'number' ? Number(inp.value) : inp.value; t._mudou = true; });
      corpo.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { ts[b.dataset.del]._oculto = true; desenhar(); });
      corpo.querySelector('[data-mais]').onclick = () => { ts.push({ maquina: ts[ts.length - 1]?.maquina || 'Mercado Pago', modalidade: 'credito', parcelas_min: 1, parcelas_max: 1, taxa_pct: 0, _novo: true }); desenhar(); };
    };
    desenhar();
    abrirModal({ titulo: 'Taxas contratadas das maquininhas', corpo, largo: true, botoes: [{ texto: 'Cancelar' }, { texto: 'Salvar', classe: 'primario', acao: async () => {
      for (const t of ts) {
        const dados = { maquina: t.maquina, modalidade: t.modalidade, parcelas_min: t.parcelas_min, parcelas_max: t.parcelas_max, taxa_pct: t.taxa_pct, observacao: null, atualizado_em: new Date().toISOString() };
        if (t._oculto && t.id) await q(sb.from('taxas_maquininha').delete().eq('id', t.id));
        else if (t._novo && !t._oculto) await q(sb.from('taxas_maquininha').insert(dados));
        else if (t._mudou && t.id) await q(sb.from('taxas_maquininha').update(dados).eq('id', t.id));
      }
      toast('Taxas salvas.', 'ok');
    } }] });
  };
  const bt = el.querySelector('[data-tx]'); if (bt) bt.onclick = editarTaxas;
  ligarPeriodo(el, carregar);
  ctx.vivo(['lancamentos', 'taxas_maquininha'], carregar);
  await carregar();
}

// ===================== CMV E MARGEM DAS PEÇAS =====================
export async function ind_cmv(ctx) {
  const el = ctx.el;
  el.innerHTML = barraPeriodo(el, 'ant') + `<p class="suave" style="margin-top:-6px">Quanto custaram as peças vendidas, a margem de cada área, grupo e peça, e o que foi comprado no mesmo período.</p><div data-cont><div class="vazio">Carregando…</div></div>`;
  const carregar = async () => {
    try {
      const d = await rpc('fn_cmv', { p_ini: el.querySelector('[data-de]').value, p_fim: el.querySelector('[data-ate]').value });
      const venda = Number(d.venda), custo = Number(d.custo), meta = Number(d.meta_cmv_pct || 60), cmvPct = venda ? custo / venda * 100 : 0;
      const compras = (d.compras || []).reduce((a, c) => a + Number(c.v), 0);
      const mg = x => Number(x.venda) - Number(x.custo), mgPct = x => Number(x.venda) ? mg(x) / Number(x.venda) * 100 : null;
      const colsMargem = [{ t: 'Vendido', v: x => R$(x.venda), num: true }, { t: 'Custo', v: x => R$(x.custo), num: true },
        { t: 'Margem', v: x => R$(mg(x)), num: true }, { t: 'Margem %', v: x => { const m = mgPct(x); return m == null ? '' : `<span class="${m < 100 - meta ? 'neg' : 'pos'}">${pct(m)}</span>`; }, num: true },
        { t: 'CMV %', v: x => pctDe(x.custo, x.venda), num: true }];
      const pecas = d.por_peca || [], piores = pecas.filter(x => Number(x.venda) > 0 && !x.sem_custo).sort((a, b) => mgPct(a) - mgPct(b)).slice(0, 15);
      el.querySelector('[data-cont]').innerHTML = `
        <div class="kpis">
          <div class="kpi"><small>Venda de peças</small><b>${R$(venda)}</b><small>${N(d.itens)} itens</small></div>
          <div class="kpi"><small>CMV (custo das peças vendidas)</small><b>${R$(custo)}</b></div>
          <div class="kpi ${venda ? cor(cmvPct <= meta) : ''}"><small>CMV % da venda</small><b>${pct(cmvPct)}</b><small>meta até ${pct(meta)}</small></div>
          <div class="kpi ${cor(venda - custo >= 0)}"><small>Margem bruta das peças</small><b>${R$(venda - custo)}</b><small>${pctDe(venda - custo, venda)} da venda</small></div>
          <div class="kpi"><small>Compras de peças e materiais (vencimento)</small><b>${R$(compras)}</b><small>${venda ? pctDe(compras, custo) + ' do CMV' : ''}</small></div>
          <div class="kpi ${Number(d.sem_custo) ? 'laranja' : ''}"><small>Peças vendidas sem custo</small><b>${N(d.sem_custo)}</b><small>${R$(d.venda_sem_custo)} vendidos</small></div>
        </div>
        ${!d.itens ? '<div class="card fx-alerta">As OS só existem no sistema a partir de nov/2026: escolha um período a partir daí.</div>' : ''}
        <div class="grade g2">
          <div class="card"><h2>Por área</h2>${tabelaHTML(d.por_area || [], [{ t: 'Área', v: x => `<b>${esc(x.area)}</b>` }, ...colsMargem], { vazio: '—' })}</div>
          <div class="card"><h2>Compras no período × CMV</h2>${tabelaHTML(d.compras || [], [{ t: 'Categoria', v: c => esc(c.codigo + ' ' + c.nome) }, { t: 'Comprado', v: c => R$(c.v), num: true, total: () => R$(compras) }], { rodape: true, vazio: 'Sem compras no período.' })}
            <p class="suave">Comprado mais que o CMV: estoque aumentou (ou compra de material de serviço). Comprado bem menos: estoque está sendo consumido.</p></div>
        </div>
        <div class="card"><h2>Por grupo de peça</h2>${tabelaHTML((d.por_grupo || []).slice(0, 40), [{ t: 'Área', v: x => esc(x.area) }, { t: 'Grupo', v: x => `<b>${esc(x.grupo)}</b>` }, { t: 'Qtd', v: x => N(x.qtd), num: true }, ...colsMargem], { vazio: '—' })}</div>
        <div class="grade g2">
          <div class="card"><h2>Peças que mais venderam</h2>${tabelaHTML(pecas.slice(0, 25), [{ t: 'Peça', v: x => esc(x.descricao) }, { t: 'Qtd', v: x => N(x.qtd), num: true }, ...colsMargem.filter((_, i) => i !== 1 && i !== 4)], { vazio: '—' })}</div>
          <div class="card"><h2>Menores margens</h2>${tabelaHTML(piores, [{ t: 'Peça', v: x => esc(x.descricao) }, { t: 'Qtd', v: x => N(x.qtd), num: true }, ...colsMargem.filter((_, i) => i !== 4)], { vazio: '—' })}
            <p class="suave">Peças vendidas com margem abaixo de ${pct(100 - meta)} aparecem em vermelho: revise o preço de venda ou o custo de compra.</p></div>
        </div>
        ${Number(d.sem_custo) ? `<div class="card"><h2>Peças vendidas sem custo</h2>${tabelaHTML(d.sem_custo_lista || [], [{ t: 'OS', v: x => x.numero }, { t: 'Peça', v: x => esc(x.descricao) }, { t: 'Qtd', v: x => N(x.quantidade), num: true }, { t: 'Vendido', v: x => R$(x.total), num: true }])}
          <p class="suave">Sem custo a margem fica inflada. Cadastre o custo no produto (Cadastros › Peças e produtos) ou lance a NF-e de entrada.</p></div>` : ''}
        <div class="card"><h2>Como ler</h2><p class="suave">CMV = quantidade × custo de cada peça vendida nas OS concluídas no período (custo gravado na OS; se faltar, o custo do cadastro do produto).
          Margem % = (venda − custo) ÷ venda. A meta de CMV fica em "Metas e parâmetros".</p></div>`;
    } catch (e) { erro(e); }
  };
  ligarPeriodo(el, carregar);
  ctx.vivo(['ordens', 'ordem_itens', 'produtos', 'lancamentos', 'parametros'], carregar);
  await carregar();
}

export const ind_caixa = ctx => telaIndicador(ctx, {
  subtitulo: 'Dinheiro em conta hoje e quanto deve ter daqui a 30, 60 e 90 dias com o que está a pagar e a receber.',
  cartoes: (d) => [
    `<div class="kpi"><small>Saldo hoje</small><b>${R$(d.saldo_hoje)}</b></div>`,
    `<div class="kpi ${cor(d.projecao.d30 >= 0)}"><small>Projeção 30 dias</small><b>${R$(d.projecao.d30)}</b></div>`,
    `<div class="kpi ${cor(d.projecao.d60 >= 0)}"><small>60 dias</small><b>${R$(d.projecao.d60)}</b></div>`,
    `<div class="kpi ${cor(d.projecao.d90 >= 0)}"><small>90 dias</small><b>${R$(d.projecao.d90)}</b></div>`,
    `<div class="kpi"><small>A receber</small><b>${R$(d.receber_aberto)}</b><small class="neg">${R$(d.receber_vencido)} vencido</small></div>`,
    `<div class="kpi"><small>A pagar</small><b>${R$(d.pagar_aberto)}</b><small class="neg">${R$(d.pagar_vencido)} vencido</small></div>`],
  detalhes: d => `<div class="card"><h2>Saldo projetado</h2>${graficoLinha([{ r: 'Hoje', v: Number(d.saldo_hoje) }, { r: '30 dias', v: Number(d.projecao.d30) },
      { r: '60 dias', v: Number(d.projecao.d60) }, { r: '90 dias', v: Number(d.projecao.d90) }])}
    <p><a href="#/fluxo">Abrir o fluxo de caixa dia a dia ›</a></p></div>`,
  comoLer: 'Projeção = saldo de hoje + contas a receber − contas a pagar com vencimento até a data. Projeção negativa avisa com antecedência que vai faltar dinheiro.',
  tabelas: ['lancamentos', 'contas_bancarias', 'parametros']
});

// ===================== SERVIÇOS E PEÇAS MAIS VENDIDOS (ampliado) =====================
export async function ind_mais_vendidos(ctx) {
  const el = ctx.el;
  el.innerHTML = barraPeriodo(el, 'ant') + `<div class="barra">
      <label>Mostrar<select data-tipo><option value="">Serviços e peças</option><option value="servico">Só serviços</option><option value="peca">Só peças</option></select></label>
      <label>Área<select data-area><option value="">Todas</option></select></label>
      <label>Ordenar por<select data-ord><option value="valor">Valor vendido</option><option value="qtd">Quantidade</option><option value="os">Nº de OS</option><option value="margem">Margem %</option><option value="cresc">Crescimento</option><option value="queda">Maior queda</option></select></label>
      <label>Buscar<input data-busca placeholder="Nome do serviço ou peça"></label></div>
    <div data-cont><div class="vazio">Carregando…</div></div>`;
  let d = null, todos = false;
  const n = Number, mgPct = x => x.tipo === 'peca' && n(x.valor) && n(x.custo) ? (n(x.valor) - n(x.custo)) / n(x.valor) * 100 : null;
  const tagTipo = t => t === 'peca' ? '<span class="tag azul">peça</span>' : '<span class="tag verde">serviço</span>';
  const desenhar = () => {
    const tipo = el.querySelector('[data-tipo]').value, area = el.querySelector('[data-area]').value, ord = el.querySelector('[data-ord]').value;
    const busca = el.querySelector('[data-busca]').value.trim().toUpperCase();
    let its = (d.itens || []).filter(x => (!tipo || x.tipo === tipo) && (!area || x.area === area) && (!busca || x.descricao.includes(busca)));
    const totF = its.reduce((a, x) => a + n(x.valor || 0), 0);
    // curva ABC sobre o valor (A = 80% do faturado, B = até 95%, C = resto)
    let acum = 0; const abc = new Map();
    [...its].sort((a, b) => n(b.valor || 0) - n(a.valor || 0)).forEach(x => { acum += n(x.valor || 0); abc.set(x, totF ? (acum / totF <= .8 ? 'A' : acum / totF <= .95 ? 'B' : 'C') : 'C'); });
    const cresc = x => n(x.valor || 0) - n(x.valor_ant || 0);
    const chave = { valor: x => n(x.valor || 0), qtd: x => n(x.qtd || 0), os: x => n(x.os || 0), margem: x => mgPct(x) ?? -1e9, cresc, queda: x => -cresc(x) }[ord];
    its.sort((a, b) => chave(b) - chave(a));
    const top10 = [...its].sort((a, b) => n(b.valor || 0) - n(a.valor || 0)).slice(0, 10).reduce((a, x) => a + n(x.valor || 0), 0);
    const comp = (a, b) => seta(varia(a, b));
    const nA = [...abc.values()].filter(v => v === 'A').length;
    const max = Math.max(...its.slice(0, 15).map(x => Math.abs(chave(x))), 1);
    const fmtChave = x => ord === 'qtd' ? N(x.qtd) : ord === 'os' ? N(x.os) + ' OS' : ord === 'margem' ? (mgPct(x) == null ? '–' : pct(mgPct(x))) : ord === 'cresc' || ord === 'queda' ? R$(cresc(x)) : R$(x.valor || 0);
    const lista = todos ? its : its.slice(0, 50);
    el.querySelector('[data-cont]').innerHTML = `
      <div class="kpis">
        <div class="kpi"><small>Total vendido</small><b>${R$(d.total)}</b>${comp(d.total, d.total_ant)}<small> vs período anterior (${R$(d.total_ant)})</small></div>
        <div class="kpi"><small>Serviços</small><b>${R$(d.servicos)}</b>${comp(d.servicos, d.servicos_ant)}<small> ${pctDe(d.servicos, d.total)} do total</small></div>
        <div class="kpi"><small>Peças</small><b>${R$(d.pecas)}</b>${comp(d.pecas, d.pecas_ant)}<small> ${pctDe(d.pecas, d.total)} do total</small></div>
        <div class="kpi"><small>Ordens de serviço</small><b>${N(d.os)}</b>${comp(d.os, d.os_ant)}</div>
        <div class="kpi"><small>Itens diferentes vendidos</small><b>${N(d.itens_distintos)}</b><small>${nA} itens fazem 80% do faturado (curva A)</small></div>
        <div class="kpi"><small>Concentração</small><b>${pctDe(top10, totF)}</b><small>do valor vem dos 10 maiores itens</small></div>
      </div>
      ${!d.os ? '<div class="card fx-alerta">As OS só existem no sistema a partir de nov/2026: escolha um período a partir daí.</div>' : ''}
      <div class="card"><h2>Top 15 · ${el.querySelector('[data-ord] option:checked').text.toLowerCase()}</h2>
        <div class="barras-h">${its.slice(0, 15).map(x => `<div class="bh-linha" data-det="${its.indexOf(x)}"><span class="bh-nome">${tagTipo(x.tipo)} ${esc(x.descricao)}</span>
          <span class="bh-barra"><i style="width:${Math.max(Math.abs(chave(x)) / max * 100, 1)}%;${chave(x) < 0 ? 'background:#dc2626' : x.tipo === 'peca' ? 'background:#2563eb' : ''}"></i></span><b class="bh-valor">${fmtChave(x)}</b></div>`).join('') || '<div class="vazio">Nada no período.</div>'}</div></div>
      <div class="card"><h2>Ranking completo <small class="suave">(${its.length} itens · clique para ver as OS e a evolução)</small></h2>${tabelaHTML(lista, [
        { t: '#', v: x => its.indexOf(x) + 1, num: true }, { t: 'Item', v: x => `${tagTipo(x.tipo)} <b>${esc(x.descricao)}</b>` },
        { t: 'Área', v: x => esc(x.area) }, { t: 'Grupo', v: x => esc(x.grupo) }, { t: 'Qtd', v: x => N(x.qtd || 0), num: true }, { t: 'OS', v: x => N(x.os || 0), num: true },
        { t: 'Vendido', v: x => R$(x.valor || 0), num: true }, { t: '% do total', v: x => pctDe(x.valor || 0, totF), num: true },
        { t: 'ABC', v: x => `<span class="tag ${{ A: 'verde', B: 'azul', C: 'cinza' }[abc.get(x)]}">${abc.get(x)}</span>` },
        { t: 'Preço médio', v: x => n(x.qtd) ? R$(n(x.valor) / n(x.qtd)) : '', num: true },
        { t: 'Margem', v: x => { const m = mgPct(x); return m == null ? '' : `<span class="${m < 30 ? 'neg' : 'pos'}">${pct(m)}</span>`; }, num: true },
        { t: 'vs anterior', v: x => n(x.valor_ant) ? seta(varia(x.valor || 0, x.valor_ant)) : (n(x.valor) ? '<span class="tag laranja">novo</span>' : ''), num: true },
        { t: 'Quem executou', v: x => esc(x.executores || '') }], { clicavel: true, vazio: 'Nenhum item.' })}
        ${!todos && its.length > 50 ? `<button class="btn" data-todos>Mostrar os ${its.length} itens</button>` : ''}</div>
      <div class="grade g2">
        <div class="card"><h2>Por área</h2>${tabelaHTML((d.por_area || []).filter(x => !tipo || x.tipo === tipo), [{ t: 'Tipo', v: x => tagTipo(x.tipo) }, { t: 'Área', v: x => `<b>${esc(x.area)}</b>` },
          { t: 'OS', v: x => N(x.os), num: true }, { t: 'Vendido', v: x => R$(x.valor), num: true }, { t: '% do total', v: x => pctDe(x.valor, d.total), num: true },
          { t: 'Margem', v: x => x.tipo === 'peca' && n(x.valor) ? pct((n(x.valor) - n(x.custo)) / n(x.valor) * 100) : '', num: true }], { vazio: '—' })}</div>
        <div class="card"><h2>Por grupo</h2>${tabelaHTML((d.por_grupo || []).filter(x => (!tipo || x.tipo === tipo) && (!area || x.area === area)).slice(0, 20), [{ t: 'Tipo', v: x => tagTipo(x.tipo) }, { t: 'Grupo', v: x => `<b>${esc(x.grupo)}</b>` },
          { t: 'Qtd', v: x => N(x.qtd), num: true }, { t: 'Vendido', v: x => R$(x.valor), num: true }, { t: 'Margem', v: x => x.tipo === 'peca' && n(x.valor) ? pct((n(x.valor) - n(x.custo)) / n(x.valor) * 100) : '', num: true }], { vazio: '—' })}</div>
      </div>
      <div class="grade g2">
        <div class="card"><h2>Por quem executou</h2>${tabelaHTML(d.por_executor || [], [{ t: 'Executor', v: x => `<b>${esc(x.executor)}</b>` }, { t: 'OS', v: x => N(x.os), num: true },
          { t: 'Serviços', v: x => R$(x.servicos || 0), num: true }, { t: 'Peças', v: x => R$(x.pecas || 0), num: true }, { t: 'Total', v: x => R$(x.valor), num: true }], { vazio: '—' })}</div>
        <div class="card"><h2>Por modelo de veículo</h2>${tabelaHTML(d.por_veiculo || [], [{ t: 'Modelo', v: x => `<b>${esc(x.marca)}</b>` }, { t: 'OS', v: x => N(x.os), num: true },
          { t: 'Vendido', v: x => R$(x.valor), num: true }, { t: 'Ticket', v: x => x.os ? R$(n(x.valor) / n(x.os)) : '', num: true }], { vazio: '—' })}</div>
      </div>
      <div class="card"><h2>Vendidos juntos na mesma OS</h2>${tabelaHTML(d.juntos || [], [{ t: 'Item', v: x => esc(x.a) }, { t: 'Junto com', v: x => esc(x.b) }, { t: 'OS', v: x => N(x.os), num: true }], { vazio: 'Nenhum par repetido no período.' })}
        <p class="suave">Ajuda a montar pacotes e a lembrar a equipe de oferecer o item que costuma acompanhar.</p></div>
      <div class="card"><h2>Como ler</h2><p class="suave">Itens das OS concluídas no período. A seta compara com o mesmo número de dias logo antes. Curva ABC: A são os itens que somam 80% do valor vendido (os que mais importam), B os próximos 15% e C o resto.
        Margem só para peças (venda − custo da peça). "Novo" é item que não vendeu no período anterior.</p></div>`;
    el.querySelectorAll('[data-det]').forEach(r => r.onclick = () => detalhe(its[Number(r.dataset.det)]));
    el.querySelectorAll('.card table tbody tr').forEach(tr => { if (tr.closest('.card').querySelector('h2')?.textContent.startsWith('Ranking')) tr.onclick = () => detalhe(lista[Number(tr.dataset.i)]); });
    const bt = el.querySelector('[data-todos]'); if (bt) bt.onclick = () => { todos = true; desenhar(); };
  };
  const detalhe = async (x) => {
    if (!x) return;
    try {
      const de = el.querySelector('[data-de]').value, ate = el.querySelector('[data-ate]').value;
      const r = await rpc('fn_mais_vendidos_item', { p_tipo: x.tipo, p_descricao: x.descricao, p_ini: de, p_fim: ate });
      const corpo = document.createElement('div');
      corpo.innerHTML = `<div class="kpis"><div class="kpi"><small>Vendido no período</small><b>${R$(x.valor || 0)}</b></div><div class="kpi"><small>Quantidade</small><b>${N(x.qtd || 0)}</b></div>
          <div class="kpi"><small>OS</small><b>${N(x.os || 0)}</b></div><div class="kpi"><small>Clientes</small><b>${N(x.clientes || 0)}</b></div>
          ${mgPct(x) != null ? `<div class="kpi"><small>Margem</small><b>${pct(mgPct(x))}</b></div>` : ''}</div>
        <h3>Evolução por mês</h3>${graficoBarras((r.por_mes || []).map(m => ({ r: rotMes(m.mes + '-01'), v: n(m.valor) })), { altura: 200 })}
        ${tabelaHTML(r.por_mes || [], [{ t: 'Mês', v: m => rotMes(m.mes + '-01') }, { t: 'Qtd', v: m => N(m.qtd), num: true }, { t: 'Vendido', v: m => R$(m.valor), num: true }, { t: 'Preço médio', v: m => R$(m.preco), num: true }])}
        <h3>OS do período</h3>${tabelaHTML(r.os || [], [{ t: 'OS', v: o => o.numero }, { t: 'Data', v: o => dataBR(o.dia) }, { t: 'Veículo', v: o => esc([o.placa, o.veiculo_desc].filter(Boolean).join(' · ')) },
          { t: 'Executor', v: o => esc(o.executor || '') }, { t: 'Qtd', v: o => N(o.quantidade), num: true }, { t: 'Unitário', v: o => R$(o.valor_unit), num: true }, { t: 'Total', v: o => R$(o.total), num: true }], { vazio: 'Nenhuma OS no período.' })}`;
      abrirModal({ titulo: `${x.tipo === 'peca' ? 'Peça' : 'Serviço'}: ${x.descricao}`, corpo, largo: true });
    } catch (e) { erro(e); }
  };
  const carregar = async () => {
    try {
      d = await rpc('fn_mais_vendidos', { p_ini: el.querySelector('[data-de]').value, p_fim: el.querySelector('[data-ate]').value });
      const sel = el.querySelector('[data-area]'), atual = sel.value;
      sel.innerHTML = '<option value="">Todas</option>' + [...new Set((d.itens || []).map(x => x.area))].sort().map(a => `<option ${a === atual ? 'selected' : ''}>${esc(a)}</option>`).join('');
      desenhar();
    } catch (e) { erro(e); }
  };
  el.querySelectorAll('[data-tipo], [data-area], [data-ord]').forEach(s => s.onchange = () => { todos = false; d && desenhar(); });
  el.querySelector('[data-busca]').oninput = () => d && desenhar();
  ligarPeriodo(el, carregar);
  ctx.vivo(['ordens', 'ordem_itens', 'produtos'], carregar);
  await carregar();
}

export const ind_equipe = ctx => telaIndicador(ctx, {
  subtitulo: 'Quanto cada funcionário vendeu no período.',
  cartoes: (d) => { const f = d.por_funcionario || []; const top = f[0];
    return [`<div class="kpi"><small>Funcionários com venda</small><b>${N(f.length)}</b></div>`,
      `<div class="kpi"><small>Maior venda</small><b>${top ? R$(top.valor) : '—'}</b><small>${top ? esc(top.nome) : ''}</small></div>`]; },
  detalhes: d => `<div class="card"><h2>Por funcionário</h2>${tabelaHTML(d.por_funcionario || [], [{ t: 'Funcionário', v: x => esc(x.nome) }, { t: 'Ordens', v: x => x.ordens, num: true },
    { t: 'Vendido', v: x => R$(x.valor), num: true }, { t: 'Ticket', v: x => x.ordens ? R$(x.valor / x.ordens) : '', num: true }], { vazio: 'Sem vendas.' })}</div>`
});

export const ind_marketing = ctx => telaIndicador(ctx, {
  subtitulo: 'Quanto foi investido em anúncios e quanto voltou em clientes e faturamento.',
  cartoes: (d, c) => [
    `<div class="kpi"><small>Investimento em anúncios</small><b>${R$(c.inv)}</b></div>`,
    `<div class="kpi"><small>Leads</small><b>${N(c.m.leads)}</b><small>${c.cpl != null ? 'custo por lead ' + R$(c.cpl) : ''}</small></div>`,
    `<div class="kpi"><small>Cliques</small><b>${N(c.m.cliques)}</b></div>`,
    `<div class="kpi"><small>Clientes novos</small><b>${N(c.m.novos_clientes)}</b><small>${N(c.m.novos_pagos)} vieram de anúncio</small></div>`,
    `<div class="kpi"><small>CAC (custo por cliente de anúncio)</small><b>${c.cac != null ? R$(c.cac) : '—'}</b></div>`,
    `<div class="kpi ${c.roas != null ? cor(c.roas >= 3) : ''}"><small>ROAS (faturamento ÷ investimento)</small><b>${c.roas != null ? N(c.roas.toFixed(2)) + 'x' : '—'}</b></div>`],
  evolucao: { titulo: 'Investimento', valor: (d, c) => c.inv, subirEhBom: false },
  detalhes: (d, c) => `<div class="card"><h2>Por canal</h2>${tabelaHTML(c.m.por_canal || [], [{ t: 'Canal', v: x => esc(x.nome) + (x.pago ? ' <span class="tag laranja">pago</span>' : '') },
    { t: 'Investimento', v: x => R$(x.investimento), num: true }, { t: 'Leads', v: x => N(x.leads), num: true }, { t: 'Clientes novos', v: x => N(x.novos_clientes), num: true },
    { t: 'Faturamento', v: x => R$(x.faturamento), num: true }, { t: 'ROAS', v: x => x.investimento > 0 ? N((x.faturamento / x.investimento).toFixed(2)) + 'x' : '', num: true }], { vazio: 'Sem dados de canal no período.' })}</div>`,
  comoLer: 'CAC = investimento ÷ clientes novos que vieram de anúncio. ROAS = faturamento desses clientes ÷ investimento; acima de 3x (verde) o anúncio está se pagando bem.',
  tabelas: ['mkt_diario', 'leads', 'clientes', 'ordens', 'parametros']
});
