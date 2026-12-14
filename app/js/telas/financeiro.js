import { sb, q, rpc, esc, h, R$, N, pct, numero, dataBR, hojeISO, addDias, inicioMes, fimMes, toast, erro, lista, pode,
  abrirModal, fecharModal, formulario, lerFormulario, tabelaHTML, confirmar, perguntar, graficoLinha, crud, criarCtx } from '../core.js';

const ST = { PREVISTO: ['Em aberto', 'azul'], REALIZADO: ['Pago', 'verde'], CONCILIADO: ['Conciliado', 'verde'] };
const tagSt = (l) => {
  if (l.status === 'PREVISTO' && l.vencimento < hojeISO()) return '<span class="tag vermelho">Vencido</span>';
  const [t, c] = ST[l.status] || [l.status, 'cinza']; return `<span class="tag ${c}">${t}</span>`;
};
const opcCategorias = async (tipo) => (await lista('categorias_financeiras', { ordem: 'codigo', filtro: { ativo: true } }))
  .filter(c => !tipo || c.tipo === (tipo === 'entrada' ? 'receita' : 'despesa') || c.fora_fluxo).map(c => ({ v: c.id, t: c.codigo + ' ' + c.nome }));
const opcContas = async () => (await lista('contas_bancarias', { filtro: { ativa: true } })).map(c => ({ v: c.id, t: c.nome }));

// ===================== CONTAS A PAGAR / A RECEBER (telas separadas) =====================
export const financeiro = ctx => abaLancamentos(ctx, 'saida');   // código 'financeiro' = Contas a pagar
export const receber = ctx => abaLancamentos(ctx, 'entrada');
export const contas_bancarias = ctx => abaContas(ctx);
export const categorias = ctx => abaCategorias(ctx);
export const formas_pagamento = ctx => abaFormas(ctx);

async function abaLancamentos(ctx, tipoTela) {
  const el = ctx.el;
  el.innerHTML = `<div class="barra">
    <label>Situação<select data-st><option value="aberto">Em aberto</option><option value="vencido">Vencidos</option><option value="pago">Pagos</option><option value="projecao">Projeções</option><option value="">Todos</option></select></label>
    <label>Data<select data-campo><option value="vencimento">Vencimento</option><option value="emissao">Emissão</option><option value="data_pagamento">Pagamento</option></select></label>
    <label>De<input type="date" data-de value="${inicioMes()}"></label><label>Até<input type="date" data-ate value="${fimMes()}"></label>
    <label style="min-width:200px">Buscar<input type="search" data-busca placeholder="Descrição, cliente, fornecedor"></label>
    <span class="espaco"></span><button class="btn primario" data-novo="${tipoTela}">${tipoTela === 'entrada' ? '+ Conta a receber' : '+ Conta a pagar'}</button></div>
    <div class="kpis" data-kpis></div><div data-lista></div>`;
  let linhas = [];
  const desenhar = () => {
    const t = el.querySelector('[data-busca]').value.toLowerCase().trim();
    const f = linhas.filter(l => !t || [l.descricao, l.clientes?.nome, l.fornecedores?.nome, l.funcionarios?.nome, l.documento].some(x => (x || '').toLowerCase().includes(t)));
    const sinal = l => l.tipo === 'entrada' ? Number(l.valor) : -Number(l.valor);
    const ent = f.filter(l => l.tipo === 'entrada').reduce((s, l) => s + Number(l.valor), 0), sai = f.filter(l => l.tipo === 'saida').reduce((s, l) => s + Number(l.valor), 0);
    const hj = hojeISO(), venc = f.filter(l => l.status === 'PREVISTO' && l.vencimento < hj).reduce((s, l) => s + Number(l.valor), 0);
    const aberto = f.filter(l => l.status === 'PREVISTO').reduce((s, l) => s + Number(l.valor), 0);
    el.querySelector('[data-kpis]').innerHTML = `<div class="kpi ${tipoTela === 'entrada' ? 'verde' : 'vermelho'}"><small>Total no filtro</small><b>${R$(tipoTela === 'entrada' ? ent : sai)}</b></div>
      <div class="kpi"><small>Em aberto</small><b>${R$(aberto)}</b></div><div class="kpi ${venc > 0 ? 'vermelho' : ''}"><small>Vencido</small><b>${R$(venc)}</b></div><div class="kpi"><small>Títulos</small><b>${f.length}</b></div>`;
    const cont = el.querySelector('[data-lista]');
    cont.innerHTML = tabelaHTML(f, [
      { t: 'Vencimento', v: l => dataBR(l.vencimento) }, { t: 'Emissão', v: l => dataBR(l.emissao) },
      { t: 'Descrição', v: l => `<span style="white-space:nowrap"><span class="trunc" style="max-width:320px" title="${esc(l.descricao)}">${esc(l.descricao)}</span>` + (l.parcela ? ` <small class="suave">${esc(l.parcela)}</small>` : '') + (l.projecao ? ' <span class="tag laranja" title="Valor estimado: confirme quando a conta chegar">projeção</span>' : '') + '</span>' },
      { t: 'Categoria', v: l => l.lancamento_rateios?.length > 1
          ? `<span title="${esc(l.lancamento_rateios.map(r => (r.categorias_financeiras?.codigo || '') + ' ' + (r.categorias_financeiras?.nome || '') + ': ' + R$(r.valor)).join(' | '))}">Rateio em ${l.lancamento_rateios.length} categorias</span>`
          : (l.categorias_financeiras ? `<span class="trunc" style="max-width:200px" title="${esc(l.categorias_financeiras.codigo + ' ' + l.categorias_financeiras.nome)}"><b>${esc(l.categorias_financeiras.codigo)}</b> ${esc(l.categorias_financeiras.nome)}</span>` : '') },
      { t: tipoTela === 'entrada' ? 'Cliente' : 'Fornecedor / favorecido', v: l => { const n = l.clientes?.nome || l.fornecedores?.nome || l.funcionarios?.nome || ''; return `<span class="trunc" style="max-width:200px" title="${esc(n)}">${esc(n)}</span>`; } },
      { t: 'Conta', v: l => esc(l.contas_bancarias?.nome || '') }, { t: 'Pago em', v: l => dataBR(l.data_pagamento) }, { t: 'Situação', v: tagSt },
      { t: 'Valor', v: l => `<b class="${l.tipo === 'entrada' ? 'pos' : 'neg'}">${R$(sinal(l))}</b>`, num: true, total: ls => R$(ls.reduce((s, l) => s + sinal(l), 0)) }
    ], { clicavel: true, rodape: true, vazio: 'Nenhum lançamento no filtro.' });
    cont.querySelectorAll('tbody tr').forEach(tr => tr.onclick = () => editarLancamento(f[tr.dataset.i]));
  };
  const carregar = async () => {
    try {
      const campo = el.querySelector('[data-campo]').value, st = el.querySelector('[data-st]').value, tipo = tipoTela;
      let qb = sb.from('lancamentos').select('*, categorias_financeiras(codigo, nome), contas_bancarias(nome), clientes(nome), fornecedores(nome), funcionarios(nome), lancamento_rateios(categoria_id, valor, categorias_financeiras(codigo, nome))').is('excluido_em', null);
      if (st === 'projecao') qb = qb.eq('projecao', true).eq('status', 'PREVISTO').gte(campo, el.querySelector('[data-de]').value).lte(campo, el.querySelector('[data-ate]').value);
      else if (st === 'vencido') qb = qb.eq('status', 'PREVISTO').lt('vencimento', hojeISO());
      else {
        if (st === 'aberto') qb = qb.eq('status', 'PREVISTO');
        if (st === 'pago') qb = qb.neq('status', 'PREVISTO');
        qb = qb.gte(campo, el.querySelector('[data-de]').value).lte(campo, el.querySelector('[data-ate]').value);
      }
      if (tipo) qb = qb.eq('tipo', tipo);
      linhas = await q(qb.order(campo, { ascending: true }).limit(3000));
      desenhar();
    } catch (e) { erro(e); }
  };
  el.querySelectorAll('select, input[type=date]').forEach(i => i.onchange = carregar);
  el.querySelector('[data-busca]').oninput = desenhar;
  el.querySelectorAll('[data-novo]').forEach(b => b.onclick = () => editarLancamento(null, b.dataset.novo));
  ctx.vivo(['lancamentos', 'lancamento_rateios', 'contas_bancarias', 'categorias_financeiras'], carregar);
  await carregar();
}

export async function editarLancamento(l, tipoNovo = 'saida') {
  const tipo = l?.tipo || tipoNovo;
  const [cats, contas, forn, clis, formas] = await Promise.all([opcCategorias(tipo), opcContas(), lista('fornecedores'), lista('clientes'), lista('formas_pagamento', { ordem: 'ordem' })]);
  const baixado = l && l.status !== 'PREVISTO';
  const auto = l && l.origem !== 'manual' && l.origem !== 'extrato';
  const campos = [
    { nome: 'descricao', rotulo: 'Descrição', req: true, inteiro: true },
    { nome: 'categoria_id', rotulo: 'Categoria', tipo: 'select', opcoes: cats, req: true },
    { nome: 'valor', rotulo: 'Valor (R$)', tipo: 'money', req: true },
    { nome: 'vencimento', rotulo: 'Vencimento', tipo: 'date', req: true, padrao: hojeISO() },
    { nome: 'emissao', rotulo: 'Emissão', tipo: 'date', padrao: hojeISO() },
    tipo === 'saida' ? { nome: 'fornecedor_id', rotulo: 'Fornecedor', tipo: 'select', opcoes: forn.map(f => ({ v: f.id, t: f.nome })) }
      : { nome: 'cliente_id', rotulo: 'Cliente', tipo: 'select', opcoes: clis.map(c => ({ v: c.id, t: c.nome })) },
    { nome: 'conta_bancaria_id', rotulo: 'Conta / caixa', tipo: 'select', opcoes: contas },
    { nome: 'forma_pagamento', rotulo: 'Forma', tipo: 'select', opcoes: formas.map(f => ({ v: f.codigo, t: f.nome })) },
    { nome: 'documento', rotulo: 'Documento / NF' },
    { nome: 'data_pagamento', rotulo: 'Pago em (deixe vazio se em aberto)', tipo: 'date' },
    { nome: 'projecao', rotulo: 'Projeção (valor estimado, ex.: conta que ainda não chegou): a emissão fica igual ao vencimento', tipo: 'check', inteiro: true },
    { nome: 'observacao', rotulo: 'Observação', tipo: 'textarea' }
  ];
  const corpo = h('<div></div>');
  if (l) corpo.appendChild(h(`<p>${tagSt(l)} <span class="suave">Origem: ${esc(l.origem)}${l.criado_por ? ' · lançado por ' + esc(l.criado_por) : ''}</span>
    ${l.ordem_id ? ` · <a href="#/ordens?id=${l.ordem_id}" onclick="document.getElementById('modal-fundo').classList.add('hidden')">ver ordem</a>` : ''}</p>`));
  if (baixado) corpo.appendChild(h(`<p class="aviso">Lançamento ${l.status === 'CONCILIADO' ? 'conciliado com o extrato' : 'já pago'}: valor, data e conta só mudam ${l.status === 'CONCILIADO' ? 'desfazendo a conciliação' : 'estornando a baixa'}.</p>`));
  const form = formulario(campos, l || {});
  corpo.appendChild(form);

  // projeção: emissão acompanha o vencimento
  const inProj = form.querySelector('[name=projecao]'), inEmi = form.querySelector('[name=emissao]'), inVenc = form.querySelector('[name=vencimento]');
  const sincProj = () => { inEmi.disabled = inProj.checked; if (inProj.checked) inEmi.value = inVenc.value; };
  inProj.onchange = sincProj; inVenc.addEventListener('change', sincProj);
  if (baixado) inProj.closest('label').style.display = 'none';
  sincProj();

  // rateio em várias categorias (o título continua um só: uma baixa, uma conciliação)
  const ratInicial = (l?.lancamento_rateios || []).map(r => ({ categoria_id: r.categoria_id, valor: Number(r.valor) }));
  const rat = h(`<div class="card" style="margin-top:12px">
    <label class="check"><input type="checkbox" data-rat-on ${ratInicial.length > 1 ? 'checked' : ''}> Ratear em várias categorias</label>
    <div data-rat-box style="margin-top:8px"></div></div>`);
  corpo.appendChild(rat);
  let linhasRat = ratInicial.length > 1 ? ratInicial : [];
  const selCat = form.querySelector('[name=categoria_id]'), inValor = form.querySelector('[name=valor]');
  const valorTitulo = () => numero(inValor.value) || 0;
  const desenharRat = () => {
    const on = rat.querySelector('[data-rat-on]').checked;
    selCat.closest('label').style.display = on ? 'none' : '';
    const box = rat.querySelector('[data-rat-box]');
    if (!on) { box.innerHTML = ''; return; }
    if (!linhasRat.length) linhasRat = [{ categoria_id: selCat.value || '', valor: valorTitulo() }, { categoria_id: '', valor: 0 }];
    const soma = linhasRat.reduce((s, r) => s + (Number(r.valor) || 0), 0), falta = Math.round((valorTitulo() - soma) * 100) / 100;
    box.innerHTML = linhasRat.map((r, i) => `<div class="grade" style="grid-template-columns:2fr 140px 70px auto;gap:8px;align-items:end;margin-bottom:6px">
        <label>Categoria<select data-rc="${i}"><option value="">—</option>${cats.map(c => `<option value="${c.v}" ${c.v === r.categoria_id ? 'selected' : ''}>${esc(c.t)}</option>`).join('')}</select></label>
        <label>Valor<input data-rv="${i}" inputmode="decimal" value="${(Number(r.valor) || 0).toFixed(2).replace('.', ',')}"></label>
        <span class="suave" style="padding-bottom:8px">${valorTitulo() > 0 ? pct((Number(r.valor) || 0) / valorTitulo() * 100) : ''}</span>
        <button class="btn peq perigo" data-rx="${i}" ${linhasRat.length <= 2 ? 'disabled' : ''}>✕</button></div>`).join('')
      + `<div class="linha" style="gap:8px;margin-top:6px"><button class="btn peq" data-radd>+ Categoria</button>
        <span class="${Math.abs(falta) > 0.009 ? 'neg' : 'pos'}">Distribuído ${R$(soma)} de ${R$(valorTitulo())}${Math.abs(falta) > 0.009 ? ` · ${falta > 0 ? 'faltam' : 'sobram'} ${R$(Math.abs(falta))}` : ' · ok'}</span></div>`;
    box.querySelectorAll('[data-rc]').forEach(s => s.onchange = () => { linhasRat[s.dataset.rc].categoria_id = s.value; });
    box.querySelectorAll('[data-rv]').forEach(s => s.onchange = () => { linhasRat[s.dataset.rv].valor = numero(s.value) || 0; desenharRat(); });
    box.querySelectorAll('[data-rx]').forEach(b => b.onclick = ev => { ev.preventDefault(); linhasRat.splice(Number(b.dataset.rx), 1); desenharRat(); });
    box.querySelector('[data-radd]').onclick = ev => { ev.preventDefault(); linhasRat.push({ categoria_id: '', valor: Math.max(falta, 0) }); desenharRat(); };
  };
  rat.querySelector('[data-rat-on]').onchange = desenharRat;
  inValor.addEventListener('change', () => { if (rat.querySelector('[data-rat-on]').checked) desenharRat(); });
  desenharRat();

  // valida o rateio e devolve as linhas (ou null sem rateio); a categoria principal vira a maior parte
  const lerRateio = () => {
    if (!rat.querySelector('[data-rat-on]').checked) return null;
    const ls = linhasRat.filter(r => r.categoria_id && Number(r.valor) > 0);
    if (ls.length < 2) throw new Error('No rateio, informe ao menos duas categorias com valor.');
    const soma = ls.reduce((s, r) => s + Number(r.valor), 0);
    if (Math.abs(soma - valorTitulo()) > 0.009) throw new Error(`O rateio soma ${R$(soma)} e o título vale ${R$(valorTitulo())}.`);
    selCat.value = [...ls].sort((a, b) => b.valor - a.valor)[0].categoria_id;
    return ls;
  };
  // rateio proporcional para um título de outro valor (parcelas)
  const ratearPara = (ls, valor) => {
    const tot = ls.reduce((s, r) => s + Number(r.valor), 0);
    const out = ls.map(r => ({ categoria_id: r.categoria_id, valor: Math.round(r.valor * valor / tot * 100) / 100 }));
    out[0].valor = Math.round((out[0].valor + valor - out.reduce((s, r) => s + r.valor, 0)) * 100) / 100;
    return out;
  };

  const botoes = [];
  if (l && l.status === 'PREVISTO') botoes.push({ texto: 'Excluir', classe: 'perigo', acao: async () => {
    const motivo = await perguntar('Excluir lançamento', 'Motivo da exclusão:', { minimo: 5 });
    if (!motivo) return false;
    await q(sb.from('lancamentos').update({ excluido_em: new Date().toISOString(), observacao: [l.observacao, 'Excluído: ' + motivo].filter(Boolean).join('\n') }).eq('id', l.id));
    toast('Excluído.', 'ok');
  } });
  if (l && l.status === 'REALIZADO') botoes.push({ texto: 'Estornar baixa', classe: 'perigo', acao: async () => {
    const motivo = await perguntar('Estornar baixa', 'Motivo do estorno (volta a ficar em aberto):', { minimo: 5 });
    if (!motivo) return false;
    await rpc('fn_estornar_baixa', { p_lancamento: l.id, p_motivo: motivo }); toast('Baixa estornada.', 'ok');
  } });
  if (l && l.status === 'PREVISTO') botoes.push({ texto: 'Baixar hoje', classe: 'verde', acao: async c => {
    const ls = lerRateio();
    const d = lerFormulario(c, campos);
    if (!d.conta_bancaria_id) throw new Error('Escolha a conta / caixa do pagamento.');
    await q(sb.from('lancamentos').update({ ...(auto ? { conta_bancaria_id: d.conta_bancaria_id, forma_pagamento: d.forma_pagamento } : d), data_pagamento: d.data_pagamento || hojeISO() }).eq('id', l.id));
    if (!auto) await rpc('fn_lancamento_ratear', { p_lancamento: l.id, p_itens: ls || [] });
    toast('Baixado.', 'ok');
  } });
  botoes.push({ texto: 'Cancelar' });
  botoes.push({ texto: 'Salvar', classe: 'primario', acao: async c => {
    const ls = lerRateio();
    const d = lerFormulario(c, campos);
    if (d.data_pagamento && !d.conta_bancaria_id) throw new Error('Informe a conta / caixa do pagamento.');
    if (d.projecao) d.emissao = d.vencimento;
    if (l) {
      const dados = baixado ? { descricao: d.descricao, categoria_id: d.categoria_id, documento: d.documento, observacao: d.observacao, fornecedor_id: d.fornecedor_id, cliente_id: d.cliente_id, emissao: d.emissao } : d;
      Object.keys(dados).forEach(k => dados[k] === undefined && delete dados[k]);
      await q(sb.from('lancamentos').update(dados).eq('id', l.id));
      if (ls || (l.lancamento_rateios || []).length) await rpc('fn_lancamento_ratear', { p_lancamento: l.id, p_itens: ls || [] });
    } else {
      const parcelas = Number(c.querySelector('[data-parcelas]')?.value) || 1;
      let criados;
      if (parcelas > 1) {
        const regs = []; const base = Math.floor(d.valor / parcelas * 100) / 100;
        for (let i = 0; i < parcelas; i++) {
          const dt = new Date(d.vencimento + 'T12:00:00'); dt.setMonth(dt.getMonth() + i);
          const venc = dt.toISOString().slice(0, 10);
          regs.push({ ...d, tipo, valor: i === parcelas - 1 ? Math.round((d.valor - base * (parcelas - 1)) * 100) / 100 : base, vencimento: venc,
            emissao: d.projecao ? venc : d.emissao, parcela: `${i + 1}/${parcelas}`, data_pagamento: i === 0 ? d.data_pagamento : null });
        }
        criados = await q(sb.from('lancamentos').insert(regs).select('id, valor'));
      } else criados = await q(sb.from('lancamentos').insert({ ...d, tipo }).select('id, valor'));
      if (ls) for (const x of criados) await rpc('fn_lancamento_ratear', { p_lancamento: x.id, p_itens: ratearPara(ls, Number(x.valor)) });
    }
    toast('Salvo.', 'ok');
  } });
  if (!l) corpo.appendChild(h(`<label style="margin-top:8px;max-width:200px">Repetir em parcelas mensais<input type="number" min="1" max="60" value="1" data-parcelas></label>`));
  abrirModal({ titulo: l ? (tipo === 'entrada' ? 'Conta a receber' : 'Conta a pagar') : (tipo === 'entrada' ? 'Nova conta a receber' : 'Nova conta a pagar'), corpo, botoes, largo: true });
}

async function abaContas(ctx) {
  const el = ctx.el;
  el.innerHTML = `<div class="barra"><span class="espaco"></span><button class="btn" data-transf>Transferência entre contas</button><button class="btn primario" data-nova>+ Nova conta</button></div><div data-lista></div>`;
  const campos = [{ nome: 'nome', rotulo: 'Nome', req: true }, { nome: 'tipo', rotulo: 'Tipo', tipo: 'select', vazio: false, opcoes: [{ v: 'banco', t: 'Banco' }, { v: 'caixa', t: 'Caixa (dinheiro)' }, { v: 'cofre', t: 'Cofre' }, { v: 'aplicacao', t: 'Aplicação' }] },
    { nome: 'banco', rotulo: 'Banco' }, { nome: 'agencia', rotulo: 'Agência' }, { nome: 'conta', rotulo: 'Conta' },
    { nome: 'saldo_inicial', rotulo: 'Saldo inicial (R$)', tipo: 'money' }, { nome: 'data_saldo_inicial', rotulo: 'Data do saldo inicial', tipo: 'date', padrao: hojeISO() },
    { nome: 'no_fluxo', rotulo: 'Entra no fluxo de caixa', tipo: 'check', padrao: true }, { nome: 'ativa', rotulo: 'Ativa', tipo: 'check', padrao: true }];
  const editar = (c) => abrirModal({ titulo: c ? 'Editar conta' : 'Nova conta', corpo: formulario(campos, c || { no_fluxo: true, ativa: true, data_saldo_inicial: hojeISO() }), botoes: [{ texto: 'Cancelar' }, { texto: 'Salvar', classe: 'primario', acao: async m => {
    const d = lerFormulario(m, campos); if (d.saldo_inicial == null) d.saldo_inicial = 0;
    if (c) await q(sb.from('contas_bancarias').update(d).eq('id', c.id)); else await q(sb.from('contas_bancarias').insert(d));
    toast('Salvo.', 'ok');
  } }] });
  const carregar = async () => {
    try {
      const cs = await q(sb.from('contas_bancarias').select('*').order('nome'));
      const saldos = await Promise.all(cs.map(c => rpc('fn_saldo_conta', { p_conta: c.id, p_data: hojeISO() })));
      cs.forEach((c, i) => c.saldo = Number(saldos[i] || 0));
      const cont = el.querySelector('[data-lista]');
      cont.innerHTML = tabelaHTML(cs, [{ t: 'Conta', v: c => `<b>${esc(c.nome)}</b>` }, { t: 'Tipo', v: c => c.tipo }, { t: 'Banco / agência / conta', v: c => esc([c.banco, c.agencia, c.conta].filter(Boolean).join(' / ')) },
        { t: 'No fluxo', v: c => c.no_fluxo ? 'sim' : 'não' }, { t: 'Situação', v: c => c.ativa ? '<span class="tag verde">ativa</span>' : '<span class="tag cinza">inativa</span>' },
        { t: 'Saldo hoje', v: c => `<b class="${c.saldo < 0 ? 'neg' : ''}">${R$(c.saldo)}</b>`, num: true, total: l => R$(l.filter(c => c.ativa).reduce((s, c) => s + c.saldo, 0)) }], { clicavel: true, rodape: true });
      cont.querySelectorAll('tbody tr').forEach(tr => tr.onclick = () => editar(cs[tr.dataset.i]));
    } catch (e) { erro(e); }
  };
  el.querySelector('[data-nova]').onclick = () => editar(null);
  el.querySelector('[data-transf]').onclick = async () => {
    const contas = await opcContas();
    const cf = [{ nome: 'de', rotulo: 'Sai da conta', tipo: 'select', opcoes: contas, req: true }, { nome: 'para', rotulo: 'Entra na conta', tipo: 'select', opcoes: contas, req: true },
      { nome: 'valor', rotulo: 'Valor (R$)', tipo: 'money', req: true }, { nome: 'data', rotulo: 'Data', tipo: 'date', padrao: hojeISO(), req: true }, { nome: 'obs', rotulo: 'Observação', inteiro: true }];
    abrirModal({ titulo: 'Transferência entre contas', corpo: formulario(cf), botoes: [{ texto: 'Cancelar' }, { texto: 'Transferir', classe: 'primario', acao: async m => {
      const d = lerFormulario(m, cf); if (d.de === d.para) throw new Error('Escolha contas diferentes.');
      const cats = await lista('categorias_financeiras', { ordem: 'codigo' });
      const cs = cats.find(c => c.codigo === '10.01'), ce = cats.find(c => c.codigo === '10.02');
      const desc = 'Transferência' + (d.obs ? ' - ' + d.obs : '');
      await q(sb.from('lancamentos').insert([
        { tipo: 'saida', descricao: desc, categoria_id: cs?.id, conta_bancaria_id: d.de, valor: d.valor, vencimento: d.data, data_pagamento: d.data },
        { tipo: 'entrada', descricao: desc, categoria_id: (ce || cs)?.id, conta_bancaria_id: d.para, valor: d.valor, vencimento: d.data, data_pagamento: d.data }]));
      toast('Transferência lançada.', 'ok');
    } }] });
  };
  ctx.vivo(['contas_bancarias', 'lancamentos'], carregar);
  await carregar();
}

async function abaCategorias(ctx) {
  const grupos = await q(sb.from('grupos_financeiros').select('*').order('numero'));
  await crud(ctx, { tabela: 'categorias_financeiras', titulo: 'categoria', ordem: 'codigo', select: '*, grupos_financeiros(nome), produtos(count)', busca: ['codigo', 'nome'], tabelasExtras: ['produtos'],
    colunas: [{ t: 'Código', v: c => `<b>${esc(c.codigo)}</b>` }, { t: 'Nome', v: c => esc(c.nome) }, { t: 'Grupo', v: c => esc(c.grupos_financeiros?.nome || '') },
      { t: 'Tipo', v: c => c.tipo }, { t: 'Natureza', v: c => c.natureza },
      { t: 'Produtos', v: c => { const n = c.produtos?.[0]?.count || 0; return n ? `<b title="Produtos cadastrados com esta categoria de compra">${n}</b>` : '<span class="suave">–</span>'; }, num: true },
      { t: 'Situação', v: c => c.ativo ? 'ativa' : 'inativa' }],
    campos: [{ nome: 'codigo', rotulo: 'Código (ex.: 6.05)', req: true }, { nome: 'nome', rotulo: 'Nome', req: true },
      { nome: 'grupo', rotulo: 'Grupo', tipo: 'select', req: true, opcoes: grupos.map(g => ({ v: g.numero, t: g.numero + ' ' + g.nome })) },
      { nome: 'tipo', rotulo: 'Tipo', tipo: 'select', vazio: false, opcoes: [{ v: 'despesa', t: 'Despesa' }, { v: 'receita', t: 'Receita' }] },
      { nome: 'natureza', rotulo: 'Natureza', tipo: 'select', vazio: false, opcoes: [{ v: 'variavel', t: 'Variável' }, { v: 'fixa', t: 'Fixa' }] },
      { nome: 'ativo', rotulo: 'Ativa', tipo: 'check', padrao: true }],
    antesSalvar: d => ({ ...d, grupo: Number(d.grupo) }), padroes: { ativo: true, tipo: 'despesa', natureza: 'variavel' } });
}

async function abaFormas(ctx) {
  const contas = await opcContas();
  await crud(ctx, { tabela: 'formas_pagamento', titulo: 'forma de pagamento', ordem: 'ordem', chave: 'codigo', busca: ['nome', 'codigo'],
    colunas: [{ t: 'Forma', v: f => `<b>${esc(f.nome)}</b>` }, { t: 'Taxa', v: f => pct(f.taxa_pct), num: true }, { t: 'Recebe em', v: f => f.a_prazo ? 'no vencimento' : f.prazo_dias + ' dia(s)' },
      { t: 'Situação', v: f => f.ativo ? 'ativa' : 'inativa' }],
    campos: (f) => [...(f ? [] : [{ nome: 'codigo', rotulo: 'Código (sem espaço)', req: true }]), { nome: 'nome', rotulo: 'Nome', req: true }, { nome: 'taxa_pct', rotulo: 'Taxa da maquininha (%)', tipo: 'number' },
      { nome: 'prazo_dias', rotulo: 'Dias para cair na conta', tipo: 'number' }, { nome: 'conta_bancaria_id', rotulo: 'Cai na conta', tipo: 'select', opcoes: contas },
      { nome: 'a_prazo', rotulo: 'É venda a prazo (fica a receber do cliente)', tipo: 'check' }, { nome: 'ativo', rotulo: 'Ativa', tipo: 'check', padrao: true }, { nome: 'ordem', rotulo: 'Ordem na lista', tipo: 'number' }],
    antesSalvar: d => { ['taxa_pct', 'prazo_dias', 'ordem'].forEach(k => { if (d[k] == null) d[k] = 0; }); return d; }, padroes: { ativo: true } });
}

// ===================== FLUXO DE CAIXA =====================
// Alimentado só pelas contas a pagar e a receber. Colunas por dia, semana ou mês; linhas por grupo → categoria.
// Pago = realizado (dia do pagamento); em aberto = previsto (vencimento; vencido em aberto cai em hoje).
export async function fluxo(ctx) {
  const el = ctx.el;
  const contasFx = (await lista('contas_bancarias', { filtro: { ativa: true } })).filter(c => c.no_fluxo);
  const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
  const SEM = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  let modo = 'dia', ref = hojeISO().slice(0, 7) + '-01';
  el.innerHTML = `<div class="fx-cab">
      <div><div class="suave fx-sub">Realizado pela data da liquidação (a mesma do extrato) · previsto pelo vencimento dos títulos de contas a pagar e a receber</div></div>
      <div class="fx-ctrl">
        <label class="fx-inline">Conta<select data-conta><option value="">Consolidado (todas as contas)</option>${contasFx.map(c => `<option value="${c.id}">${esc(c.nome)}</option>`).join('')}</select></label>
        <div class="fx-seg" role="tablist"><button type="button" data-m="dia" class="on">Diário</button><button type="button" data-m="semana">Semanal</button><button type="button" data-m="mes">Mensal</button></div>
        <button class="btn" data-mv="-1" aria-label="Anterior">‹</button><b data-lbl class="fx-lbl"></b><button class="btn" data-mv="1" aria-label="Próximo">›</button>
        <button class="btn" data-hoje>Hoje</button>
        <button class="btn" data-abrir>Abrir tudo</button><button class="btn" data-fechar>Fechar tudo</button>
      </div></div>
    <div data-aviso></div>
    <div class="fx-leg"><span><i></i>realizado</span><span><i class="p"></i>previsto</span><span><i class="v"></i>vencido e não pago</span><span><i class="h"></i>hoje</span>
      <span class="direita">valores em R$ · clique no grupo para abrir as categorias · clique no valor da categoria para ver os títulos</span></div>
    <div class="card fx-rola" data-tab></div>
    <div class="kpis" data-kpis></div>`;
  const abertos = new Set();   // grupos abertos (ex.: 'saida|4')
  let dados = null, cols = [];
  const ag = () => modo;
  const periodo = () => {
    if (modo === 'mes') { const a = ref.slice(0, 4); return [a + '-01-01', a + '-12-31']; }
    const [a, m] = ref.split('-').map(Number), ult = new Date(a, m, 0).getDate();
    return [ref.slice(0, 7) + '-01', ref.slice(0, 7) + '-' + String(ult).padStart(2, '0')];
  };
  const chave = dia => ag() === 'dia' ? dia : ag() === 'mes' ? dia.slice(0, 7) : (() => { const x = new Date(dia + 'T12:00:00'); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x.toISOString().slice(0, 10); })();
  const dow = d => new Date(d + 'T12:00:00').getDay();
  const rot = k => ag() === 'mes' ? ['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'][Number(k.slice(5, 7)) - 1] + '/' + k.slice(2, 4)
    : ag() === 'dia' ? SEM[dow(k)] + ' ' + k.slice(8) : 'sem ' + dataBR(k).slice(0, 5);
  const fmt = v => v == null ? '' : Math.round(v) === 0 ? '–' : Math.round(v).toLocaleString('pt-BR');
  const desenhar = () => {
    const linhas = dados.filter(d => d.tipo === 'entrada' || d.tipo === 'saida');
    const saldoIni = Number(dados.find(d => d.tipo === 'saldo_inicial')?.valor || 0);
    const [de, ate] = periodo(), hoje = hojeISO();
    el.querySelector('[data-lbl]').textContent = modo === 'mes' ? ref.slice(0, 4) : MESES[Number(ref.slice(5, 7)) - 1] + ' ' + ref.slice(0, 4);
    // colunas
    const ks = []; for (let d = de; d <= ate; d = addDias(d, 1)) { const k = chave(d); if (ks[ks.length - 1]?.k !== k) ks.push({ k, ini: d, fim: d, prev: d >= hoje, real: d < hoje }); else { const c = ks[ks.length - 1]; c.fim = d; c.prev = c.prev || d >= hoje; c.real = c.real || d < hoje; } }
    ks.forEach(c => { c.hoje = c.ini <= hoje && hoje <= c.fim; c.fds = ag() === 'dia' && [0, 6].includes(dow(c.ini)); });
    cols = ks;
    const idx = Object.fromEntries(cols.map((c, i) => [c.k, i]));
    const zero = () => cols.map(() => 0);
    // árvore tipo → grupo → categoria
    const arv = { entrada: new Map(), saida: new Map() };
    linhas.forEach(d => {
      const t = arv[d.tipo]; if (!t) return;
      const gk = d.grupo ?? 0; if (!t.has(gk)) t.set(gk, { nome: d.grupo_nome || 'Sem grupo', v: zero(), venc: zero(), cats: new Map() });
      const g = t.get(gk), ck = d.categoria_id || '-';
      if (!g.cats.has(ck)) g.cats.set(ck, { id: d.categoria_id, nome: d.categoria || '(sem categoria)', v: zero(), venc: zero() });
      const i = idx[chave(d.dia)]; if (i == null) return;
      g.v[i] += Number(d.valor); g.cats.get(ck).v[i] += Number(d.valor);
      if (d.vencido) { g.venc[i] += Number(d.valor); g.cats.get(ck).venc[i] += Number(d.valor); }
    });
    // conferência com o extrato: último dia de cada coluna que tem extrato, somando as contas
    const confer = (tipo, conta) => cols.map(c => {
      const ds = dados.filter(d => d.tipo === tipo && (!conta || d.categoria_id === conta) && d.dia >= c.ini && d.dia <= c.fim);
      if (!ds.length) return null; const ult = ds.reduce((m, d) => d.dia > m ? d.dia : m, '');
      return ds.filter(d => d.dia === ult).reduce((a, d) => a + Number(d.valor), 0);
    });
    const contasExt = [...new Map(dados.filter(d => d.tipo === 'extrato').map(d => [d.categoria_id, d.grupo_nome])).entries()];
    const sisExt = confer('conferencia'), ext = confer('extrato');
    const difExt = cols.map((_, i) => ext[i] == null ? null : Math.round((sisExt[i] - ext[i]) * 100) / 100);
    const tot = t => { const v = zero(); arv[t].forEach(g => g.v.forEach((x, i) => v[i] += x)); return v; };
    const ent = tot('entrada'), sai = tot('saida');
    const res = cols.map((_, i) => ent[i] - sai[i]);
    const sIni = [], sFim = []; let s = saldoIni; cols.forEach((_, i) => { sIni.push(s); s += res[i]; sFim.push(s); });
    const soma = v => v.reduce((a, b) => a + b, 0);
    const minimo = Math.min(...sFim), iMin = sFim.indexOf(minimo);
    el.querySelector('[data-kpis]').innerHTML = `<div class="kpi"><small>Saldo inicial</small><b>${R$(saldoIni)}</b></div>
      <div class="kpi verde"><small>Entradas</small><b>${R$(soma(ent))}</b></div><div class="kpi vermelho"><small>Pagamentos</small><b>${R$(soma(sai))}</b></div>
      <div class="kpi"><small>Saldo final</small><b class="${s < 0 ? 'neg' : ''}">${R$(s)}</b></div>
      <div class="kpi ${minimo < 0 ? 'vermelho' : ''}"><small>Menor saldo</small><b>${R$(minimo)}</b><div class="sub">${cols[iMin] ? rot(cols[iMin].k) : ''}</div></div>`;
    const vencE = linhas.filter(d => d.vencido && d.tipo === 'entrada').reduce((a, d) => a + Number(d.valor), 0), vencS = linhas.filter(d => d.vencido && d.tipo === 'saida').reduce((a, d) => a + Number(d.valor), 0);
    const iDif = difExt.map((d, i) => [d, i]).filter(([d]) => d != null).pop();
    el.querySelector('[data-aviso]').innerHTML = (vencE || vencS ? `<div class="card fx-alerta"><b>Títulos vencidos e não pagos já estão no saldo:</b>
      ${vencS ? `a pagar ${R$(vencS)}` : ''}${vencE && vencS ? ' · ' : ''}${vencE ? `a receber ${R$(vencE)}` : ''}. Pague, receba ou corrija o vencimento no Contas a pagar / a receber.</div>` : '')
      + (iDif ? `<div class="card ${iDif[0] ? 'fx-alerta' : ''}">${iDif[0] ? `<b>Diferença de ${R$(iDif[0])} entre o sistema e o extrato em ${rot(cols[iDif[1]].k)}.</b> Veja na Conciliação bancária o que está no extrato sem título e o que foi baixado e não está no extrato.`
        : `<b class="pos">Saldo conferido com o extrato até ${rot(cols[iDif[1]].k)}.</b>`}</div>` : '');
    const cc = c => (c.real ? '' : 'prev') + (c.hoje ? ' hoje' : '');
    const cel = (v, c, extra = '', venc = 0, attrs = '') => `<td class="${cc(c)} ${extra}${venc ? ' venc' : ''}${v < -0.5 ? ' neg' : ''}" ${attrs}${venc ? ` title="${R$(venc)} vencido e não pago"` : ''}>${fmt(v)}</td>`;
    const celN = (v, c, extra = '') => `<td class="${cc(c)} ${extra}${v != null && v < -0.5 ? ' neg' : ''}">${v == null ? '' : fmt(v)}</td>`;
    const linha = (nome, v, cls, opc = {}) => `<tr class="${cls}" ${opc.attr || ''}><td class="l" title="${esc(opc.title || nome)}">${opc.chev !== undefined ? `<span class="chev">${opc.chev ? '▾' : '▸'}</span>` : ''}${esc(nome)}</td>${v.map((x, i) => cel(x, cols[i], '', opc.venc?.[i])).join('')}<td class="tot">${opc.semTotal ? '' : fmt(soma(v))}</td></tr>`;
    const sec = t => `<tr class="sec"><td class="l">${t}</td>${cols.map(() => '<td></td>').join('')}<td></td></tr>`;
    const bloco = t => {
      let h = '';
      [...arv[t].entries()].sort((a, b) => a[0] - b[0]).forEach(([gk, g]) => {
        const k = t + '|' + gk, ab = abertos.has(k);
        h += linha(g.nome, g.v, 'grp', { chev: ab, attr: `data-g="${k}"`, venc: g.venc });
        if (ab) [...g.cats.values()].sort((a, b) => (a.nome || '').localeCompare(b.nome || '')).forEach(c => {
          h += `<tr class="cat"><td class="l" title="${esc(c.nome)}">${esc(c.nome)}</td>${c.v.map((x, i) => cel(x, cols[i], x ? 'clica' : '', c.venc[i], x ? `data-det="${t}|${c.id || ''}|${i}"` : '')).join('')}<td class="tot">${fmt(soma(c.v))}</td></tr>`;
        });
      });
      return h || `<tr class="cat"><td class="l">Nenhum título no período</td>${cols.map(c => `<td class="${cc(c)}"></td>`).join('')}<td class="tot"></td></tr>`;
    };
    const titulo = modo === 'mes' ? ref.slice(0, 4) : MESES[Number(ref.slice(5, 7)) - 1] + ' ' + ref.slice(0, 4);
    el.querySelector('[data-tab]').innerHTML = `<table class="fx2"><thead><tr><th class="l">${titulo}</th>${cols.map(c => `<th class="${c.hoje ? 'hoje' : ''} ${c.fds ? 'fds' : ''} ${c.real ? '' : 'prev'}">${rot(c.k)}</th>`).join('')}<th class="tot">Total</th></tr></thead><tbody>
      ${sec('Entradas')}${bloco('entrada')}${linha('Total de entradas', ent, 'saldo')}
      ${sec('Pagamentos')}${bloco('saida')}${linha('Total de pagamentos', sai, 'saldo')}
      ${sec('Saldo')}
      ${linha('Saldo inicial', sIni, 'grp', { semTotal: true })}
      ${linha('(+) Entradas (−) Pagamentos', res, 'cat')}
      ${linha('Saldo final (sistema)', sFim, 'saldo', { semTotal: true })}
      ${contasExt.length ? `<tr class="grp" data-ext><td class="l">${contasExt.length > 1 ? `<span class="chev">${abertos.has('ext') ? '▾' : '▸'}</span>` : ''}Saldo do extrato (banco)</td>${ext.map((v, i) => celN(v, cols[i])).join('')}<td class="tot"></td></tr>
        ${abertos.has('ext') && contasExt.length > 1 ? contasExt.map(([id, nome]) => `<tr class="cat"><td class="l">${esc(nome)}</td>${confer('extrato', id).map((v, i) => celN(v, cols[i])).join('')}<td class="tot"></td></tr>`).join('') : ''}
        <tr class="saldo"><td class="l">Diferença (sistema − extrato)</td>${difExt.map((v, i) => celN(v, cols[i], v ? 'venc' : v === 0 ? 'pos' : '')).join('')}<td class="tot"></td></tr>` : ''}
      </tbody></table>`;
    const tExt = el.querySelector('[data-ext]'); if (tExt) tExt.onclick = () => { abertos.has('ext') ? abertos.delete('ext') : abertos.add('ext'); desenhar(); };
    el.querySelectorAll('[data-g]').forEach(tr => tr.onclick = () => { const k = tr.dataset.g; abertos.has(k) ? abertos.delete(k) : abertos.add(k); desenhar(); });
    el.querySelectorAll('[data-det]').forEach(td => td.onclick = () => detalhe(...td.dataset.det.split('|')));
  };
  // contas que formam o valor da célula
  const detalhe = async (tipo, cat, i) => {
    try {
      const c = cols[Number(i)], hoje = hojeISO();
      let qb = sb.from('vw_lancamento_categorias').select('id, descricao, vencimento, data_pagamento, valor_cat, tipo, documento').is('excluido_em', null).eq('tipo', tipo);
      qb = cat ? qb.eq('cat_id', cat) : qb.is('cat_id', null);
      const conta = el.querySelector('[data-conta]').value; if (conta) qb = qb.eq('conta_bancaria_id', conta);
      const ls = (await q(qb.limit(2000))).filter(l => { const d = l.data_pagamento || l.vencimento; return d >= c.ini && d <= c.fim; });
      abrirModal({ titulo: `${tipo === 'entrada' ? 'Entradas' : 'Pagamentos'} · ${rot(c.k)}`, largo: true, corpo: tabelaHTML(ls, [
        { t: 'Descrição', v: l => esc(l.descricao) }, { t: 'Documento', v: l => esc(l.documento || '') }, { t: 'Vencimento', v: l => dataBR(l.vencimento) },
        { t: 'Pago em', v: l => l.data_pagamento ? dataBR(l.data_pagamento) : l.vencimento < hoje ? '<span class="tag vermelho">vencido</span>' : '<span class="tag azul">em aberto</span>' },
        { t: 'Valor', v: l => R$(l.valor_cat), num: true, total: x => R$(x.reduce((s, l) => s + Number(l.valor_cat), 0)) }], { rodape: true, vazio: 'Nenhuma conta.' }) });
    } catch (e) { erro(e); }
  };
  const carregar = async () => {
    try {
      const [de, ate] = periodo();
      // a função pode devolver mais de 1.000 linhas (o servidor entrega no máximo 1.000 por vez): lê em páginas, em ordem fixa
      const args = { p_ini: de, p_fim: ate, p_conta: el.querySelector('[data-conta]').value || null }, tudo = [];
      for (let i = 0; ; i += 1000) {
        const { data, error } = await sb.rpc('fn_fluxo_categorias', args).order('dia').order('tipo').order('categoria_id', { nullsFirst: true }).order('previsto').range(i, i + 999);
        if (error) throw error; tudo.push(...(data || [])); if (!data || data.length < 1000) break;
      }
      dados = tudo;
      desenhar();
    } catch (e) { erro(e); }
  };
  el.querySelector('[data-conta]').onchange = carregar;
  el.querySelectorAll('[data-m]').forEach(b => b.onclick = () => {
    el.querySelectorAll('[data-m]').forEach(x => x.classList.toggle('on', x === b));
    const antes = modo; modo = b.dataset.m;
    if ((antes === 'mes') !== (modo === 'mes')) carregar(); else if (dados) desenhar();
  });
  el.querySelectorAll('[data-mv]').forEach(b => b.onclick = () => {
    const n = Number(b.dataset.mv), [a, m] = ref.split('-').map(Number);
    const d = modo === 'mes' ? new Date(a + n, m - 1, 1) : new Date(a, m - 1 + n, 1);
    ref = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`; carregar();
  });
  el.querySelector('[data-hoje]').onclick = () => { ref = hojeISO().slice(0, 7) + '-01'; carregar(); };
  el.querySelector('[data-abrir]').onclick = () => { if (!dados) return; dados.forEach(d => (d.tipo === 'entrada' || d.tipo === 'saida') && abertos.add(d.tipo + '|' + (d.grupo ?? 0))); abertos.add('ext'); desenhar(); };
  el.querySelector('[data-fechar]').onclick = () => { abertos.clear(); dados && desenhar(); };
  ctx.vivo(['lancamentos', 'lancamento_rateios', 'contas_bancarias', 'categorias_financeiras', 'extrato_linhas', 'extrato_saldos'], carregar);
  await carregar();
}

// ===================== CONCILIACAO =====================
function lerOFX(txt) {
  const tag = (bloco, t) => { const m = bloco.match(new RegExp('<' + t + '>([^<\\r\\n]*)', 'i')); return m ? m[1].trim() : ''; };
  const blocos = txt.split(/<STMTTRN>/i).slice(1);
  return blocos.map(b => {
    const dt = tag(b, 'DTPOSTED');
    return { fitid: tag(b, 'FITID') || (dt + tag(b, 'TRNAMT') + tag(b, 'MEMO')), data: `${dt.slice(0, 4)}-${dt.slice(4, 6)}-${dt.slice(6, 8)}`,
      valor: Number(tag(b, 'TRNAMT').replace(',', '.')), descricao: tag(b, 'MEMO') || tag(b, 'NAME'), documento: tag(b, 'CHECKNUM') || tag(b, 'REFNUM') || null };
  }).filter(l => l.valor && /^\d{4}-\d{2}-\d{2}$/.test(l.data));
}
// saldo informado pelo banco no OFX (LEDGERBAL), para conferir com o sistema
function lerSaldoOFX(txt) {
  const m = txt.match(/<LEDGERBAL>([\s\S]*?)(<\/LEDGERBAL>|<AVAILBAL>|$)/i); if (!m) return null;
  const v = (m[1].match(/<BALAMT>([^<\r\n]*)/i) || [])[1], d = (m[1].match(/<DTASOF>(\d{8})/i) || [])[1];
  if (v == null || !d) return null;
  return { data: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`, saldo: Number(String(v).trim().replace(',', '.')) };
}

export async function conciliacao(ctx) {
  const el = ctx.el;
  const contas = (await lista('contas_bancarias', { filtro: { ativa: true } })).filter(c => c.tipo !== 'caixa');
  el.innerHTML = `<div class="barra"><label>Conta<select data-conta>${contas.map(c => `<option value="${c.id}">${esc(c.nome)}</option>`).join('')}</select></label>
    <label>De<input type="date" data-de value="${addDias(hojeISO(), -30)}"></label><label>Até<input type="date" data-ate value="${hojeISO()}"></label>
    <label>Mostrar<select data-mostra><option value="pend">Pendentes</option><option value="">Todas</option></select></label>
    <label>Movimento<div class="fx-seg" role="tablist"><button type="button" data-dc="" class="on">Todos</button><button type="button" data-dc="d">Débitos</button><button type="button" data-dc="c">Créditos</button></div></label><span class="espaco"></span>
    <label class="btn primario" style="cursor:pointer">Importar extrato (OFX ou PDF)<input type="file" accept=".ofx,.OFX,.pdf,.PDF" data-ofx hidden></label>
    <button class="btn verde" data-aceitar>Aceitar todas as sugestões</button></div>
    <div class="kpis" data-kpis></div><div data-lista></div>`;
  let sugestoes = [], linhas = [], lancs = {}, dc = '';   // dc: '' todos, 'd' só débitos (saídas), 'c' só créditos (entradas)
  const carregar = async () => {
    const conta = el.querySelector('[data-conta]').value; if (!conta) { el.querySelector('[data-lista]').innerHTML = '<div class="card vazio">Cadastre uma conta bancária no Financeiro.</div>'; return; }
    const de = el.querySelector('[data-de]').value, ate = el.querySelector('[data-ate]').value;
    try {
      let qb = sb.from('extrato_linhas').select('*, lancamentos(descricao, valor, tipo, vencimento)').eq('conta_bancaria_id', conta).gte('data', de).lte('data', ate).order('data');
      if (el.querySelector('[data-mostra]').value === 'pend') qb = qb.is('lancamento_id', null).eq('ignorada', false);
      if (dc === 'd') qb = qb.lt('valor', 0); else if (dc === 'c') qb = qb.gt('valor', 0);
      [linhas, sugestoes] = await Promise.all([q(qb), rpc('fn_conciliacao_sugestoes', { p_conta: conta, p_ini: de, p_fim: ate })]);
      const ids = sugestoes.map(s => s.lancamento_id);
      lancs = {};
      if (ids.length) (await q(sb.from('lancamentos').select('id, descricao, valor, vencimento, data_pagamento, status').in('id', ids))).forEach(l => lancs[l.id] = l);
      const todas = await q(sb.from('extrato_linhas').select('valor, lancamento_id, ignorada').eq('conta_bancaria_id', conta).gte('data', de).lte('data', ate));
      let [saldoSis, saldoExt, fora] = await Promise.all([rpc('fn_saldo_conta', { p_conta: conta, p_data: ate }), rpc('fn_saldo_extrato', { p_conta: conta, p_data: ate }),
        rpc('fn_titulos_fora_extrato', { p_conta: conta, p_ini: de, p_fim: ate })]);
      if (dc) fora = fora.filter(t => (t.tipo === 'entrada') === (dc === 'c'));
      const dif = saldoExt == null ? null : Math.round((Number(saldoSis) - Number(saldoExt)) * 100) / 100;
      const semTitulo = todas.filter(t => !t.lancamento_id && !t.ignorada);
      el.querySelector('[data-kpis]').innerHTML = `<div class="kpi"><small>Linhas no extrato</small><b>${todas.length}</b></div>
        <div class="kpi verde"><small>Conciliadas</small><b>${todas.filter(t => t.lancamento_id).length}</b></div>
        <div class="kpi ${todas.filter(t => !t.lancamento_id && !t.ignorada).length ? 'laranja' : ''}"><small>Pendentes</small><b>${todas.filter(t => !t.lancamento_id && !t.ignorada).length}</b></div>
        <div class="kpi"><small>Sugestões automáticas</small><b>${sugestoes.length}</b></div><div class="kpi"><small>Saldo no sistema em ${dataBR(ate)}</small><b>${R$(saldoSis)}</b></div>
        <div class="kpi"><small>Saldo do extrato em ${dataBR(ate)}</small><b>${saldoExt == null ? '<span class="suave">sem extrato</span>' : R$(saldoExt)}</b></div>
        <div class="kpi ${dif ? 'vermelho' : dif === 0 ? 'verde' : ''}"><small>Diferença (sistema − extrato)</small><b>${dif == null ? '–' : R$(dif)}</b><small>${dif ? 'confira as listas abaixo' : dif === 0 ? 'saldo conferido' : ''}</small></div>`;
      const avisoDif = dif ? `<div class="card" style="border-left:4px solid var(--vermelho, #c62828)"><b>Diferença de ${R$(dif)} entre o sistema e o extrato.</b>
        <p class="suave">Movimento no extrato sem título: ${semTitulo.length} (${R$(semTitulo.reduce((a, t) => a + Number(t.valor), 0))}).
        Títulos pagos nesta conta que não estão no extrato: ${fora.length} (${R$(fora.reduce((a, t) => a + (t.tipo === 'entrada' ? 1 : -1) * Number(t.valor), 0))}).</p></div>` : '';
      const cont = el.querySelector('[data-lista]');
      const rotDC = dc === 'd' ? ' · só débitos' : dc === 'c' ? ' · só créditos' : '';
      cont.innerHTML = avisoDif + `<h2>Extrato do banco${rotDC}</h2>` + tabelaHTML(linhas, [
        { t: 'Data', v: l => dataBR(l.data) }, { t: 'Histórico do banco', v: l => esc(l.descricao || '') + (l.documento ? ` <small class="suave">${esc(l.documento)}</small>` : '') },
        { t: 'Valor', v: l => `<b class="${l.valor < 0 ? 'neg' : 'pos'}">${R$(l.valor)}</b>`, num: true, total: ls => `${R$(ls.reduce((a, l) => a + Number(l.valor), 0))} <small class="suave">(${ls.length})</small>` },
        { t: 'Situação / sugestão', v: l => {
          if (l.lancamento_id) return `<span class="tag verde">conciliada</span> ${esc(l.lancamentos?.descricao || '')}`;
          if (l.ignorada) return '<span class="tag cinza">ignorada</span>';
          const s = sugestoes.find(x => x.linha_id === l.id);
          return s ? `<span class="tag azul">${esc(s.regra)}</span> ${esc(lancs[s.lancamento_id]?.descricao || '')}` : '<span class="tag vermelho">sem título</span>';
        } },
        { t: '', v: l => {
          if (l.lancamento_id) return `<button class="btn peq" data-desf="${l.id}">Desfazer</button>`;
          if (l.ignorada) return `<button class="btn peq" data-reat="${l.id}">Reativar</button>`;
          const s = sugestoes.find(x => x.linha_id === l.id);
          return `${s ? `<button class="btn peq verde" data-ok="${l.id}">Aceitar</button>` : ''} <button class="btn peq" data-buscar="${l.id}">Escolher título</button>
            <a class="btn peq" href="#/${l.valor > 0 ? 'receber' : 'financeiro'}" title="Sem título não concilia: lance no ${l.valor > 0 ? 'Contas a receber' : 'Contas a pagar'} e volte aqui">Lançar título</a>`;
        } }], { rodape: true, vazio: dc ? 'Nenhuma linha neste filtro.' : 'Nenhuma linha. Importe o extrato do banco (OFX ou PDF).' })
        + `<h2 style="margin-top:18px">Títulos pagos nesta conta que não estão no extrato${rotDC}</h2>`
        + tabelaHTML(fora, [{ t: 'Pago em', v: t => dataBR(t.data_pagamento) }, { t: 'Vencimento', v: t => dataBR(t.vencimento) },
          { t: 'Título', v: t => `${t.tipo === 'entrada' ? '<span class="tag verde">receber</span>' : '<span class="tag laranja">pagar</span>'} ${esc(t.descricao)}${t.documento ? ` <small class="suave">${esc(t.documento)}</small>` : ''}` },
          { t: 'Valor', v: t => `<b class="${t.tipo === 'entrada' ? 'pos' : 'neg'}">${R$(t.tipo === 'entrada' ? t.valor : -t.valor)}</b>`, num: true }],
          { vazio: 'Todos os títulos pagos nesta conta estão no extrato.' })
        + (fora.length ? '<p class="suave">Baixado no sistema mas não apareceu no banco: confira a data do pagamento, a conta escolhida na baixa ou se o extrato importado cobre o período.</p>' : '');
      const linha = id => linhas.find(x => x.id === id);
      const acao = async (fn) => { try { await fn(); } catch (e) { erro(e); } };
      cont.querySelectorAll('[data-ok]').forEach(b => b.onclick = () => acao(async () => { const s = sugestoes.find(x => x.linha_id === b.dataset.ok); await rpc('fn_conciliar', { p_linha: s.linha_id, p_lancamento: s.lancamento_id }); }));
      cont.querySelectorAll('[data-desf]').forEach(b => b.onclick = () => acao(() => rpc('fn_desconciliar', { p_linha: b.dataset.desf })));
      cont.querySelectorAll('[data-ign]').forEach(b => b.onclick = () => acao(() => q(sb.from('extrato_linhas').update({ ignorada: true }).eq('id', b.dataset.ign))));
      cont.querySelectorAll('[data-reat]').forEach(b => b.onclick = () => acao(() => q(sb.from('extrato_linhas').update({ ignorada: false }).eq('id', b.dataset.reat))));
      cont.querySelectorAll('[data-buscar]').forEach(b => b.onclick = () => escolherLancamento(linha(b.dataset.buscar)));
    } catch (e) { erro(e); }
  };
  const escolherLancamento = async (l) => {
    const tipo = l.valor > 0 ? 'entrada' : 'saida';
    const cands = await q(sb.from('lancamentos').select('id, descricao, valor, vencimento, data_pagamento, status, conta_bancaria_id').is('excluido_em', null).neq('status', 'CONCILIADO')
      .eq('tipo', tipo).gte('vencimento', addDias(l.data, -45)).lte('vencimento', addDias(l.data, 45)).order('vencimento').limit(300));
    const corpo = h(`<div><label>Filtrar<input data-f placeholder="Descrição ou valor"></label><div data-t style="margin-top:8px"></div></div>`);
    const desenhar = () => {
      const t = corpo.querySelector('[data-f]').value.toLowerCase();
      const f = cands.filter(c => !t || c.descricao.toLowerCase().includes(t) || String(c.valor).includes(t.replace(',', '.')));
      f.sort((a, b) => Math.abs(a.valor - Math.abs(l.valor)) - Math.abs(b.valor - Math.abs(l.valor)));
      corpo.querySelector('[data-t]').innerHTML = tabelaHTML(f.slice(0, 60), [{ t: 'Vencimento', v: c => dataBR(c.vencimento) }, { t: 'Descrição', v: c => esc(c.descricao) }, { t: 'Situação', v: tagSt },
        { t: 'Valor', v: c => `<b class="${Math.abs(c.valor - Math.abs(l.valor)) < 0.01 ? 'pos' : ''}">${R$(c.valor)}</b>`, num: true }], { clicavel: true, vazio: 'Nenhum título compatível. Lance a conta no Contas a pagar ou a receber e volte aqui.' });
      corpo.querySelectorAll('tbody tr').forEach(tr => tr.onclick = async () => {
        try { await rpc('fn_conciliar', { p_linha: l.id, p_lancamento: f[tr.dataset.i].id }); fecharModal(); toast('Conciliado.', 'ok'); } catch (e) { erro(e); }
      });
    };
    corpo.querySelector('[data-f]').oninput = desenhar;
    abrirModal({ titulo: `Conciliar ${R$(l.valor)} de ${dataBR(l.data)} · ${l.descricao || ''}`, corpo, largo: true });
    desenhar();
  };
  el.querySelector('[data-ofx]').onchange = async (ev) => {
    const arq = ev.target.files[0]; if (!arq) return;
    try {
      const buf = await arq.arrayBuffer();
      if (/\.pdf$/i.test(arq.name) || new TextDecoder().decode(buf.slice(0, 5)) === '%PDF-') return await importarPDF(buf);
      let txt = new TextDecoder('utf-8').decode(buf); if (txt.includes('�')) txt = new TextDecoder('windows-1252').decode(buf);
      const ls = lerOFX(txt), saldoOfx = lerSaldoOFX(txt);
      if (!ls.length) throw new Error('Não encontrei lançamentos neste arquivo. Confira se é OFX.');
      const conta = el.querySelector('[data-conta]').value;
      if (saldoOfx) await q(sb.from('extrato_saldos').upsert({ conta_bancaria_id: conta, data: saldoOfx.data, saldo: saldoOfx.saldo }, { onConflict: 'conta_bancaria_id,data' }));
      const { error, count } = await sb.from('extrato_linhas').upsert(ls.map(l => ({ ...l, conta_bancaria_id: conta })), { onConflict: 'conta_bancaria_id,fitid', ignoreDuplicates: true, count: 'exact' });
      if (error) throw error;
      const datas = ls.map(l => l.data).sort();
      el.querySelector('[data-de]').value = datas[0]; el.querySelector('[data-ate]').value = datas[datas.length - 1];
      toast(`${ls.length} linha(s) lidas${count != null ? ', ' + count + ' nova(s)' : ''}. Linhas repetidas são ignoradas.`, 'ok');
      carregar();
    } catch (e) { erro(e); } finally { ev.target.value = ''; }
  };
  // extrato em PDF: lê, confere (saldo encadeado e totais do cabeçalho), mostra o resumo e só grava com o ok do usuário
  const importarPDF = async (buf) => {
    toast('Lendo o PDF…', '');
    const { lerExtratoPDF } = await import('../extrato_pdf.js');
    const r = await lerExtratoPDF(buf);
    const sel = el.querySelector('[data-conta]'), conta = sel.value, nomeConta = sel.selectedOptions[0]?.textContent || '';
    const outraConta = r.banco !== 'Genérico' && !nomeConta.toUpperCase().replace(/\s/g, '').includes(r.banco.toUpperCase().replace(/\s/g, ''));
    const c = r.conferencia;
    const ok = await confirmar(`Extrato ${r.banco}${r.periodo ? ` de ${dataBR(r.periodo[0])} a ${dataBR(r.periodo[1])}` : ''}: ${c.quantidade} movimento(s),
      entradas ${R$(c.entradas)}, saídas ${R$(c.saidas)}${r.saldoInicial != null ? `, saldo inicial ${R$(r.saldoInicial)}` : ''}${r.saldoFinal != null ? `, saldo final ${R$(r.saldoFinal)}` : ''}.
      ${c.ok ? 'Conferido: saldo linha a linha e totais batem com o extrato.' : 'ATENÇÃO, a leitura não bateu: ' + c.avisos.join('; ') + '.'}
      ${outraConta ? `ATENÇÃO: o extrato é do ${r.banco} e a conta escolhida é "${nomeConta}".` : ''}
      Importar na conta "${nomeConta}"?`);
    if (!ok) return;
    if (r.saldos.length) await q(sb.from('extrato_saldos').upsert(r.saldos.map(x => ({ conta_bancaria_id: conta, data: x.data, saldo: x.saldo })), { onConflict: 'conta_bancaria_id,data' }));
    const { error, count } = await sb.from('extrato_linhas').upsert(r.linhas.map(l => ({ ...l, conta_bancaria_id: conta })), { onConflict: 'conta_bancaria_id,fitid', ignoreDuplicates: true, count: 'exact' });
    if (error) throw error;
    const datas = r.linhas.map(l => l.data).sort();
    el.querySelector('[data-de]').value = datas[0]; el.querySelector('[data-ate]').value = datas[datas.length - 1];
    toast(`${r.linhas.length} linha(s) lidas do PDF${count != null ? ', ' + count + ' nova(s)' : ''}. Linhas repetidas são ignoradas.`, 'ok');
    carregar();
  };
  el.querySelector('[data-aceitar]').onclick = async () => {
    if (!sugestoes.length) return toast('Nenhuma sugestão.', '');
    if (!(await confirmar(`Conciliar ${sugestoes.length} linha(s) com as sugestões automáticas?`))) return;
    let ok = 0; for (const s of sugestoes) { try { await rpc('fn_conciliar', { p_linha: s.linha_id, p_lancamento: s.lancamento_id }); ok++; } catch (e) { } }
    toast(`${ok} conciliada(s).`, 'ok');
  };
  el.querySelectorAll('select, input[type=date]').forEach(i => i.onchange = carregar);
  el.querySelectorAll('[data-dc]').forEach(b => b.onclick = () => { dc = b.dataset.dc; el.querySelectorAll('[data-dc]').forEach(x => x.classList.toggle('on', x === b)); carregar(); });
  ctx.vivo(['extrato_linhas', 'extrato_saldos', 'lancamentos', 'contas_bancarias'], carregar);
  await carregar();
}

// ===================== DRE =====================
// DRE no modelo do sistema Business: um ano por mês (colunas), Total e % da receita; grupos abrem nas categorias;
// clicar no valor de uma categoria mostra as contas que formam o número.
export async function dre(ctx) {
  const el = ctx.el;
  const anoAtual = Number(hojeISO().slice(0, 4));
  el.innerHTML = `<div class="barra"><label>Ano<select data-ano>${[0, 1, 2, 3].map(i => `<option>${anoAtual - i}</option>`).join('')}</select></label>
    <label>Regime<select data-reg><option value="competencia">Competência</option><option value="caixa">Caixa</option></select></label>
    <label class="check"><input type="checkbox" data-pct> Mostrar % da receita em cada mês</label>
    <span class="espaco"></span><button class="btn" data-abrir>Abrir tudo</button><button class="btn" data-fechar>Fechar tudo</button><button class="btn" onclick="window.print()">Imprimir</button></div>
    <div class="kpis" data-kpis></div><div class="tabela-wrap fluxo-grade" data-dre><div class="vazio">Carregando…</div></div>
    <p class="suave" data-nota></p>`;
  const NOTA = { competencia: 'Competência: receitas pelas ordens concluídas no mês; despesas pelo vencimento. Compras de peças para estoque não entram: o custo aparece quando a peça é vendida (CMV). Mês em andamento marcado com *.',
    caixa: 'Caixa: só o que entrou e saiu de verdade no mês (data do pagamento), por categoria. Compras de peças entram quando são pagas; taxas de cartão no dia do débito; transferências e empréstimos ficam de fora. Mês em andamento marcado com *.' };
  const reg = () => el.querySelector('[data-reg]').value;
  const abertos = new Set();
  let meses = [], ds = [];
  const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const desenhar = () => {
    const hoje = hojeISO(), comPct = el.querySelector('[data-pct]').checked;
    const n = ds.length, z = () => Array(n).fill(0), soma = v => v.reduce((a, b) => a + b, 0);
    const col = f => ds.map(f);
    const of = col(d => Number(d.receita_servicos_oficina)), es = col(d => Number(d.receita_estetica)), pc = col(d => Number(d.receita_pecas));
    // caixa: receita por categoria recebida
    const recCats = new Map();
    ds.forEach((d, i) => (d.receitas || []).forEach(x => { if (!recCats.has(x.codigo)) recCats.set(x.codigo, { nome: x.codigo + ' ' + x.nome, v: z() }); recCats.get(x.codigo).v[i] += Number(x.valor); }));
    const bruta = of.map((x, i) => x + es[i] + pc[i] + [...recCats.values()].reduce((s, c) => s + c.v[i], 0));
    const caixa = reg() === 'caixa';
    const desc = col(d => Number(d.descontos)), imp = col(d => Number(d.imposto_lancado) > 0 ? Number(d.imposto_lancado) : Number(d.imposto_estimado));
    const tx = col(d => Number(d.taxas_cartao)), cmv = col(d => Number(d.cmv_pecas));
    // despesas por grupo → categoria
    const grupos = new Map();
    ds.forEach((d, i) => (d.linhas || []).forEach(x => {
      if (!grupos.has(x.grupo)) grupos.set(x.grupo, { nome: x.grupo_nome, linha: x.dre_linha, v: z(), cats: new Map() });
      const g = grupos.get(x.grupo); g.v[i] += Number(x.valor);
      if (!g.cats.has(x.codigo)) g.cats.set(x.codigo, { nome: x.codigo + ' ' + x.nome, v: z() });
      g.cats.get(x.codigo).v[i] += Number(x.valor);
    }));
    const porLinha = (...ls) => [...grupos.entries()].filter(([, g]) => ls.includes(g.linha)).sort((a, b) => a[0] - b[0]);
    const tot = arr => { const v = z(); arr.forEach(([, g]) => g.v.forEach((x, i) => v[i] += x)); return v; };
    const ded = porLinha('deducao'), liquida = bruta.map((x, i) => x - desc[i] - imp[i] - tx[i] - tot(ded)[i]);
    const custo = porLinha('custo'), lucroBruto = liquida.map((x, i) => x - cmv[i] - tot(custo)[i]);
    const opers = porLinha('pessoal', 'despesa', 'marketing'), operacional = lucroBruto.map((x, i) => x - tot(opers)[i]);
    const fin = porLinha('financeiro'), liquido = operacional.map((x, i) => x - tot(fin)[i]);
    const inv = porLinha('investimento');
    const pctDe = (v, b) => b ? pct(v / b * 100) : '';
    const cel = (v, i, extra = '') => `<td class="num" ${extra}>${v ? R$(v) : '<span class="suave">–</span>'}${comPct && v ? `<br><small class="suave">${pctDe(v, bruta[i])}</small>` : ''}</td>`;
    const linha = (nome, v, cls = '', attrsCel = null) => `<tr class="${cls}"><td class="fx-nome">${nome}</td>${v.map((x, i) => cel(x, i, attrsCel ? attrsCel(i, x) : '')).join('')}
      <td class="num"><b>${R$(soma(v))}</b></td><td class="num suave">${pctDe(soma(v), soma(bruta))}</td></tr>`;
    const grupoLinhas = arr => arr.map(([gk, g]) => {
      const ab = abertos.has(gk);
      let h = `<tr class="fx-grupo" data-g="${gk}"><td class="fx-nome"><span class="fx-seta">${ab ? '▾' : '▸'}</span> (−) ${esc(g.nome)}</td>${g.v.map((x, i) => cel(-x, i)).join('')}
        <td class="num"><b>${R$(-soma(g.v))}</b></td><td class="num suave">${pctDe(soma(g.v), soma(bruta))}</td></tr>`;
      if (ab) [...g.cats.entries()].sort().forEach(([cod, c]) => {
        h += linha(esc(c.nome), c.v.map(x => -x), 'fx-cat', (i, x) => x ? `class="num fx-clica" data-det="${cod}|${i}"` : '');
      });
      return h;
    }).join('');
    const cab = `<tr><th class="fx-nome">DRE ${caixa ? 'caixa' : 'competência'} ${el.querySelector('[data-ano]').value}</th>${meses.map(m => `<th class="num">${MES[Number(m.slice(5, 7)) - 1]}${m === inicioMes(hoje) ? '*' : ''}</th>`).join('')}<th class="num">Total</th><th class="num">%</th></tr>`;
    el.querySelector('[data-dre]').innerHTML = `<table class="fluxo">${cab}
      ${linha('Receita bruta', bruta, 'fx-tipo')}
      ${caixa ? [...recCats.entries()].sort().map(([cod, c]) => linha(esc(c.nome), c.v, 'fx-cat', (i, x) => x ? `class="num fx-clica" data-det="${cod}|${i}"` : '')).join('')
        : linha('Serviços de oficina', of, 'fx-cat') + linha('Serviços de estética', es, 'fx-cat') + linha('Peças e produtos', pc, 'fx-cat')}
      ${caixa ? linha('(−) Impostos pagos', imp.map(x => -x)) : linha('(−) Descontos concedidos', desc.map(x => -x)) + linha('(−) Impostos', imp.map(x => -x)) + linha('(−) Taxas de cartão', tx.map(x => -x))}${grupoLinhas(ded)}
      ${linha('= Receita líquida', liquida, 'fx-saldo')}
      ${caixa ? '' : linha('(−) Custo das peças vendidas (CMV)', cmv.map(x => -x))}${grupoLinhas(custo)}
      ${linha('= Lucro bruto', lucroBruto, 'fx-saldo')}
      ${grupoLinhas(opers)}
      ${linha('= Resultado operacional', operacional, 'fx-saldo')}
      ${grupoLinhas(fin)}
      ${linha('= Lucro líquido', liquido, 'fx-saldo')}
      ${inv.length ? '<tr><td class="fx-nome suave" colspan="99">Fora do resultado</td></tr>' + grupoLinhas(inv) : ''}</table>`;
    const ult = n - 1, ant = n - 2;
    const varia = (a, b) => b ? `<small class="${a >= b ? 'pos' : 'neg'}">${a >= b ? '▲' : '▼'} ${pct(Math.abs((a - b) / Math.abs(b) * 100))} vs mês anterior</small>` : '';
    el.querySelector('[data-kpis]').innerHTML = n ? `<div class="kpi"><small>Receita no ano</small><b>${R$(soma(bruta))}</b></div>
      <div class="kpi ${soma(liquido) < 0 ? 'vermelho' : 'verde'}"><small>Lucro líquido no ano</small><b>${R$(soma(liquido))}</b><small>${pctDe(soma(liquido), soma(bruta))} da receita</small></div>
      <div class="kpi"><small>Receita de ${MES[Number(meses[ult].slice(5, 7)) - 1]}</small><b>${R$(bruta[ult])}</b>${ant >= 0 ? varia(bruta[ult], bruta[ant]) : ''}</div>
      <div class="kpi"><small>Lucro de ${MES[Number(meses[ult].slice(5, 7)) - 1]}</small><b>${R$(liquido[ult])}</b>${ant >= 0 ? varia(liquido[ult], liquido[ant]) : ''}</div>` : '';
    el.querySelectorAll('[data-g]').forEach(tr => tr.onclick = () => { const k = Number(tr.dataset.g); abertos.has(k) ? abertos.delete(k) : abertos.add(k); desenhar(); });
    el.querySelectorAll('[data-det]').forEach(td => td.onclick = () => { const [cod, i] = td.dataset.det.split('|'); detalhe(cod, meses[Number(i)]); });
  };
  const detalhe = async (cod, mes) => {
    try {
      const cat = (await lista('categorias_financeiras', { ordem: 'codigo' })).find(c => c.codigo === cod);
      const caixa = reg() === 'caixa', dt = caixa ? 'data_pagamento' : 'vencimento';
      let qb = sb.from('vw_lancamento_categorias').select('descricao, documento, vencimento, data_pagamento, valor_cat, origem').is('excluido_em', null)
        .eq('cat_id', cat.id).gte(dt, mes).lte(dt, fimMes(mes)).order(dt);
      if (!caixa) qb = qb.eq('tipo', 'saida').neq('origem', 'taxa');
      const ls = await q(qb);
      abrirModal({ titulo: `${cod} ${cat.nome} · ${MES[Number(mes.slice(5, 7)) - 1]}/${mes.slice(0, 4)}`, largo: true, corpo: tabelaHTML(ls, [
        { t: 'Vencimento', v: l => dataBR(l.vencimento) }, { t: 'Descrição', v: l => esc(l.descricao) }, { t: 'Documento', v: l => esc(l.documento || '') },
        { t: 'Pago em', v: l => l.data_pagamento ? dataBR(l.data_pagamento) : '<span class="tag azul">em aberto</span>' },
        { t: 'Valor', v: l => R$(l.valor_cat), num: true, total: x => R$(x.reduce((s, l) => s + Number(l.valor_cat), 0)) }], { rodape: true, vazio: 'Nenhuma conta.' }) });
    } catch (e) { erro(e); }
  };
  const carregar = async () => {
    try {
      const ano = el.querySelector('[data-ano]').value, hoje = hojeISO();
      meses = []; for (let m = 1; m <= 12; m++) { const iso = `${ano}-${String(m).padStart(2, '0')}-01`; if (iso <= hoje) meses.push(iso); }
      el.querySelector('[data-nota]').textContent = NOTA[reg()];
      ds = await Promise.all(meses.map(m => rpc(reg() === 'caixa' ? 'fn_dre_caixa' : 'fn_dre', { p_ini: m, p_fim: fimMes(m) })));
      desenhar();
    } catch (e) { erro(e); }
  };
  el.querySelector('[data-ano]').onchange = carregar;
  el.querySelector('[data-reg]').onchange = carregar;
  el.querySelector('[data-pct]').onchange = () => ds.length && desenhar();
  el.querySelector('[data-abrir]').onclick = () => { ds.forEach(d => (d.linhas || []).forEach(x => abertos.add(x.grupo))); desenhar(); };
  el.querySelector('[data-fechar]').onclick = () => { abertos.clear(); desenhar(); };
  ctx.vivo(['lancamentos', 'lancamento_rateios', 'ordens', 'parametros'], carregar);
  await carregar();
}
