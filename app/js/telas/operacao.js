import { sb, q, rpc, esc, h, R$, N, numero, dataBR, dataHoraBR, hojeISO, addDias, toast, erro, lista, pode, estado,
  abrirModal, fecharModal, formulario, lerFormulario, tabelaHTML, tagStatus, TIPO_ORDEM, STATUS_ORDEM, confirmar, perguntar } from '../core.js';
import { painelVeiculos } from './cadastros.js';
import { montarChecklist } from './checklist.js';
import { abrirImportacaoOS } from './importar_oi.js';

const pct = (v, b) => b > 0 ? (v / b * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%' : '—';
const placaDe = o => o.veiculos?.placa || o.placa || '';
const veiculoDe = o => o.veiculos ? [o.veiculos.marca, o.veiculos.modelo, o.veiculos.ano].filter(Boolean).join(' ') : (o.veiculo_desc || '');

const ABERTOS = ['orcamento', 'agendada', 'aberta', 'em_execucao', 'aguardando_peca'];
const param = k => new URLSearchParams(location.hash.split('?')[1] || '').get(k);

// ===================== NOVA ORDEM =====================
export async function novaOrdem({ tipo = 'oficina', status = 'aberta', data_agendada = null } = {}) {
  const [clientes, funcs, canais] = await Promise.all([lista('clientes'), lista('funcionarios', { filtro: { ativo: true } }), lista('mkt_canais', { ordem: 'ordem' })]);
  const corpo = h(`<div>
    <div class="grade g3">
      <label>Tipo<select name="tipo">${Object.entries(TIPO_ORDEM).filter(([k]) => k !== 'balcao').map(([k, v]) => `<option value="${k}" ${k === tipo ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>Situação inicial<select name="status">
        <option value="orcamento" ${status === 'orcamento' ? 'selected' : ''}>Orçamento</option>
        <option value="aberta" ${status === 'aberta' ? 'selected' : ''}>Aberta (aprovada)</option>
        <option value="agendada" ${status === 'agendada' ? 'selected' : ''}>Agendada</option></select></label>
      <label>Data/hora agendada<input type="datetime-local" name="data_agendada" value="${data_agendada || ''}"></label>
    </div>
    <div class="grade g2" style="margin-top:12px">
      <label>Cliente * <input name="busca_cli" placeholder="Digite nome, telefone ou placa" list="dl-cli"><datalist id="dl-cli">
        ${clientes.map(c => `<option value="${esc(c.nome)}${c.telefone ? ' · ' + esc(c.telefone) : ''}" data-id="${c.id}"></option>`).join('')}</datalist></label>
      <label>&nbsp;<button class="btn" data-novo-cli>+ Cadastrar cliente novo</button></label>
      <label>Veículo<select name="veiculo_id"><option value="">— escolha o cliente —</option></select></label>
      <label>KM atual<input type="number" name="km"></label>
      <label>Responsável<select name="responsavel_id"><option value="">—</option>${funcs.map(f => `<option value="${f.id}" ${f.id === estado.usuario.funcionario_id ? 'selected' : ''}>${esc(f.nome)}</option>`).join('')}</select></label>
      <label>Como chegou (origem)<select name="origem_canal"><option value="">—</option>${canais.map(c => `<option value="${c.codigo}">${esc(c.nome)}</option>`).join('')}</select></label>
      <label style="grid-column:1/-1">Problema relatado / serviço solicitado<textarea name="problema"></textarea></label>
    </div></div>`);
  let clienteId = null;
  const achaCliente = async () => {
    const v = corpo.querySelector('[name=busca_cli]').value;
    const lst = await lista('clientes');
    const c = lst.find(x => v === x.nome + (x.telefone ? ' · ' + x.telefone : '')) || lst.find(x => x.nome === v);
    clienteId = c?.id || null;
    const sel = corpo.querySelector('[name=veiculo_id]');
    if (!clienteId) { sel.innerHTML = '<option value="">— escolha o cliente —</option>'; return; }
    if (c.origem_canal) corpo.querySelector('[name=origem_canal]').value = c.origem_canal;
    const vs = await q(sb.from('veiculos').select('*').eq('cliente_id', clienteId));
    sel.innerHTML = `<option value="">— sem veículo —</option>` + vs.map(v => `<option value="${v.id}">${esc(v.placa)} ${esc(v.modelo || '')}</option>`).join('');
    if (vs.length === 1) sel.value = vs[0].id;
  };
  corpo.querySelector('[name=busca_cli]').onchange = achaCliente;
  corpo.querySelector('[data-novo-cli]').onclick = async (ev) => {
    ev.preventDefault();
    const nome = prompt('Nome do cliente novo:'); if (!nome) return;
    const tel = prompt('Telefone / WhatsApp (opcional):') || null;
    const placa = (prompt('Placa do veículo (opcional):') || '').toUpperCase().trim();
    const modelo = placa ? prompt('Modelo do veículo (opcional):') : null;
    try {
      const c = await q(sb.from('clientes').insert({ nome, telefone: tel, origem_canal: corpo.querySelector('[name=origem_canal]').value || null }).select().single());
      if (placa) await q(sb.from('veiculos').insert({ cliente_id: c.id, placa, modelo }));
      corpo.querySelector('[name=busca_cli]').value = c.nome + (c.telefone ? ' · ' + c.telefone : '');
      await lista('clientes', {}, true);
      await achaCliente();
    } catch (e) { erro(e); }
  };
  return new Promise(res => abrirModal({ titulo: 'Nova ordem', corpo, largo: true, botoes: [{ texto: 'Cancelar', acao: () => res(null) }, { texto: 'Criar ordem', classe: 'primario', acao: async c => {
    await achaCliente();
    if (!clienteId) throw new Error('Escolha um cliente da lista (ou cadastre um novo).');
    const g = n => c.querySelector(`[name=${n}]`).value || null;
    const dados = { tipo: g('tipo'), status: g('status'), cliente_id: clienteId, veiculo_id: g('veiculo_id'), km: g('km') ? Number(g('km')) : null,
      responsavel_id: g('responsavel_id'), origem_canal: g('origem_canal'), problema: g('problema'),
      data_agendada: g('data_agendada') ? new Date(g('data_agendada')).toISOString() : null };
    if (dados.status === 'agendada' && !dados.data_agendada) throw new Error('Informe a data/hora do agendamento.');
    const o = await q(sb.from('ordens').insert(dados).select().single());
    if (dados.km && dados.veiculo_id) await sb.from('veiculos').update({ km: dados.km }).eq('id', dados.veiculo_id);
    res(o);
    location.hash = '#/ordens?id=' + o.id;
  } }] }));
}

// ===================== ORDENS =====================
export async function ordens(ctx) {
  const id = param('id');
  if (id) return detalheOrdem(ctx, id);
  const el = ctx.el;
  el.innerHTML = `<div class="barra">
    <label>Situação<select data-st><option value="abertas">Em andamento</option><option value="">Todas</option>${Object.entries(STATUS_ORDEM).map(([k, [t]]) => `<option value="${k}">${t}</option>`).join('')}</select></label>
    <label>Tipo<select data-tp><option value="">Todos</option>${Object.entries(TIPO_ORDEM).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
    <label>De<input type="date" data-de value="${addDias(hojeISO(), -90)}"></label><label>Até<input type="date" data-ate value="${hojeISO()}"></label>
    <label style="min-width:220px">Buscar<input type="search" data-busca placeholder="Nº, cliente ou placa"></label>
    <span class="espaco"></span>${pode('financeiro', 'ordens') ? '<button class="btn" data-importar>Importar do Oficina Inteligente</button>' : ''}
    ${pode('ordens', 'agenda') ? '<button class="btn primario" data-nova>+ Nova OS</button>' : ''}</div>
    <div class="kpis" data-resumo></div><div data-lista></div>`;
  let linhas = [];
  const desenhar = () => {
    const t = el.querySelector('[data-busca]').value.toLowerCase().trim();
    const f = linhas.filter(o => !t || String(o.numero) === t || (o.clientes?.nome || '').toLowerCase().includes(t) || placaDe(o).toLowerCase().includes(t));
    const cont = el.querySelector('[data-lista]');
    cont.innerHTML = tabelaHTML(f, [
      { t: 'Nº', v: o => `<b>${o.numero}</b>${o.origem === 'importacao' ? ' <span class="tag" title="Importada do Oficina Inteligente">OI</span>' : ''}` }, { t: 'Tipo', v: o => TIPO_ORDEM[o.tipo] },
      { t: 'Cliente', v: o => esc(o.clientes?.nome || '') }, { t: 'Veículo', v: o => esc([placaDe(o), o.veiculos?.modelo || o.veiculo_desc].filter(Boolean).join(' ')) },
      { t: 'Responsável', v: o => esc(o.funcionarios?.nome || o.responsavel_nome || '') }, { t: 'Situação', v: o => tagStatus(o.status) },
      { t: 'Abertura', v: o => dataBR(o.data_abertura) }, { t: 'Agendada', v: o => o.data_agendada ? dataHoraBR(o.data_agendada) : '' },
      { t: 'Total', v: o => R$(o.total), num: true, total: l => R$(l.reduce((s, o) => s + Number(o.total), 0)) }
    ], { clicavel: true, rodape: true, vazio: 'Nenhuma ordem encontrada.' });
    cont.querySelectorAll('tbody tr').forEach(tr => tr.onclick = () => { location.hash = '#/ordens?id=' + f[tr.dataset.i].id; });
    const porSt = {}; linhas.forEach(o => porSt[o.status] = (porSt[o.status] || 0) + 1);
    el.querySelector('[data-resumo]').innerHTML = Object.entries(porSt).map(([s, n]) => `<div class="kpi"><small>${STATUS_ORDEM[s]?.[0] || s}</small><b>${n}</b></div>`).join('');
  };
  const carregar = async () => {
    try {
      let qb = sb.from('ordens').select('*, clientes(nome), veiculos(placa, modelo), funcionarios(nome)').order('numero', { ascending: false });
      const st = el.querySelector('[data-st]').value, tp = el.querySelector('[data-tp]').value;
      if (st === 'abertas') qb = qb.in('status', ABERTOS);
      else {
        if (st) qb = qb.eq('status', st);
        qb = qb.gte('data_abertura', el.querySelector('[data-de]').value).lte('data_abertura', el.querySelector('[data-ate]').value + 'T23:59:59');
      }
      if (tp) qb = qb.eq('tipo', tp);
      linhas = await q(qb.limit(1000));
      desenhar();
    } catch (e) { erro(e); }
  };
  el.querySelectorAll('select, input[type=date]').forEach(i => i.onchange = carregar);
  el.querySelector('[data-busca]').oninput = desenhar;
  const bn = el.querySelector('[data-nova]'); if (bn) bn.onclick = () => novaOrdem();
  const bi = el.querySelector('[data-importar]'); if (bi) bi.onclick = () => abrirImportacaoOS();
  ctx.vivo(['ordens', 'clientes', 'veiculos'], carregar);
  await carregar();
}

async function detalheOrdem(ctx, id) {
  const el = ctx.el;
  const [servicos, produtos, funcs, formas, areas] = await Promise.all([
    lista('servicos', { ordem: 'descricao', filtro: { ativo: true } }), lista('produtos', { ordem: 'descricao', filtro: { ativo: true } }),
    lista('funcionarios', { filtro: { ativo: true } }), lista('formas_pagamento', { ordem: 'ordem', filtro: { ativo: true } }),
    lista('areas_negocio', { ordem: 'ordem', filtro: { ativo: true } })]);
  const nomeArea = c => areas.find(a => a.codigo === c)?.nome || c || '';
  const verCusto = estado.usuario?.perfil === 'GESTOR'; // margem por item só para o gestor
  const custoItem = i => Number(i.quantidade) * Number(i.tipo === 'peca' ? (Number(i.custo_unit) || Number(i.produtos?.custo) || 0) : (i.custo_unit || 0));
  let o, itens, pags, recs = [];
  const ck = montarChecklist(ctx, id);
  const carregar = async () => {
    try {
      [o, itens, pags, recs] = await Promise.all([
        q(sb.from('ordens').select('*, clientes(id, nome, telefone), veiculos(placa, marca, modelo, ano, cor), funcionarios(nome)').eq('id', id).single()),
        q(sb.from('ordem_itens').select('*, funcionarios(nome), produtos(custo)').eq('ordem_id', id).order('created_at')),
        q(sb.from('ordem_pagamentos').select('*, formas_pagamento(nome)').eq('ordem_id', id).order('criado_em')),
        pode('financeiro') ? q(sb.from('lancamentos').select('id, tipo, descricao, valor, vencimento, data_pagamento, status, forma_pagamento, origem')
          .eq('ordem_id', id).is('excluido_em', null).order('vencimento')) : Promise.resolve([])]);
      desenhar();
    } catch (e) { erro(e); el.innerHTML = '<div class="card">Ordem não encontrada ou sem permissão. <a href="#/ordens">Voltar</a></div>'; }
  };
  const desenhar = () => {
    const importada = o.origem === 'importacao';
    const trav = o.faturada || o.status === 'cancelada' || importada;
    const pago = pags.reduce((s, p) => s + Number(p.valor), 0);
    const rotulo = (o.tipo === 'balcao' ? 'Venda' : o.tipo === 'estetica' ? 'Estética' : 'OS') + ' nº ' + o.numero;
    document.getElementById('titulo-tela').textContent = rotulo;
    el.innerHTML = `
    <div class="barra"><a class="btn" href="#/${o.tipo === 'estetica' ? 'agenda' : 'ordens'}">← Voltar</a><span class="espaco"></span>
      <button class="btn" data-imprimir>Imprimir</button>
      ${!trav ? `<button class="btn" data-editar>Editar dados</button>` : ''}
      ${!trav && o.status === 'orcamento' ? `<button class="btn" data-st="aberta">Aprovar orçamento</button>` : ''}
      ${!trav && ['aberta', 'agendada', 'aguardando_peca'].includes(o.status) ? `<button class="btn" data-st="em_execucao">Iniciar execução</button>` : ''}
      ${!trav && o.status === 'em_execucao' ? `<button class="btn" data-st="aguardando_peca">Aguardando peça</button>` : ''}
      ${!trav ? `<button class="btn verde" data-st="concluida">Concluir e faturar</button>` : ''}
      ${o.faturada && o.status === 'concluida' ? `<button class="btn verde" data-st="entregue">Marcar como entregue</button>` : ''}
      ${o.faturada && !importada ? `<button class="btn" data-reabrir="aberta">Reabrir</button>` : ''}
      ${o.status !== 'cancelada' && !importada ? `<button class="btn perigo" data-cancelar>Cancelar</button>` : ''}
    </div>
    ${importada ? `<div class="card" style="border-left:4px solid var(--primaria)"><b>OS importada do Oficina Inteligente.</b>
      Enquanto o PDV não entra, a OS é feita lá: para mudar algo, altere no Oficina Inteligente e importe de novo (a OS é atualizada, sem duplicar).
      Os valores recebidos vêm do contas a receber de lá, ligados a esta OS pelo número.</div>` : ''}
    <div class="card"><div class="linha"><h2 style="margin:0">${rotulo}</h2>${tagStatus(o.status)}<span class="tag">${TIPO_ORDEM[o.tipo]}</span>
      ${o.faturada ? '<span class="tag verde">faturada</span>' : ''}<span class="direita suave">Aberta em ${dataHoraBR(o.data_abertura)}</span></div>
      <div class="grade g4" style="margin-top:12px">
        <div><small class="suave">Cliente</small><br><b>${esc(o.clientes?.nome || '—')}</b><br>${esc(o.clientes?.telefone || '')}</div>
        <div><small class="suave">Veículo</small><br><b>${esc(placaDe(o) || '—')}</b><br>${esc(veiculoDe(o))}${o.km ? ' · ' + N(o.km) + ' km' : ''}</div>
        <div><small class="suave">Responsável</small><br><b>${esc(o.funcionarios?.nome || o.responsavel_nome || '—')}</b>${o.pesquisa ? `<br><small class="suave">Como conheceu: ${esc(o.pesquisa)}</small>` : ''}</div>
        <div><small class="suave">${o.data_agendada ? 'Agendada para' : 'Concluída em'}</small><br><b>${o.data_agendada ? dataHoraBR(o.data_agendada) : (o.data_conclusao ? dataHoraBR(o.data_conclusao) : '—')}</b></div>
      </div>
      ${o.problema ? `<p><small class="suave">Solicitação</small><br>${esc(o.problema)}</p>` : ''}
      ${o.observacoes ? `<p style="white-space:pre-line"><small class="suave">Observações</small><br>${esc(o.observacoes)}</p>` : ''}
    </div>
    ${o.tipo !== 'balcao' && !importada ? '<div class="card" data-checklist></div>' : ''}
    <div class="card"><h2>Serviços e peças</h2>
      ${tabelaHTML(itens, [
        { t: 'Tipo', v: i => i.tipo === 'servico' ? '<span class="tag azul">Serviço</span>' : '<span class="tag laranja">Peça</span>' },
        { t: 'Área', v: i => esc(nomeArea(i.area)) },
        { t: 'Descrição', v: i => esc(i.descricao) + (i.codigo ? ` <small class="suave">[${esc(i.codigo)}]</small>` : '') },
        { t: 'Executor', v: i => esc(i.funcionarios?.nome || i.executor_nome || '') },
        { t: 'Qtd', v: i => N(i.quantidade), num: true }, { t: 'Valor un.', v: i => R$(i.valor_unit), num: true }, { t: 'Total', v: i => `<b>${R$(i.total)}</b>`, num: true },
        ...(verCusto ? [{ t: 'Custo', v: i => custoItem(i) ? R$(custoItem(i)) + (Number(i.custo_unit) ? '' : ' <small class="suave" title="Sem custo no item: usado o custo do cadastro do produto">cad.</small>') : (i.tipo === 'peca' ? '<span class="tag vermelho" title="Peça sem custo: margem não confiável">sem custo</span>' : '<span class="suave">–</span>'), num: true },
          { t: 'Margem R$', v: i => { const m = Number(i.total) - custoItem(i); return `<span class="${m < 0 ? 'neg' : ''}">${R$(m)}</span>`; }, num: true },
          { t: 'Margem %', v: i => { const m = Number(i.total) - custoItem(i); return `<b class="${m < 0 ? 'neg' : ''}">${pct(m, Number(i.total))}</b>`; }, num: true }] : []),
        { t: '', v: i => trav ? '' : `<button class="btn peq perigo" data-del-item="${i.id}">✕</button>` }
      ], { vazio: 'Nenhum item lançado.' })}
      ${trav ? '' : `<div class="grade g4" style="margin-top:12px;grid-template-columns:110px 150px 2fr 1fr 80px 110px 1fr auto">
        <label>Tipo<select data-i="tipo"><option value="servico">Serviço</option><option value="peca">Peça</option></select></label>
        <label>Área<select data-i="area"><option value="">(do cadastro)</option>${areas.map(a => `<option value="${a.codigo}">${esc(a.nome)}</option>`).join('')}</select></label>
        <label>Item<input data-i="item" list="dl-itens" placeholder="Buscar no cadastro ou digitar"><datalist id="dl-itens"></datalist></label>
        <label>Executor<select data-i="func"><option value="">(responsável)</option>${funcs.map(f => `<option value="${f.id}">${esc(f.nome)}</option>`).join('')}</select></label>
        <label>Qtd<input data-i="qtd" type="number" step="any" value="1"></label>
        <label>Valor un.<input data-i="valor" inputmode="decimal"></label>
        <label>&nbsp;<span data-i="info" class="suave"></span></label>
        <label>&nbsp;<button class="btn primario" data-add-item>Adicionar</button></label></div>`}
    </div>
    <div class="grade g2">
      <div class="card" ${importada ? 'hidden' : ''}><h2>Pagamento</h2>
        ${tabelaHTML(pags, [
          { t: 'Forma', v: p => esc(p.formas_pagamento?.nome || p.forma) }, { t: 'Parcelas', v: p => p.parcelas > 1 ? p.parcelas + 'x' : 'à vista' },
          { t: 'Vencimento', v: p => p.vencimento ? dataBR(p.vencimento) : '' }, { t: 'Valor', v: p => R$(p.valor), num: true },
          { t: '', v: p => trav ? '' : `<button class="btn peq perigo" data-del-pag="${p.id}">✕</button>` }
        ], { vazio: 'Nenhum pagamento informado (o valor fica "a receber").' })}
        ${trav ? '' : `<div class="grade g4" style="margin-top:10px">
          <label>Forma<select data-p="forma">${formas.map(f => `<option value="${f.codigo}">${esc(f.nome)}</option>`).join('')}</select></label>
          <label>Valor<input data-p="valor" inputmode="decimal" value="${Math.max(o.total - pago, 0).toFixed(2).replace('.', ',')}"></label>
          <label>Parcelas<input data-p="parcelas" type="number" min="1" max="24" value="1"></label>
          <label>Vencimento (a prazo)<input data-p="venc" type="date"></label></div>
          <div style="margin-top:8px"><button class="btn" data-add-pag>+ Adicionar pagamento</button></div>`}
      </div>
      <div class="card"><h2>Totais</h2>
        <table><tbody>
          <tr><td>Serviços</td><td class="num">${R$(o.total_servicos)}</td></tr>
          <tr><td>Peças</td><td class="num">${R$(o.total_pecas)}</td></tr>
          <tr><td>Desconto</td><td class="num">${trav ? R$(o.desconto) : `<input data-desconto inputmode="decimal" style="width:110px;text-align:right" value="${Number(o.desconto).toFixed(2).replace('.', ',')}">`}</td></tr>
          <tr><td><b>Total</b></td><td class="num total-grande">${R$(o.total)}</td></tr>
          ${verCusto ? (() => { const ct = itens.reduce((a, i) => a + custoItem(i), 0); return `<tr><td>Custo dos itens <small class="suave">(gestor)</small></td><td class="num">${R$(ct)}</td></tr>
          <tr><td>Margem bruta <small class="suave">(gestor)</small></td><td class="num"><b class="${o.total - ct < 0 ? 'neg' : ''}">${R$(o.total - ct)}</b> <small class="suave">${pct(o.total - ct, o.total)}</small></td></tr>`; })() : ''}
          ${importada ? '' : `<tr><td>Pagamentos informados</td><td class="num">${R$(pago)}</td></tr>
          <tr><td>${pago > o.total + 0.009 ? '<span class="neg">Pagamentos acima do total</span>' : 'Fica a receber'}</td><td class="num"><b>${R$(Math.max(o.total - pago, 0))}</b></td></tr>`}
        </tbody></table>
      </div>
    </div>
    ${pode('financeiro') ? `<div class="card"><h2>Recebimentos no financeiro</h2>
      ${tabelaHTML(recs, [
        { t: 'Descrição', v: l => esc(l.descricao) }, { t: 'Forma', v: l => esc(l.forma_pagamento || '') },
        { t: 'Vencimento', v: l => dataBR(l.vencimento) }, { t: 'Pago em', v: l => l.data_pagamento ? dataBR(l.data_pagamento) : '' },
        { t: 'Situação', v: l => esc(l.status) },
        { t: 'Valor', v: l => (l.tipo === 'saida' ? '-' : '') + R$(l.valor), num: true, total: ls => R$(ls.reduce((s, l) => s + (l.tipo === 'saida' ? -1 : 1) * Number(l.valor), 0)) }
      ], { rodape: true, vazio: importada ? 'Nenhum recebimento do Oficina Inteligente ligado a esta OS ainda.' : 'Os recebimentos são lançados quando a OS é concluída.' })}</div>` : ''}`;
    ligar(trav);
    const ckEl = el.querySelector('[data-checklist]');
    if (ckEl) ck.render(ckEl, o, trav);
  };
  const ligar = (trav) => {
    el.querySelector('[data-imprimir]').onclick = () => window.print();
    el.querySelectorAll('[data-st]').forEach(b => b.onclick = async () => {
      const st = b.dataset.st;
      if (st === 'concluida' && !(await confirmar('Concluir esta ordem? O estoque será baixado, os recebimentos e comissões serão lançados e os itens ficam travados.'))) return;
      try { await q(sb.from('ordens').update({ status: st }).eq('id', id)); toast('Atualizado.', 'ok'); } catch (e) { erro(e); }
    });
    const br = el.querySelector('[data-reabrir]');
    if (br) br.onclick = async () => {
      const motivo = await perguntar('Reabrir ordem', 'Motivo da reabertura (os recebimentos baixados serão estornados):', { minimo: 5 });
      if (!motivo) return;
      try { await rpc('fn_ordem_reabrir', { p_ordem: id, p_novo_status: 'aberta', p_motivo: motivo }); toast('Ordem reaberta.', 'ok'); } catch (e) { erro(e); }
    };
    const bc = el.querySelector('[data-cancelar]');
    if (bc) bc.onclick = async () => {
      const motivo = await perguntar('Cancelar ordem', 'Motivo do cancelamento:', { minimo: 5 });
      if (!motivo) return;
      try {
        if (o.faturada) await rpc('fn_ordem_reabrir', { p_ordem: id, p_novo_status: 'cancelada', p_motivo: motivo });
        else await q(sb.from('ordens').update({ status: 'cancelada', observacoes: [o.observacoes, 'Cancelada: ' + motivo].filter(Boolean).join('\n') }).eq('id', id));
        toast('Ordem cancelada.', 'ok');
      } catch (e) { erro(e); }
    };
    const be = el.querySelector('[data-editar]');
    if (be) be.onclick = async () => {
      const vs = o.cliente_id ? await q(sb.from('veiculos').select('*').eq('cliente_id', o.cliente_id)) : [];
      const canais = await lista('mkt_canais', { ordem: 'ordem' });
      const campos = [
        { nome: 'veiculo_id', rotulo: 'Veículo', tipo: 'select', opcoes: vs.map(v => ({ v: v.id, t: v.placa + ' ' + (v.modelo || '') })) },
        { nome: 'km', rotulo: 'KM', tipo: 'number' },
        { nome: 'responsavel_id', rotulo: 'Responsável', tipo: 'select', opcoes: funcs.map(f => ({ v: f.id, t: f.nome })) },
        { nome: 'data_agendada', rotulo: 'Agendada para', tipo: 'datetime' },
        { nome: 'origem_canal', rotulo: 'Origem', tipo: 'select', opcoes: canais.map(c => ({ v: c.codigo, t: c.nome })) },
        { nome: 'problema', rotulo: 'Solicitação', tipo: 'textarea' }, { nome: 'observacoes', rotulo: 'Observações', tipo: 'textarea' }
      ];
      const corpo = h('<div></div>'); corpo.appendChild(formulario(campos, o));
      if (o.cliente_id) { const btn = h('<button class="btn" style="margin-top:8px">Veículos do cliente…</button>'); btn.onclick = (e) => { e.preventDefault(); abrirModal({ titulo: 'Veículos de ' + o.clientes.nome, corpo: painelVeiculos(o.clientes), largo: true }); }; corpo.appendChild(btn); }
      abrirModal({ titulo: 'Editar ordem', corpo, botoes: [{ texto: 'Cancelar' }, { texto: 'Salvar', classe: 'primario', acao: async c => {
        await q(sb.from('ordens').update(lerFormulario(c, campos)).eq('id', id)); toast('Salvo.', 'ok');
      } }] });
    };
    if (trav) return;
    // itens
    const tipoSel = el.querySelector('[data-i=tipo]'), itemIn = el.querySelector('[data-i=item]'), dl = el.querySelector('#dl-itens');
    const montarDl = () => {
      const fonte = tipoSel.value === 'servico' ? servicos.map(s => ({ t: s.descricao, p: s.preco, id: s.id })) : produtos.map(p => ({ t: p.descricao + (p.codigo ? ' [' + p.codigo + ']' : ''), p: p.preco_venda, id: p.id, est: p.estoque }));
      dl.innerHTML = fonte.map(f => `<option value="${esc(f.t)}"></option>`).join('');
      return fonte;
    };
    let fonte = montarDl();
    tipoSel.onchange = () => { fonte = montarDl(); itemIn.value = ''; };
    itemIn.onchange = () => {
      const f = fonte.find(x => x.t === itemIn.value);
      if (f) { el.querySelector('[data-i=valor]').value = Number(f.p).toFixed(2).replace('.', ','); el.querySelector('[data-i=info]').textContent = f.est !== undefined ? 'estoque ' + N(f.est) : ''; }
    };
    el.querySelector('[data-add-item]').onclick = async () => {
      const desc = itemIn.value.trim(); if (!desc) return toast('Informe o item.', 'erro');
      const f = fonte.find(x => x.t === desc);
      const reg = { ordem_id: id, tipo: tipoSel.value, descricao: f ? (tipoSel.value === 'peca' ? produtos.find(p => p.id === f.id).descricao : f.t) : desc,
        quantidade: numero(el.querySelector('[data-i=qtd]').value) || 1, valor_unit: numero(el.querySelector('[data-i=valor]').value),
        funcionario_id: el.querySelector('[data-i=func]').value || null, area: el.querySelector('[data-i=area]').value || null,
        servico_id: tipoSel.value === 'servico' && f ? f.id : null, produto_id: tipoSel.value === 'peca' && f ? f.id : null };
      if (tipoSel.value === 'peca' && !reg.produto_id && !(await confirmar('Esta peça não está no cadastro, então não baixa estoque. Lançar mesmo assim?'))) return;
      try { await q(sb.from('ordem_itens').insert(reg)); } catch (e) { erro(e); }
    };
    el.querySelectorAll('[data-del-item]').forEach(b => b.onclick = async () => { try { await q(sb.from('ordem_itens').delete().eq('id', b.dataset.delItem)); } catch (e) { erro(e); } });
    el.querySelectorAll('[data-del-pag]').forEach(b => b.onclick = async () => { try { await q(sb.from('ordem_pagamentos').delete().eq('id', b.dataset.delPag)); } catch (e) { erro(e); } });
    el.querySelector('[data-add-pag]').onclick = async () => {
      const g = k => el.querySelector(`[data-p=${k}]`).value;
      const valor = numero(g('valor')); if (!(valor > 0)) return toast('Informe o valor.', 'erro');
      const forma = formas.find(f => f.codigo === g('forma'));
      if (forma.a_prazo && !o.cliente_id) return toast('Pagamento a prazo exige cliente.', 'erro');
      try { await q(sb.from('ordem_pagamentos').insert({ ordem_id: id, forma: g('forma'), valor, parcelas: Number(g('parcelas')) || 1, vencimento: g('venc') || null })); } catch (e) { erro(e); }
    };
    const d = el.querySelector('[data-desconto]');
    if (d) d.onchange = async () => { try { await q(sb.from('ordens').update({ desconto: numero(d.value) }).eq('id', id)); } catch (e) { erro(e); } };
  };
  ctx.vivo(['ordens', 'ordem_itens', 'ordem_pagamentos', 'lancamentos', 'produtos'], carregar);
  await carregar();
}

// ===================== AGENDA (ESTETICA) =====================
export async function agenda(ctx) {
  const el = ctx.el;
  let inicio = (() => { const d = new Date(hojeISO() + 'T12:00:00'); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.toISOString().slice(0, 10); })();
  el.innerHTML = `<div class="barra"><button class="btn" data-ant>‹ Semana anterior</button><b data-periodo style="padding:8px"></b><button class="btn" data-prox>Próxima semana ›</button>
    <button class="btn" data-hoje>Hoje</button><label>Tipo<select data-tp><option value="estetica">Estética</option><option value="">Estética + oficina</option></select></label>
    <span class="espaco"></span><button class="btn primario" data-novo>+ Agendar</button></div><div class="agenda" data-ag></div>`;
  const carregar = async () => {
    const fim = addDias(inicio, 7);
    el.querySelector('[data-periodo]').textContent = `${dataBR(inicio)} a ${dataBR(addDias(inicio, 6))}`;
    try {
      let qb = sb.from('ordens').select('id, numero, tipo, status, data_agendada, clientes(nome), veiculos(placa, modelo)')
        .gte('data_agendada', inicio + 'T00:00:00-03:00').lt('data_agendada', fim + 'T00:00:00-03:00').neq('status', 'cancelada').order('data_agendada');
      const tp = el.querySelector('[data-tp]').value; if (tp) qb = qb.eq('tipo', tp);
      const os = await q(qb);
      const nomes = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
      el.querySelector('[data-ag]').innerHTML = nomes.map((n, i) => {
        const dia = addDias(inicio, i);
        const doDia = os.filter(o => new Date(o.data_agendada).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }) === dia);
        return `<div class="dia ${dia === hojeISO() ? 'hoje' : ''}" data-dia="${dia}"><h4>${n} ${dataBR(dia).slice(0, 5)}</h4>
          ${doDia.map(o => `<div class="ag-item ${o.status}" data-id="${o.id}"><b>${new Date(o.data_agendada).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })}</b> ${esc(o.clientes?.nome || '')}<br>
          <span class="suave">${esc(o.veiculos?.placa || '')} ${esc(o.veiculos?.modelo || '')}</span><br>${tagStatus(o.status)}</div>`).join('')}</div>`;
      }).join('');
      el.querySelectorAll('.ag-item').forEach(d => d.onclick = () => { location.hash = '#/ordens?id=' + d.dataset.id; });
      el.querySelectorAll('.dia').forEach(d => d.ondblclick = (e) => { if (e.target === d || e.target.tagName === 'H4') novaOrdem({ tipo: 'estetica', status: 'agendada', data_agendada: d.dataset.dia + 'T09:00' }); });
    } catch (e) { erro(e); }
  };
  el.querySelector('[data-ant]').onclick = () => { inicio = addDias(inicio, -7); carregar(); };
  el.querySelector('[data-prox]').onclick = () => { inicio = addDias(inicio, 7); carregar(); };
  el.querySelector('[data-hoje]').onclick = () => { const d = new Date(hojeISO() + 'T12:00:00'); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); inicio = d.toISOString().slice(0, 10); carregar(); };
  el.querySelector('[data-tp]').onchange = carregar;
  el.querySelector('[data-novo]').onclick = () => novaOrdem({ tipo: 'estetica', status: 'agendada' });
  ctx.vivo(['ordens', 'clientes'], carregar);
  await carregar();
}

// ===================== PDV (BALCAO) =====================
export async function pdv(ctx) {
  const el = ctx.el;
  let caixa = null, carrinho = [], pagamentos = [], clienteId = null;
  const formas = await lista('formas_pagamento', { ordem: 'ordem', filtro: { ativo: true } });
  const carregarCaixa = async () => {
    const cs = await q(sb.from('caixas').select('*').eq('operador_id', estado.user.id).eq('status', 'ABERTO'));
    caixa = cs[0] || null;
  };
  const telaAbrir = () => {
    el.innerHTML = `<div class="card" style="max-width:420px"><h2>Abrir caixa</h2><p class="suave">Informe o dinheiro de troco que está na gaveta.</p>
      <label>Fundo de troco (R$)<input data-fundo inputmode="decimal" value="0,00"></label><br><button class="btn primario largo" data-abrir>Abrir caixa</button></div>`;
    el.querySelector('[data-abrir]').onclick = async () => {
      try { await rpc('fn_caixa_abrir', { p_fundo: numero(el.querySelector('[data-fundo]').value) }); toast('Caixa aberto.', 'ok'); } catch (e) { erro(e); }
    };
  };
  const total = () => Math.max(carrinho.reduce((s, i) => s + i.qtd * i.valor, 0) - numero(el.querySelector('[data-desc]')?.value), 0);
  const pagoTotal = () => pagamentos.reduce((s, p) => s + p.valor, 0);
  const desenharCarrinho = () => {
    const c = el.querySelector('[data-carrinho]');
    c.innerHTML = tabelaHTML(carrinho, [
      { t: 'Item', v: i => esc(i.descricao) + (i.tipo === 'servico' ? ' <span class="tag azul">serviço</span>' : '') },
      { t: 'Qtd', v: (i) => `<input data-q="${carrinho.indexOf(i)}" type="number" step="any" value="${i.qtd}" style="width:70px">`, num: true },
      { t: 'Valor', v: (i) => `<input data-v="${carrinho.indexOf(i)}" inputmode="decimal" value="${i.valor.toFixed(2).replace('.', ',')}" style="width:90px;text-align:right">`, num: true },
      { t: 'Total', v: i => R$(i.qtd * i.valor), num: true }, { t: '', v: i => `<button class="btn peq perigo" data-x="${carrinho.indexOf(i)}">✕</button>` }
    ], { vazio: 'Carrinho vazio. Busque um produto acima.' });
    c.querySelectorAll('[data-q]').forEach(i => i.onchange = () => { carrinho[i.dataset.q].qtd = numero(i.value) || 1; desenharCarrinho(); });
    c.querySelectorAll('[data-v]').forEach(i => i.onchange = () => { carrinho[i.dataset.v].valor = numero(i.value); desenharCarrinho(); });
    c.querySelectorAll('[data-x]').forEach(b => b.onclick = () => { carrinho.splice(b.dataset.x, 1); desenharCarrinho(); });
    desenharPag();
  };
  const desenharPag = () => {
    const t = total(), p = pagoTotal();
    el.querySelector('[data-total]').textContent = R$(t);
    el.querySelector('[data-pags]').innerHTML = pagamentos.map((x, i) => `<div class="linha"><span>${esc(formas.find(f => f.codigo === x.forma)?.nome)}${x.parcelas > 1 ? ' ' + x.parcelas + 'x' : ''}</span><b class="direita">${R$(x.valor)}</b><button class="btn peq perigo" data-xp="${i}">✕</button></div>`).join('') || '<span class="suave">Nenhum pagamento.</span>';
    el.querySelectorAll('[data-xp]').forEach(b => b.onclick = () => { pagamentos.splice(b.dataset.xp, 1); desenharPag(); });
    const falta = t - p;
    el.querySelector('[data-falta]').innerHTML = falta > 0.009 ? `Falta: <b>${R$(falta)}</b>` : falta < -0.009 ? `<span class="pos">Troco: <b>${R$(-falta)}</b></span>` : '<span class="pos">Pago</span>';
    el.querySelector('[data-pvalor]').value = Math.max(falta, 0).toFixed(2).replace('.', ',');
  };
  const telaVenda = async () => {
    const [prods, servs, clientes] = await Promise.all([lista('produtos', { ordem: 'descricao', filtro: { ativo: true } }), lista('servicos', { ordem: 'descricao', filtro: { ativo: true } }), lista('clientes')]);
    el.innerHTML = `<div class="barra"><span class="tag verde">Caixa nº ${caixa.numero} aberto ${dataHoraBR(caixa.aberto_em)}</span><span class="espaco"></span>
      <button class="btn" data-mov="suprimento">Suprimento</button><button class="btn" data-mov="sangria">Sangria</button><button class="btn perigo" data-fechar>Fechar caixa</button></div>
      <div class="pdv"><div>
        <div class="card"><label>Buscar produto ou serviço (nome ou código)<input data-busca autofocus placeholder="Ex.: filtro, óleo 5w30, lavagem"></label><div class="pdv-res" data-res></div></div>
        <div class="card"><h2>Itens</h2><div data-carrinho></div></div>
      </div><div>
        <div class="card"><label>Cliente (opcional, obrigatório para venda a prazo)<input data-cli list="dl-cli-pdv" placeholder="Nome ou telefone"><datalist id="dl-cli-pdv">${clientes.map(c => `<option value="${esc(c.nome)}${c.telefone ? ' · ' + esc(c.telefone) : ''}"></option>`).join('')}</datalist></label>
          <label style="margin-top:8px">Desconto (R$)<input data-desc inputmode="decimal" value="0,00"></label>
          <div class="pdv-total" data-total>R$ 0,00</div></div>
        <div class="card"><h2>Pagamento</h2>
          <div class="grade g3"><label>Forma<select data-pforma>${formas.map(f => `<option value="${f.codigo}">${esc(f.nome)}</option>`).join('')}</select></label>
            <label>Valor<input data-pvalor inputmode="decimal"></label><label>Parcelas<input data-pparc type="number" value="1" min="1" max="24"></label></div>
          <button class="btn" data-padd style="margin-top:8px">+ Adicionar</button>
          <div data-pags style="margin:10px 0;display:flex;flex-direction:column;gap:6px"></div><div data-falta></div>
          <button class="btn verde largo" data-finalizar style="margin-top:12px">Finalizar venda</button></div>
        <div class="card"><h2>Vendas deste caixa</h2><div data-vendas></div></div>
      </div></div>`;
    const res = el.querySelector('[data-res]');
    el.querySelector('[data-busca]').oninput = (e) => {
      const t = e.target.value.toLowerCase().trim();
      if (t.length < 2) { res.innerHTML = ''; return; }
      const achados = [...prods.filter(p => (p.descricao + ' ' + (p.codigo || '')).toLowerCase().includes(t)).slice(0, 15).map(p => ({ tipo: 'peca', id: p.id, descricao: p.descricao, valor: Number(p.preco_venda), info: 'estoque ' + N(p.estoque) })),
        ...servs.filter(s => s.descricao.toLowerCase().includes(t)).slice(0, 8).map(s => ({ tipo: 'servico', id: s.id, descricao: s.descricao, valor: Number(s.preco), info: 'serviço' }))];
      res.innerHTML = tabelaHTML(achados, [{ t: 'Item', v: a => esc(a.descricao) }, { t: '', v: a => `<span class="suave">${esc(a.info)}</span>` }, { t: 'Preço', v: a => R$(a.valor), num: true }], { clicavel: true, vazio: 'Nada encontrado.' });
      res.querySelectorAll('tbody tr').forEach(tr => tr.onclick = () => {
        const a = achados[tr.dataset.i];
        const ex = carrinho.find(c => c.id === a.id && c.tipo === a.tipo);
        if (ex) ex.qtd += 1; else carrinho.push({ ...a, qtd: 1 });
        e.target.value = ''; res.innerHTML = ''; e.target.focus(); desenharCarrinho();
      });
    };
    el.querySelector('[data-desc]').onchange = desenharPag;
    el.querySelector('[data-cli]').onchange = async (e) => {
      const lst = await lista('clientes'); const v = e.target.value;
      clienteId = (lst.find(x => v === x.nome + (x.telefone ? ' · ' + x.telefone : '')) || lst.find(x => x.nome === v))?.id || null;
    };
    el.querySelector('[data-padd]').onclick = () => {
      const valor = numero(el.querySelector('[data-pvalor]').value); if (!(valor > 0)) return;
      pagamentos.push({ forma: el.querySelector('[data-pforma]').value, valor, parcelas: Number(el.querySelector('[data-pparc]').value) || 1 });
      desenharPag();
    };
    el.querySelector('[data-finalizar]').onclick = async (ev) => {
      const t = total();
      if (!carrinho.length) return toast('Carrinho vazio.', 'erro');
      if (pagoTotal() < t - 0.009) return toast('Pagamento menor que o total.', 'erro');
      if (pagamentos.some(p => formas.find(f => f.codigo === p.forma)?.a_prazo) && !clienteId) return toast('Venda a prazo exige cliente.', 'erro');
      // troco: o excesso sai do dinheiro
      let excesso = pagoTotal() - t;
      const pags = pagamentos.map(p => ({ ...p }));
      for (const p of pags.filter(p => p.forma === 'dinheiro')) { const tira = Math.min(excesso, p.valor); p.valor -= tira; excesso -= tira; }
      if (excesso > 0.009) return toast('O troco só pode sair de pagamento em dinheiro.', 'erro');
      ev.target.disabled = true;
      try {
        const o = await q(sb.from('ordens').insert({ tipo: 'balcao', status: 'aberta', cliente_id: clienteId, desconto: numero(el.querySelector('[data-desc]').value),
          caixa_id: caixa.id, responsavel_id: estado.usuario.funcionario_id }).select().single());
        await q(sb.from('ordem_itens').insert(carrinho.map(i => ({ ordem_id: o.id, tipo: i.tipo, descricao: i.descricao, quantidade: i.qtd, valor_unit: i.valor,
          produto_id: i.tipo === 'peca' ? i.id : null, servico_id: i.tipo === 'servico' ? i.id : null }))));
        const pv = pags.filter(p => p.valor > 0.009);
        if (pv.length) await q(sb.from('ordem_pagamentos').insert(pv.map(p => ({ ordem_id: o.id, forma: p.forma, valor: Math.round(p.valor * 100) / 100, parcelas: p.parcelas, caixa_id: caixa.id }))));
        await q(sb.from('ordens').update({ status: 'entregue' }).eq('id', o.id));
        toast(`Venda nº ${o.numero} finalizada.${pagoTotal() - t > 0.009 ? ' Troco: ' + R$(pagoTotal() - t) : ''}`, 'ok');
        carrinho = []; pagamentos = []; clienteId = null; el.querySelector('[data-cli]').value = ''; el.querySelector('[data-desc]').value = '0,00';
        desenharCarrinho();
      } catch (e) { erro(e); } finally { ev.target.disabled = false; }
    };
    el.querySelectorAll('[data-mov]').forEach(b => b.onclick = () => {
      const tipo = b.dataset.mov;
      const campos = [{ nome: 'valor', rotulo: 'Valor (R$)', tipo: 'money', req: true }, { nome: 'motivo', rotulo: 'Motivo', req: true }];
      abrirModal({ titulo: tipo === 'sangria' ? 'Sangria (retirada do caixa)' : 'Suprimento (reforço de troco)', corpo: formulario(campos), botoes: [{ texto: 'Cancelar' }, { texto: 'Confirmar', classe: 'primario', acao: async c => {
        const d = lerFormulario(c, campos);
        await rpc('fn_caixa_movimento', { p_caixa: caixa.id, p_tipo: tipo, p_valor: d.valor, p_motivo: d.motivo }); toast('Lançado.', 'ok');
      } }] });
    });
    el.querySelector('[data-fechar]').onclick = () => fecharCaixa(caixa, formas);
    desenharCarrinho();
    vendasCaixa();
  };
  const vendasCaixa = async () => {
    const box = el.querySelector('[data-vendas]'); if (!box || !caixa) return;
    const vs = await q(sb.from('ordens').select('id, numero, total, status, data_conclusao, clientes(nome)').eq('caixa_id', caixa.id).order('numero', { ascending: false }).limit(50));
    box.innerHTML = tabelaHTML(vs, [{ t: 'Nº', v: v => v.numero }, { t: 'Hora', v: v => v.data_conclusao ? dataHoraBR(v.data_conclusao).slice(11) : '' }, { t: 'Cliente', v: v => esc(v.clientes?.nome || '') },
      { t: 'Situação', v: v => tagStatus(v.status) }, { t: 'Total', v: v => R$(v.total), num: true, total: l => R$(l.filter(x => x.status !== 'cancelada').reduce((s, x) => s + Number(x.total), 0)) }], { clicavel: true, rodape: true, vazio: 'Nenhuma venda ainda.' });
    box.querySelectorAll('tbody tr').forEach(tr => tr.onclick = () => { location.hash = '#/ordens?id=' + vs[tr.dataset.i].id; });
  };
  const render = async () => {
    try {
      const antes = caixa?.id;
      await carregarCaixa();
      if (!caixa) return telaAbrir();
      if (antes !== caixa.id || !el.querySelector('[data-carrinho]')) await telaVenda(); else vendasCaixa();
    } catch (e) { erro(e); }
  };
  ctx.vivo(['caixas', 'ordens'], render);
  await render();
}

function fecharCaixa(caixa, formas) {
  const usadas = formas.filter(f => !f.a_prazo);
  const corpo = h(`<div><p class="suave">Conte o dinheiro da gaveta e some os comprovantes de cada forma. O sistema só mostra a diferença depois de você confirmar (fechamento às cegas).</p>
    <div class="grade g2">${usadas.map(f => `<label>${esc(f.nome)} (R$)<input data-cont="${f.codigo}" inputmode="decimal" value="0,00"></label>`).join('')}</div>
    <label style="margin-top:10px">Observação<textarea data-obs></textarea></label></div>`);
  abrirModal({ titulo: `Fechar caixa nº ${caixa.numero}`, corpo, botoes: [{ texto: 'Cancelar' }, { texto: 'Fechar caixa', classe: 'primario', acao: async c => {
    const contado = {}; c.querySelectorAll('[data-cont]').forEach(i => { contado[i.dataset.cont] = numero(i.value); });
    const r = await rpc('fn_caixa_fechar', { p_caixa: caixa.id, p_contado: contado, p_obs: c.querySelector('[data-obs]').value || null });
    setTimeout(() => mostrarFechamento(r, formas), 50);
  } }] });
}
function mostrarFechamento(r, formas) {
  const chaves = [...new Set([...Object.keys(r.esperado || {}), ...Object.keys(r.contado || {})])];
  const linhas = chaves.map(k => ({ k, e: Number(r.esperado?.[k] || 0), c: Number(r.contado?.[k] || 0) }));
  abrirModal({ titulo: 'Caixa fechado', corpo: tabelaHTML(linhas, [
    { t: 'Forma', v: l => esc(formas.find(f => f.codigo === l.k)?.nome || l.k) }, { t: 'Esperado', v: l => R$(l.e), num: true },
    { t: 'Contado', v: l => R$(l.c), num: true }, { t: 'Diferença', v: l => `<b class="${l.c - l.e < -0.009 ? 'neg' : l.c - l.e > 0.009 ? 'pos' : ''}">${R$(l.c - l.e)}</b>`, num: true }
  ]) + `<p class="total-grande ${r.diferenca < 0 ? 'neg' : r.diferenca > 0 ? 'pos' : ''}">Diferença total: ${R$(r.diferenca)}</p>`, botoes: [{ texto: 'OK', classe: 'primario' }] });
}

// ===================== CAIXAS (GESTAO) =====================
export async function caixa(ctx) {
  const el = ctx.el;
  const formas = await lista('formas_pagamento', { ordem: 'ordem' });
  el.innerHTML = `<div class="barra"><label>De<input type="date" data-de value="${addDias(hojeISO(), -30)}"></label><label>Até<input type="date" data-ate value="${hojeISO()}"></label>
    <label>Situação<select data-st><option value="">Todos</option><option value="ABERTO">Abertos</option><option value="FECHADO">Fechados</option></select></label></div><div data-lista></div>`;
  const carregar = async () => {
    try {
      let qb = sb.from('caixas').select('*').gte('aberto_em', el.querySelector('[data-de]').value).lte('aberto_em', el.querySelector('[data-ate]').value + 'T23:59:59').order('numero', { ascending: false });
      const st = el.querySelector('[data-st]').value; if (st) qb = qb.eq('status', st);
      const cs = await q(qb);
      const cont = el.querySelector('[data-lista]');
      cont.innerHTML = tabelaHTML(cs, [
        { t: 'Nº', v: c => `<b>${c.numero}</b>` }, { t: 'Operador', v: c => esc(c.operador_nome || '') }, { t: 'Abertura', v: c => dataHoraBR(c.aberto_em) },
        { t: 'Fechamento', v: c => c.fechado_em ? dataHoraBR(c.fechado_em) : '<span class="tag verde">aberto</span>' }, { t: 'Fundo', v: c => R$(c.fundo_troco), num: true },
        { t: 'Diferença', v: c => c.diferenca == null ? '' : `<b class="${c.diferenca < 0 ? 'neg' : c.diferenca > 0 ? 'pos' : ''}">${R$(c.diferenca)}</b>`, num: true }
      ], { clicavel: true });
      cont.querySelectorAll('tbody tr').forEach(tr => tr.onclick = () => detalheCaixa(cs[tr.dataset.i], formas));
    } catch (e) { erro(e); }
  };
  el.querySelectorAll('input,select').forEach(i => i.onchange = carregar);
  ctx.vivo(['caixas', 'caixa_movimentos'], carregar);
  await carregar();
}
async function detalheCaixa(c, formas) {
  const [movs, vendas] = await Promise.all([
    q(sb.from('caixa_movimentos').select('*').eq('caixa_id', c.id).order('em')),
    q(sb.from('ordem_pagamentos').select('forma, valor, ordens(numero, status)').eq('caixa_id', c.id))]);
  const porForma = {}; vendas.filter(v => v.ordens?.status !== 'cancelada').forEach(v => porForma[v.forma] = (porForma[v.forma] || 0) + Number(v.valor));
  const chaves = [...new Set([...Object.keys(porForma), ...Object.keys(c.esperado || {}), ...Object.keys(c.contado || {})])];
  abrirModal({ titulo: `Caixa nº ${c.numero} · ${c.operador_nome || ''}`, largo: true, corpo: `
    <div class="kpis"><div class="kpi"><small>Fundo de troco</small><b>${R$(c.fundo_troco)}</b></div><div class="kpi"><small>Vendas</small><b>${R$(Object.values(porForma).reduce((a, b) => a + b, 0))}</b></div>
      <div class="kpi ${c.diferenca < 0 ? 'vermelho' : 'verde'}"><small>Diferença no fechamento</small><b>${c.diferenca == null ? '—' : R$(c.diferenca)}</b></div></div>
    <h2>Por forma de pagamento</h2>${tabelaHTML(chaves.map(k => ({ k })), [
      { t: 'Forma', v: l => esc(formas.find(f => f.codigo === l.k)?.nome || l.k) }, { t: 'Vendas', v: l => R$(porForma[l.k] || 0), num: true },
      { t: 'Esperado no fechamento', v: l => c.esperado ? R$(c.esperado[l.k] || 0) : '', num: true }, { t: 'Contado', v: l => c.contado ? R$(c.contado[l.k] || 0) : '', num: true }])}
    <h2 style="margin-top:12px">Sangrias e suprimentos</h2>${tabelaHTML(movs, [{ t: 'Hora', v: m => dataHoraBR(m.em) }, { t: 'Tipo', v: m => m.tipo }, { t: 'Motivo', v: m => esc(m.motivo || '') }, { t: 'Por', v: m => esc(m.por || '') }, { t: 'Valor', v: m => R$(m.valor), num: true }], { vazio: 'Nenhum.' })}
    ${c.observacao ? `<p><b>Observação:</b> ${esc(c.observacao)}</p>` : ''}`, botoes: [{ texto: 'Fechar' }] });
}
