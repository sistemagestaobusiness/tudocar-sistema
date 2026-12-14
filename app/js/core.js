import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { CONFIG } from './config.js';

export const sb = createClient(CONFIG.url, CONFIG.key, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  realtime: { params: { eventsPerSecond: 20 } }
});

export const estado = { user: null, usuario: null, telas: [], cfg: {}, perfil: null };

// ===================== formatacao =====================
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const num = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 });
export const R$ = v => brl.format(Number(v || 0));
export const N = v => num.format(Number(v || 0));
export const pct = v => (Number(v || 0)).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%';
export function dataBR(d) {
  if (!d) return '';
  const s = String(d);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) { const [a, m, dd] = s.split('-'); return `${dd}/${m}/${a}`; }
  return new Date(s).toLocaleDateString('pt-BR', { timeZone: CONFIG.fuso });
}
export function dataHoraBR(d) {
  if (!d) return '';
  return new Date(d).toLocaleString('pt-BR', { timeZone: CONFIG.fuso, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
export function hojeISO() {
  return new Date().toLocaleDateString('en-CA', { timeZone: CONFIG.fuso });
}
export function addDias(iso, n) { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); }
export function inicioMes(iso = hojeISO()) { return iso.slice(0, 8) + '01'; }
export function fimMes(iso = hojeISO()) { const d = new Date(iso.slice(0, 8) + '01T12:00:00'); d.setMonth(d.getMonth() + 1); d.setDate(0); return d.toISOString().slice(0, 10); }
export function mesBR(iso) { const [a, m] = iso.split('-'); return `${m}/${a}`; }
export function numero(v) {
  if (v === null || v === undefined || v === '') return 0;
  if (typeof v === 'number') return v;
  const s = String(v).trim().replace(/\s/g, '').replace('R$', '');
  if (s.includes(',')) return Number(s.replace(/\./g, '').replace(',', '.')) || 0;
  return Number(s) || 0;
}
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function h(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }

// ===================== avisos =====================
export function toast(msg, tipo = '') {
  const el = h(`<div class="toast ${tipo}">${esc(msg)}</div>`);
  document.getElementById('toasts').appendChild(el);
  setTimeout(() => el.remove(), tipo === 'erro' ? 7000 : 3500);
}
export function erro(e) {
  const m = e?.message || e?.error_description || String(e);
  console.error(e);
  toast(traduzErro(m), 'erro');
}
function traduzErro(m) {
  if (/row-level security|permission denied|violates row-level/i.test(m)) return 'Sem permissão para esta ação (ou sua sessão expirou).';
  if (/duplicate key/i.test(m)) return 'Já existe um registro com esses dados.';
  if (/violates foreign key/i.test(m)) return 'Este registro está em uso em outro cadastro.';
  if (/JWT expired/i.test(m)) return 'Sessão expirada. Entre novamente.';
  return m;
}

// Executa consulta e trata erro
export async function q(promessa) {
  const { data, error } = await promessa;
  if (error) throw error;
  return data;
}
export async function rpc(fn, args) { return q(sb.rpc(fn, args)); }

// ===================== modal =====================
let modalResolver = null;
export function abrirModal({ titulo, corpo, botoes = [], largo = false, aoAbrir }) {
  const fundo = document.getElementById('modal-fundo');
  const m = document.getElementById('modal');
  m.className = 'modal' + (largo ? ' largo' : '');
  m.innerHTML = `<div class="modal-cab"><h3>${esc(titulo)}</h3><button class="btn fantasma" data-fechar>✕</button></div>
    <div class="modal-corpo"></div><div class="modal-rod"></div>`;
  const c = m.querySelector('.modal-corpo');
  if (typeof corpo === 'string') c.innerHTML = corpo; else if (corpo) c.appendChild(corpo);
  const rod = m.querySelector('.modal-rod');
  if (!botoes.length) rod.remove();
  botoes.forEach(b => {
    const bt = h(`<button class="btn ${b.classe || ''}">${esc(b.texto)}</button>`);
    bt.onclick = async () => {
      if (!b.acao) return fecharModal();
      bt.disabled = true;
      try { const r = await b.acao(c); if (r !== false) fecharModal(); }
      catch (e) { erro(e); } finally { bt.disabled = false; }
    };
    rod.appendChild(bt);
  });
  m.querySelector('[data-fechar]').onclick = fecharModal;
  fundo.classList.remove('hidden');
  if (aoAbrir) aoAbrir(c);
  const pri = c.querySelector('input,select,textarea'); if (pri) setTimeout(() => pri.focus(), 30);
  return c;
}
export function fecharModal() {
  document.getElementById('modal-fundo').classList.add('hidden');
  document.getElementById('modal').innerHTML = '';
  if (modalResolver) { modalResolver(null); modalResolver = null; }
  if (modalFechouCb) { const cb = modalFechouCb; modalFechouCb = null; cb(); }
}
let modalFechouCb = null;
// Imprime so o conteudo do modal aberto (relatorios, holerites, checklist)
export function imprimirModal() {
  document.body.classList.add('imprimir-modal');
  const tirar = () => { document.body.classList.remove('imprimir-modal'); window.removeEventListener('afterprint', tirar); };
  window.addEventListener('afterprint', tirar);
  window.print();
  setTimeout(tirar, 1500);
}
export function aoFecharModal(cb) { modalFechouCb = cb; }

export function confirmar(texto, titulo = 'Confirmar') {
  return new Promise(res => {
    abrirModal({ titulo, corpo: `<p>${esc(texto)}</p>`, botoes: [
      { texto: 'Cancelar', acao: () => { res(false); } },
      { texto: 'Confirmar', classe: 'primario', acao: () => { res(true); } }
    ] });
  });
}
export function perguntar(titulo, rotulo, { minimo = 0, valor = '' } = {}) {
  return new Promise(res => {
    abrirModal({ titulo, corpo: `<label>${esc(rotulo)}<textarea id="perg">${esc(valor)}</textarea></label>`, botoes: [
      { texto: 'Cancelar', acao: () => res(null) },
      { texto: 'Confirmar', classe: 'primario', acao: c => {
        const v = c.querySelector('#perg').value.trim();
        if (v.length < minimo) { toast(`Escreva pelo menos ${minimo} letras.`, 'erro'); return false; }
        res(v);
      } }
    ] });
  });
}

// ===================== formularios =====================
// campos: [{nome, rotulo, tipo:'text|number|money|date|datetime|select|check|textarea|email|tel', opcoes:[{v,t}], req, larg:'g2'}]
export function formulario(campos, valores = {}) {
  const f = h(`<div class="grade g2"></div>`);
  campos.forEach(c => {
    const v = valores[c.nome] ?? c.padrao ?? '';
    let input;
    if (c.tipo === 'select') {
      input = `<select name="${c.nome}" ${c.req ? 'required' : ''}>${c.vazio !== false ? '<option value="">—</option>' : ''}${(c.opcoes || []).map(o => `<option value="${esc(o.v)}" ${String(o.v) === String(v) ? 'selected' : ''}>${esc(o.t)}</option>`).join('')}</select>`;
    } else if (c.tipo === 'check') {
      f.appendChild(h(`<label class="check" style="${c.inteiro ? 'grid-column:1/-1' : ''}"><input type="checkbox" name="${c.nome}" ${v ? 'checked' : ''}> ${esc(c.rotulo)}</label>`));
      return;
    } else if (c.tipo === 'textarea') {
      input = `<textarea name="${c.nome}">${esc(v)}</textarea>`;
    } else {
      const tipo = { money: 'text', number: 'number', date: 'date', datetime: 'datetime-local', email: 'email', tel: 'tel' }[c.tipo] || 'text';
      let val = v;
      if (c.tipo === 'money' && v !== '') val = Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      if (c.tipo === 'datetime' && v) val = new Date(v).toLocaleString('sv-SE', { timeZone: CONFIG.fuso }).slice(0, 16).replace(' ', 'T');
      input = `<input type="${tipo}" name="${c.nome}" value="${esc(val)}" ${c.req ? 'required' : ''} ${c.tipo === 'number' ? 'step="any"' : ''} ${c.tipo === 'money' ? 'inputmode="decimal"' : ''} ${c.placeholder ? `placeholder="${esc(c.placeholder)}"` : ''}>`;
    }
    f.appendChild(h(`<label style="${c.inteiro || c.tipo === 'textarea' ? 'grid-column:1/-1' : ''}">${esc(c.rotulo)}${c.req ? ' *' : ''}${input}</label>`));
  });
  return f;
}
export function lerFormulario(el, campos) {
  const r = {};
  for (const c of campos) {
    const i = el.querySelector(`[name="${c.nome}"]`);
    if (!i) continue;
    let v;
    if (c.tipo === 'check') v = i.checked;
    else if (c.tipo === 'money' || c.tipo === 'number') v = i.value === '' ? (c.req ? NaN : null) : numero(i.value);
    else if (c.tipo === 'datetime') v = i.value ? new Date(i.value).toISOString() : null;
    else v = i.value.trim() === '' ? null : i.value.trim();
    if (c.req && (v === null || v === '' || Number.isNaN(v))) throw new Error(`Preencha: ${c.rotulo}`);
    r[c.nome] = v;
  }
  return r;
}

// ===================== tempo real =====================
// Um canal para todas as tabelas; cada tela registra as tabelas de que depende.
const ouvintes = new Set();
let canal = null;
export function iniciarTempoReal() {
  if (canal) sb.removeChannel(canal);
  canal = sb.channel('tudocar-ao-vivo')
    .on('postgres_changes', { event: '*', schema: 'public' }, p => {
      ouvintes.forEach(o => { if (o.tabelas.includes(p.table)) o.disparar(p); });
    })
    .subscribe(status => {
      const el = document.getElementById('ao-vivo');
      if (!el) return;
      const ok = status === 'SUBSCRIBED';
      el.className = 'ao-vivo ' + (ok ? 'on' : 'off');
      el.title = ok ? 'Atualização ao vivo ligada' : 'Reconectando…';
      if (ok) ouvintes.forEach(o => o.disparar({ reconexao: true }));
    });
}
export function pararTempoReal() { if (canal) sb.removeChannel(canal); canal = null; }
// Registra: quando qualquer uma das tabelas mudar, chama fn (agrupado em 250 ms). Retorna funcao para cancelar.
export function aoVivo(tabelas, fn) {
  let t = null;
  const o = { tabelas, disparar: () => { clearTimeout(t); t = setTimeout(() => fn(), 250); } };
  ouvintes.add(o);
  return () => { clearTimeout(t); ouvintes.delete(o); };
}

// ===================== telas =====================
// Cada tela retorna uma funcao de limpeza; aoVivo registrados via ctx.vivo sao limpos ao trocar de tela.
export function criarCtx(container) {
  const limpar = [];
  return {
    el: container,
    vivo(tabelas, fn) { limpar.push(aoVivo(tabelas, fn)); },
    aoSair(fn) { limpar.push(fn); },
    destruir() { limpar.forEach(f => { try { f(); } catch (e) { } }); limpar.length = 0; }
  };
}
export const pode = (...telas) => telas.some(t => estado.telas.includes(t) || (estado.telasBase || []).includes(t));

// ===================== cache de listas (ao vivo) =====================
const cache = {};
export async function lista(tabela, { colunas = '*', ordem = 'nome', filtro } = {}, recarregar = false) {
  const chave = tabela + colunas + ordem + JSON.stringify(filtro || {});
  if (!recarregar && cache[chave]) return cache[chave];
  let qb = sb.from(tabela).select(colunas).order(ordem);
  if (filtro) Object.entries(filtro).forEach(([k, v]) => { qb = qb.eq(k, v); });
  cache[chave] = await q(qb);
  return cache[chave];
}
export function limparCache(tabela) { Object.keys(cache).forEach(k => { if (!tabela || k.startsWith(tabela)) delete cache[k]; }); }
// limpa o cache da tabela imediatamente a cada evento ao vivo (antes das telas recarregarem)
ouvintes.add({ tabelas: ['clientes', 'veiculos', 'produtos', 'servicos', 'funcionarios', 'fornecedores', 'contas_bancarias', 'categorias_financeiras', 'formas_pagamento', 'mkt_canais', 'mkt_campanhas', 'eventos_folha', 'usuarios', 'perfis', 'telas', 'checklist_modelos', 'checklist_modelo_itens'], disparar: p => limparCache(p.table) });

// ===================== tabela HTML =====================
// cols: [{t:'Título', v: linha => html, num:true, total: linhas => valor}]
export function tabelaHTML(linhas, cols, { clicavel = false, vazio = 'Nenhum registro.', rodape = false } = {}) {
  if (!linhas.length) return `<div class="tabela-wrap"><div class="vazio">${esc(vazio)}</div></div>`;
  return `<div class="tabela-wrap"><table><thead><tr>${cols.map(c => `<th class="${c.num ? 'num' : ''}">${esc(c.t)}</th>`).join('')}</tr></thead>
  <tbody>${linhas.map((l, i) => `<tr class="${clicavel ? 'clicavel' : ''}" data-i="${i}">${cols.map(c => `<td class="${c.num ? 'num' : ''}">${c.v(l) ?? ''}</td>`).join('')}</tr>`).join('')}</tbody>
  ${rodape ? `<tfoot><tr>${cols.map(c => `<td class="${c.num ? 'num' : ''}">${c.total ? c.total(linhas) : ''}</td>`).join('')}</tr></tfoot>` : ''}</table></div>`;
}

// ===================== CRUD generico =====================
// cfg: {tabela, titulo, colunas, campos, ordem, busca:[cols], podeIncluir, podeEditar, podeApagar, depois(linha), filtroFixo, antesSalvar(dados,linha), extraBotoes(linha)}
export async function crud(ctx, cfg) {
  const el = ctx.el;
  el.innerHTML = `<div class="barra">
      <label style="min-width:260px">Buscar<input type="search" data-busca placeholder="Digite para filtrar"></label>
      ${cfg.filtrosHTML || ''}
      <span class="espaco"></span>
      ${cfg.podeIncluir !== false ? `<button class="btn primario" data-novo>+ Novo</button>` : ''}
    </div><div data-lista><div class="vazio">Carregando…</div></div>`;
  let linhas = [];
  const desenhar = () => {
    const termo = el.querySelector('[data-busca]').value.toLowerCase().trim();
    const f = termo ? linhas.filter(l => (cfg.busca || ['nome']).some(k => String((typeof k === 'function' ? k(l) : l[k]) ?? '').toLowerCase().includes(termo))) : linhas;
    const cont = el.querySelector('[data-lista]');
    cont.innerHTML = tabelaHTML(f, cfg.colunas, { clicavel: cfg.podeEditar !== false });
    if (cfg.podeEditar !== false) cont.querySelectorAll('tbody tr').forEach(tr => tr.onclick = () => editar(f[tr.dataset.i]));
  };
  const carregar = async () => {
    try {
      let qb = sb.from(cfg.tabela).select(cfg.select || '*').order(cfg.ordem || 'nome', { ascending: cfg.asc !== false });
      if (cfg.filtro) qb = cfg.filtro(qb, el);
      linhas = await q(qb.limit(cfg.limite || 2000));
      desenhar();
    } catch (e) { erro(e); }
  };
  const editar = async (linha) => {
    const campos = typeof cfg.campos === 'function' ? await cfg.campos(linha) : cfg.campos;
    const form = formulario(campos, linha || cfg.padroes || {});
    const botoes = [];
    if (linha && cfg.podeApagar) botoes.push({ texto: 'Excluir', classe: 'perigo', acao: async () => {
      if (!(await confirmar('Excluir este registro?'))) return false;
      await q(sb.from(cfg.tabela).delete().eq(cfg.chave || 'id', linha[cfg.chave || 'id']));
      toast('Excluído.', 'ok');
    } });
    botoes.push({ texto: 'Cancelar' });
    botoes.push({ texto: 'Salvar', classe: 'primario', acao: async (c) => {
      let dados = lerFormulario(c, campos);
      if (cfg.antesSalvar) dados = await cfg.antesSalvar(dados, linha, c);
      let salvo;
      if (cfg.salvar) salvo = await cfg.salvar(dados, linha);
      else if (linha) salvo = await q(sb.from(cfg.tabela).update(dados).eq(cfg.chave || 'id', linha[cfg.chave || 'id']).select().single());
      else salvo = await q(sb.from(cfg.tabela).insert(dados).select().single());
      if (cfg.depois) await cfg.depois(salvo, c, linha);
      toast('Salvo.', 'ok');
    } });
    const corpo = h('<div></div>');
    corpo.appendChild(form);
    if (linha && cfg.extra) { const ex = await cfg.extra(linha); if (ex) corpo.appendChild(ex); }
    abrirModal({ titulo: (linha ? 'Editar ' : 'Novo ') + (cfg.titulo || ''), corpo, botoes, largo: cfg.largo });
  };
  el.querySelector('[data-busca]').oninput = desenhar;
  const nv = el.querySelector('[data-novo]'); if (nv) nv.onclick = () => editar(null);
  el.querySelectorAll('[data-filtro]').forEach(s => s.onchange = carregar);
  ctx.vivo([cfg.tabela, ...(cfg.tabelasExtras || [])], carregar);
  await carregar();
  return { recarregar: carregar, editar };
}

// ===================== graficos simples (SVG) =====================
// valores curtos para eixos e rótulos (R$ 12,3 mil / R$ 1,2 mi)
export const curto = v => { const a = Math.abs(v), s = v < 0 ? '-' : '';
  return a >= 1e6 ? `${s}${(a / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi` : a >= 1e3 ? `${s}${(a / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil` : `${s}${Math.round(a)}`; };
function eixoY(min, max) {
  const passo = (() => { const r = (max - min) / 4 || 1, e = Math.pow(10, Math.floor(Math.log10(r))); return [1, 2, 2.5, 5, 10].map(m => m * e).find(m => m >= r); })();
  const lo = Math.floor(min / passo) * passo, hi = Math.ceil(max / passo) * passo, ts = [];
  for (let t = lo; t <= hi + passo / 2; t += passo) ts.push(Math.round(t * 100) / 100);
  return { lo, hi: hi === lo ? lo + 1 : hi, ts };
}
// barras com eixo, linha do zero e valores negativos abaixo do zero
export function graficoBarras(dados, { altura = 240, cor = '#f07b16', corNeg = '#dc2626', rotulo = d => d.r, valor = d => d.v, mostrarValor = dados.length <= 14 } = {}) {
  if (!dados.length) return '<div class="vazio">Sem dados no período.</div>';
  const W = 760, E = 56, T = 14, B = 26, vs = dados.map(d => Number(valor(d)) || 0);
  const { lo, hi, ts } = eixoY(Math.min(0, ...vs), Math.max(0, ...vs));
  const y = v => T + (altura - T - B) * (1 - (v - lo) / (hi - lo)), bw = (W - E) / dados.length;
  return `<svg class="grafico" viewBox="0 0 ${W} ${altura}">
    ${ts.map(t => `<line x1="${E}" x2="${W}" y1="${y(t)}" y2="${y(t)}" stroke="${t === 0 ? '#9aa1ad' : '#eceef2'}"/><text x="${E - 6}" y="${y(t) + 3}" font-size="10" text-anchor="end" fill="#8a91a0">${curto(t)}</text>`).join('')}
    ${dados.map((d, i) => { const v = vs[i], y0 = y(0), y1 = y(v), x = E + i * bw;
      return `<g><title>${esc(rotulo(d))}: ${R$(v)}</title><rect x="${x + bw * .18}" y="${Math.min(y0, y1)}" width="${bw * .64}" height="${Math.max(Math.abs(y1 - y0), v ? 1 : 0)}" rx="2" fill="${v < 0 ? corNeg : cor}"/>
        ${mostrarValor && v ? `<text x="${x + bw / 2}" y="${v < 0 ? y1 + 11 : y1 - 4}" font-size="9.5" text-anchor="middle" fill="#4b5262">${curto(v)}</text>` : ''}
        <text x="${x + bw / 2}" y="${altura - 8}" font-size="10" text-anchor="middle" fill="#6b7385">${esc(rotulo(d))}</text></g>`; }).join('')}
  </svg>`;
}
export function graficoLinha(dados, { altura = 240, valor = d => d.v, rotulo = d => d.r, marcarDe = null } = {}) {
  if (!dados.length) return '<div class="vazio">Sem dados.</div>';
  const W = 760, E = 56, T = 14, B = 26, vs = dados.map(d => Number(valor(d)) || 0);
  const { lo, hi, ts } = eixoY(Math.min(0, ...vs), Math.max(0, ...vs));
  const y = v => T + (altura - T - B) * (1 - (v - lo) / (hi - lo)), x = i => E + (i + .5) * ((W - E) / dados.length);
  const passo = Math.ceil(dados.length / 12);
  return `<svg class="grafico" viewBox="0 0 ${W} ${altura}">
    ${ts.map(t => `<line x1="${E}" x2="${W}" y1="${y(t)}" y2="${y(t)}" stroke="${t === 0 ? '#dc2626' : '#eceef2'}" ${t === 0 ? 'stroke-dasharray="4 4"' : ''}/><text x="${E - 6}" y="${y(t) + 3}" font-size="10" text-anchor="end" fill="#8a91a0">${curto(t)}</text>`).join('')}
    <polyline fill="none" stroke="#2563eb" stroke-width="2" points="${dados.map((d, i) => `${x(i)},${y(vs[i])}`).join(' ')}"/>
    ${dados.map((d, i) => `<circle cx="${x(i)}" cy="${y(vs[i])}" r="3" fill="${marcarDe && marcarDe(d) ? '#f07b16' : '#2563eb'}"><title>${esc(rotulo(d))}: ${R$(vs[i])}</title></circle>`).join('')}
    ${dados.map((d, i) => i % passo === 0 ? `<text x="${x(i)}" y="${altura - 8}" font-size="10" text-anchor="middle" fill="#6b7385">${esc(rotulo(d))}</text>` : '').join('')}
  </svg>`;
}

export const STATUS_ORDEM = {
  orcamento: ['Orçamento', 'cinza'], agendada: ['Agendada', 'azul'], aberta: ['Aberta', 'azul'], em_execucao: ['Em execução', 'laranja'],
  aguardando_peca: ['Aguardando peça', 'amarelo'], concluida: ['Concluída', 'verde'], entregue: ['Entregue', 'verde'], cancelada: ['Cancelada', 'vermelho']
};
export const TIPO_ORDEM = { oficina: 'Oficina', estetica: 'Estética', balcao: 'Balcão' };
export const tagStatus = s => { const [t, c] = STATUS_ORDEM[s] || [s, 'cinza']; return `<span class="tag ${c}">${t}</span>`; };
