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

// ===================== FINANCEIRO =====================
export async function financeiro(ctx) {
  const el = ctx.el;
  el.innerHTML = `<div class="abas"><button class="aba ativa" data-aba="lanc">Contas a pagar e receber</button><button class="aba" data-aba="contas">Contas bancárias e caixa</button>
    <button class="aba" data-aba="rec">Despesas fixas (recorrências)</button><button class="aba" data-aba="cat">Categorias</button><button class="aba" data-aba="formas">Formas de pagamento</button></div><div data-cont></div>`;
  let sub = null;
  const abrir = async (aba) => {
    el.querySelectorAll('[data-aba]').forEach(x => x.classList.toggle('ativa', x.dataset.aba === aba));
    if (sub) sub.destruir();
    const cont = el.querySelector('[data-cont]');
    sub = criarCtx(cont);
    if (aba === 'lanc') await abaLancamentos(sub);
    if (aba === 'contas') await abaContas(sub);
    if (aba === 'rec') await abaRecorrencias(sub);
    if (aba === 'cat') await abaCategorias(sub);
    if (aba === 'formas') await abaFormas(sub);
  };
  ctx.aoSair(() => sub && sub.destruir());
  el.querySelectorAll('[data-aba]').forEach(b => b.onclick = () => abrir(b.dataset.aba));
  await abrir('lanc');
}

async function abaLancamentos(ctx) {
  const el = ctx.el;
  el.innerHTML = `<div class="barra">
    <label>Tipo<select data-tipo><option value="">Tudo</option><option value="entrada">A receber / entradas</option><option value="saida">A pagar / saídas</option></select></label>
    <label>Situação<select data-st><option value="aberto">Em aberto</option><option value="vencido">Vencidos</option><option value="pago">Pagos</option><option value="">Todos</option></select></label>
    <label>Data<select data-campo><option value="vencimento">Vencimento</option><option value="data_pagamento">Pagamento</option></select></label>
    <label>De<input type="date" data-de value="${inicioMes()}"></label><label>Até<input type="date" data-ate value="${fimMes()}"></label>
    <label style="min-width:200px">Buscar<input type="search" data-busca placeholder="Descrição, cliente, fornecedor"></label>
    <span class="espaco"></span><button class="btn" data-novo="entrada">+ A receber</button><button class="btn primario" data-novo="saida">+ A pagar</button></div>
    <div class="kpis" data-kpis></div><div data-lista></div>`;
  let linhas = [];
  const desenhar = () => {
    const t = el.querySelector('[data-busca]').value.toLowerCase().trim();
    const f = linhas.filter(l => !t || [l.descricao, l.clientes?.nome, l.fornecedores?.nome, l.funcionarios?.nome, l.documento].some(x => (x || '').toLowerCase().includes(t)));
    const sinal = l => l.tipo === 'entrada' ? Number(l.valor) : -Number(l.valor);
    const ent = f.filter(l => l.tipo === 'entrada').reduce((s, l) => s + Number(l.valor), 0), sai = f.filter(l => l.tipo === 'saida').reduce((s, l) => s + Number(l.valor), 0);
    el.querySelector('[data-kpis]').innerHTML = `<div class="kpi verde"><small>Entradas</small><b>${R$(ent)}</b></div><div class="kpi vermelho"><small>Saídas</small><b>${R$(sai)}</b></div><div class="kpi"><small>Resultado</small><b>${R$(ent - sai)}</b></div><div class="kpi"><small>Lançamentos</small><b>${f.length}</b></div>`;
    const cont = el.querySelector('[data-lista]');
    cont.innerHTML = tabelaHTML(f, [
      { t: 'Vencimento', v: l => dataBR(l.vencimento) }, { t: 'Descrição', v: l => esc(l.descricao) + (l.parcela ? ` <small class="suave">${esc(l.parcela)}</small>` : '') },
      { t: 'Categoria', v: l => esc(l.categorias_financeiras ? l.categorias_financeiras.codigo + ' ' + l.categorias_financeiras.nome : '') },
      { t: 'Cliente / fornecedor', v: l => esc(l.clientes?.nome || l.fornecedores?.nome || l.funcionarios?.nome || '') },
      { t: 'Conta', v: l => esc(l.contas_bancarias?.nome || '') }, { t: 'Pago em', v: l => dataBR(l.data_pagamento) }, { t: 'Situação', v: tagSt },
      { t: 'Valor', v: l => `<b class="${l.tipo === 'entrada' ? 'pos' : 'neg'}">${R$(sinal(l))}</b>`, num: true, total: ls => R$(ls.reduce((s, l) => s + sinal(l), 0)) }
    ], { clicavel: true, rodape: true, vazio: 'Nenhum lançamento no filtro.' });
    cont.querySelectorAll('tbody tr').forEach(tr => tr.onclick = () => editarLancamento(f[tr.dataset.i]));
  };
  const carregar = async () => {
    try {
      const campo = el.querySelector('[data-campo]').value, st = el.querySelector('[data-st]').value, tipo = el.querySelector('[data-tipo]').value;
      let qb = sb.from('lancamentos').select('*, categorias_financeiras(codigo, nome), contas_bancarias(nome), clientes(nome), fornecedores(nome), funcionarios(nome)').is('excluido_em', null);
      if (st === 'vencido') qb = qb.eq('status', 'PREVISTO').lt('vencimento', hojeISO());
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
  ctx.vivo(['lancamentos', 'contas_bancarias', 'categorias_financeiras'], carregar);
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
    tipo === 'saida' ? { nome: 'fornecedor_id', rotulo: 'Fornecedor', tipo: 'select', opcoes: forn.map(f => ({ v: f.id, t: f.nome })) }
      : { nome: 'cliente_id', rotulo: 'Cliente', tipo: 'select', opcoes: clis.map(c => ({ v: c.id, t: c.nome })) },
    { nome: 'conta_bancaria_id', rotulo: 'Conta / caixa', tipo: 'select', opcoes: contas },
    { nome: 'forma_pagamento', rotulo: 'Forma', tipo: 'select', opcoes: formas.map(f => ({ v: f.codigo, t: f.nome })) },
    { nome: 'documento', rotulo: 'Documento / NF' },
    { nome: 'data_pagamento', rotulo: 'Pago em (deixe vazio se em aberto)', tipo: 'date' },
    { nome: 'observacao', rotulo: 'Observação', tipo: 'textarea' }
  ];
  const corpo = h('<div></div>');
  if (l) corpo.appendChild(h(`<p>${tagSt(l)} <span class="suave">Origem: ${esc(l.origem)}${l.criado_por ? ' · lançado por ' + esc(l.criado_por) : ''}</span>
    ${l.ordem_id ? ` · <a href="#/ordens?id=${l.ordem_id}" onclick="document.getElementById('modal-fundo').classList.add('hidden')">ver ordem</a>` : ''}</p>`));
  if (baixado) corpo.appendChild(h(`<p class="aviso">Lançamento ${l.status === 'CONCILIADO' ? 'conciliado com o extrato' : 'já pago'}: valor, data e conta só mudam ${l.status === 'CONCILIADO' ? 'desfazendo a conciliação' : 'estornando a baixa'}.</p>`));
  corpo.appendChild(formulario(campos, l || {}));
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
    const d = lerFormulario(c, campos);
    if (!d.conta_bancaria_id) throw new Error('Escolha a conta / caixa do pagamento.');
    await q(sb.from('lancamentos').update({ ...(auto ? { conta_bancaria_id: d.conta_bancaria_id, forma_pagamento: d.forma_pagamento } : d), data_pagamento: d.data_pagamento || hojeISO() }).eq('id', l.id));
    toast('Baixado.', 'ok');
  } });
  botoes.push({ texto: 'Cancelar' });
  botoes.push({ texto: 'Salvar', classe: 'primario', acao: async c => {
    const d = lerFormulario(c, campos);
    if (d.data_pagamento && !d.conta_bancaria_id) throw new Error('Informe a conta / caixa do pagamento.');
    if (l) {
      const dados = baixado ? { descricao: d.descricao, categoria_id: d.categoria_id, documento: d.documento, observacao: d.observacao, fornecedor_id: d.fornecedor_id, cliente_id: d.cliente_id } : d;
      Object.keys(dados).forEach(k => dados[k] === undefined && delete dados[k]);
      await q(sb.from('lancamentos').update(dados).eq('id', l.id));
    } else {
      const parcelas = Number(c.querySelector('[data-parcelas]')?.value) || 1;
      if (parcelas > 1) {
        const regs = []; const base = Math.floor(d.valor / parcelas * 100) / 100;
        for (let i = 0; i < parcelas; i++) {
          const dt = new Date(d.vencimento + 'T12:00:00'); dt.setMonth(dt.getMonth() + i);
          regs.push({ ...d, tipo, valor: i === parcelas - 1 ? Math.round((d.valor - base * (parcelas - 1)) * 100) / 100 : base, vencimento: dt.toISOString().slice(0, 10), parcela: `${i + 1}/${parcelas}`, data_pagamento: i === 0 ? d.data_pagamento : null });
        }
        await q(sb.from('lancamentos').insert(regs));
      } else await q(sb.from('lancamentos').insert({ ...d, tipo }));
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

async function abaRecorrencias(ctx) {
  const el = ctx.el;
  el.innerHTML = `<div class="barra"><span class="suave">Aluguel, internet, contador, sistemas… O sistema cria os lançamentos mensais (em dia útil).</span><span class="espaco"></span>
    <button class="btn" data-gerar>Gerar lançamentos até…</button><button class="btn primario" data-nova>+ Nova</button></div><div data-lista></div>`;
  const editar = async (r) => {
    const tipo = r?.tipo || 'saida';
    const campos = [{ nome: 'descricao', rotulo: 'Descrição', req: true, inteiro: true }, { nome: 'tipo', rotulo: 'Tipo', tipo: 'select', vazio: false, opcoes: [{ v: 'saida', t: 'Saída (despesa)' }, { v: 'entrada', t: 'Entrada' }] },
      { nome: 'categoria_id', rotulo: 'Categoria', tipo: 'select', opcoes: await opcCategorias(), req: true }, { nome: 'valor', rotulo: 'Valor (R$)', tipo: 'money', req: true },
      { nome: 'dia', rotulo: 'Dia do vencimento', tipo: 'number', req: true }, { nome: 'fornecedor_id', rotulo: 'Fornecedor', tipo: 'select', opcoes: (await lista('fornecedores')).map(f => ({ v: f.id, t: f.nome })) },
      { nome: 'conta_bancaria_id', rotulo: 'Conta', tipo: 'select', opcoes: await opcContas() }, { nome: 'inicio', rotulo: 'Início', tipo: 'date', padrao: hojeISO(), req: true },
      { nome: 'fim', rotulo: 'Fim (opcional)', tipo: 'date' }, { nome: 'ativo', rotulo: 'Ativa', tipo: 'check', padrao: true }];
    const botoes = [{ texto: 'Cancelar' }, { texto: 'Salvar', classe: 'primario', acao: async m => {
      const d = lerFormulario(m, campos);
      if (r) await q(sb.from('recorrencias').update(d).eq('id', r.id)); else await q(sb.from('recorrencias').insert(d));
      toast('Salvo. Clique em "Gerar lançamentos" para criar os meses.', 'ok');
    } }];
    if (r) botoes.unshift({ texto: 'Excluir', classe: 'perigo', acao: async () => { if (!(await confirmar('Excluir esta recorrência? Lançamentos já criados continuam.'))) return false; await q(sb.from('recorrencias').delete().eq('id', r.id)); } });
    abrirModal({ titulo: r ? 'Editar recorrência' : 'Nova recorrência', corpo: formulario(campos, r || { tipo, ativo: true, inicio: hojeISO() }), botoes });
  };
  const carregar = async () => {
    try {
      const rs = await q(sb.from('recorrencias').select('*, categorias_financeiras(codigo, nome), fornecedores(nome)').order('dia'));
      const cont = el.querySelector('[data-lista]');
      cont.innerHTML = tabelaHTML(rs, [{ t: 'Dia', v: r => r.dia }, { t: 'Descrição', v: r => `<b>${esc(r.descricao)}</b>` }, { t: 'Categoria', v: r => esc(r.categorias_financeiras ? r.categorias_financeiras.codigo + ' ' + r.categorias_financeiras.nome : '') },
        { t: 'Fornecedor', v: r => esc(r.fornecedores?.nome || '') }, { t: 'Período', v: r => dataBR(r.inicio) + (r.fim ? ' a ' + dataBR(r.fim) : ' em diante') },
        { t: 'Situação', v: r => r.ativo ? '<span class="tag verde">ativa</span>' : '<span class="tag cinza">parada</span>' },
        { t: 'Valor', v: r => `<span class="${r.tipo === 'saida' ? 'neg' : 'pos'}">${R$(r.valor)}</span>`, num: true, total: l => R$(l.filter(r => r.ativo).reduce((s, r) => s + (r.tipo === 'saida' ? -1 : 1) * Number(r.valor), 0)) }],
        { clicavel: true, rodape: true, vazio: 'Nenhuma despesa fixa cadastrada.' });
      cont.querySelectorAll('tbody tr').forEach(tr => tr.onclick = () => editar(rs[tr.dataset.i]));
    } catch (e) { erro(e); }
  };
  el.querySelector('[data-nova]').onclick = () => editar(null);
  el.querySelector('[data-gerar]').onclick = () => {
    const campos = [{ nome: 'ate', rotulo: 'Gerar até', tipo: 'date', padrao: fimMes(addDias(fimMes(), 60)), req: true }];
    abrirModal({ titulo: 'Gerar lançamentos das recorrências', corpo: formulario(campos), botoes: [{ texto: 'Cancelar' }, { texto: 'Gerar', classe: 'primario', acao: async m => {
      const n = await rpc('fn_gerar_recorrencias', { p_ate: lerFormulario(m, campos).ate }); toast(`${n} lançamento(s) criado(s).`, 'ok');
    } }] });
  };
  ctx.vivo(['recorrencias'], carregar);
  await carregar();
}

async function abaCategorias(ctx) {
  const grupos = await q(sb.from('grupos_financeiros').select('*').order('numero'));
  await crud(ctx, { tabela: 'categorias_financeiras', titulo: 'categoria', ordem: 'codigo', select: '*, grupos_financeiros(nome)', busca: ['codigo', 'nome'],
    colunas: [{ t: 'Código', v: c => `<b>${esc(c.codigo)}</b>` }, { t: 'Nome', v: c => esc(c.nome) }, { t: 'Grupo', v: c => esc(c.grupos_financeiros?.nome || '') },
      { t: 'Tipo', v: c => c.tipo }, { t: 'Natureza', v: c => c.natureza }, { t: 'Situação', v: c => c.ativo ? 'ativa' : 'inativa' }],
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
export async function fluxo(ctx) {
  const el = ctx.el;
  el.innerHTML = `<div class="barra"><label>De<input type="date" data-de value="${addDias(hojeISO(), -15)}"></label><label>Até<input type="date" data-ate value="${addDias(hojeISO(), 60)}"></label>
    <label>Agrupar<select data-ag><option value="dia">Por dia</option><option value="semana">Por semana</option><option value="mes">Por mês</option></select></label></div>
    <div class="kpis" data-kpis></div><div class="card"><h2>Saldo projetado</h2><div data-graf></div><p class="suave">Até ontem: realizado. De hoje em diante: previsto (vencidos em aberto entram hoje). Linha vermelha = zero.</p></div><div data-tab></div>`;
  const carregar = async () => {
    try {
      const ds = await rpc('fn_fluxo_caixa', { p_ini: el.querySelector('[data-de]').value, p_fim: el.querySelector('[data-ate]').value });
      const ag = el.querySelector('[data-ag]').value;
      const chave = d => ag === 'dia' ? d.dia : ag === 'mes' ? d.dia.slice(0, 7) : (() => { const x = new Date(d.dia + 'T12:00:00'); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x.toISOString().slice(0, 10); })();
      const grupos = [];
      ds.forEach(d => { const k = chave(d); let g = grupos[grupos.length - 1]; if (!g || g.k !== k) { g = { k, e: 0, s: 0, saldo: 0, prev: d.previsto }; grupos.push(g); } g.e += Number(d.entradas); g.s += Number(d.saidas); g.saldo = Number(d.saldo); g.prev = g.prev && d.previsto; });
      const rot = g => ag === 'mes' ? g.k.slice(5, 7) + '/' + g.k.slice(0, 4) : dataBR(g.k).slice(0, 5);
      const minimo = grupos.reduce((m, g) => g.saldo < m.saldo ? g : m, grupos[0] || { saldo: 0 });
      el.querySelector('[data-kpis]').innerHTML = `<div class="kpi"><small>Entradas no período</small><b class="pos">${R$(grupos.reduce((s, g) => s + g.e, 0))}</b></div>
        <div class="kpi"><small>Saídas no período</small><b class="neg">${R$(grupos.reduce((s, g) => s + g.s, 0))}</b></div>
        <div class="kpi"><small>Saldo final</small><b>${R$(grupos[grupos.length - 1]?.saldo)}</b></div>
        <div class="kpi ${minimo?.saldo < 0 ? 'vermelho' : ''}"><small>Menor saldo</small><b>${R$(minimo?.saldo)}</b><small>${minimo ? rot(minimo) : ''}</small></div>`;
      el.querySelector('[data-graf]').innerHTML = graficoLinha(grupos, { valor: g => g.saldo, rotulo: rot, marcarDe: g => g.prev });
      el.querySelector('[data-tab]').innerHTML = tabelaHTML(grupos.filter(g => g.e || g.s || ag !== 'dia'), [
        { t: 'Período', v: g => rot(g) + (g.prev ? ' <span class="tag azul">previsto</span>' : '') }, { t: 'Entradas', v: g => R$(g.e), num: true },
        { t: 'Saídas', v: g => R$(g.s), num: true }, { t: 'Resultado', v: g => `<span class="${g.e - g.s < 0 ? 'neg' : 'pos'}">${R$(g.e - g.s)}</span>`, num: true },
        { t: 'Saldo', v: g => `<b class="${g.saldo < 0 ? 'neg' : ''}">${R$(g.saldo)}</b>`, num: true }], { vazio: 'Sem movimento.' });
    } catch (e) { erro(e); }
  };
  el.querySelectorAll('input,select').forEach(i => i.onchange = carregar);
  ctx.vivo(['lancamentos', 'contas_bancarias'], carregar);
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

export async function conciliacao(ctx) {
  const el = ctx.el;
  const contas = (await lista('contas_bancarias', { filtro: { ativa: true } })).filter(c => c.tipo !== 'caixa');
  el.innerHTML = `<div class="barra"><label>Conta<select data-conta>${contas.map(c => `<option value="${c.id}">${esc(c.nome)}</option>`).join('')}</select></label>
    <label>De<input type="date" data-de value="${addDias(hojeISO(), -30)}"></label><label>Até<input type="date" data-ate value="${hojeISO()}"></label>
    <label>Mostrar<select data-mostra><option value="pend">Pendentes</option><option value="">Todas</option></select></label><span class="espaco"></span>
    <label class="btn primario" style="cursor:pointer">Importar extrato (OFX)<input type="file" accept=".ofx,.OFX" data-ofx hidden></label>
    <button class="btn verde" data-aceitar>Aceitar todas as sugestões</button></div>
    <div class="kpis" data-kpis></div><div data-lista></div>`;
  let sugestoes = [], linhas = [], lancs = {};
  const carregar = async () => {
    const conta = el.querySelector('[data-conta]').value; if (!conta) { el.querySelector('[data-lista]').innerHTML = '<div class="card vazio">Cadastre uma conta bancária no Financeiro.</div>'; return; }
    const de = el.querySelector('[data-de]').value, ate = el.querySelector('[data-ate]').value;
    try {
      let qb = sb.from('extrato_linhas').select('*, lancamentos(descricao, valor, tipo, vencimento)').eq('conta_bancaria_id', conta).gte('data', de).lte('data', ate).order('data');
      if (el.querySelector('[data-mostra]').value === 'pend') qb = qb.is('lancamento_id', null).eq('ignorada', false);
      [linhas, sugestoes] = await Promise.all([q(qb), rpc('fn_conciliacao_sugestoes', { p_conta: conta, p_ini: de, p_fim: ate })]);
      const ids = sugestoes.map(s => s.lancamento_id);
      lancs = {};
      if (ids.length) (await q(sb.from('lancamentos').select('id, descricao, valor, vencimento, data_pagamento, status').in('id', ids))).forEach(l => lancs[l.id] = l);
      const todas = await q(sb.from('extrato_linhas').select('valor, lancamento_id, ignorada').eq('conta_bancaria_id', conta).gte('data', de).lte('data', ate));
      const saldoSis = await rpc('fn_saldo_conta', { p_conta: conta, p_data: ate });
      el.querySelector('[data-kpis]').innerHTML = `<div class="kpi"><small>Linhas no extrato</small><b>${todas.length}</b></div>
        <div class="kpi verde"><small>Conciliadas</small><b>${todas.filter(t => t.lancamento_id).length}</b></div>
        <div class="kpi ${todas.filter(t => !t.lancamento_id && !t.ignorada).length ? 'laranja' : ''}"><small>Pendentes</small><b>${todas.filter(t => !t.lancamento_id && !t.ignorada).length}</b></div>
        <div class="kpi"><small>Sugestões automáticas</small><b>${sugestoes.length}</b></div><div class="kpi"><small>Saldo no sistema em ${dataBR(ate)}</small><b>${R$(saldoSis)}</b></div>`;
      const cont = el.querySelector('[data-lista]');
      cont.innerHTML = tabelaHTML(linhas, [
        { t: 'Data', v: l => dataBR(l.data) }, { t: 'Histórico do banco', v: l => esc(l.descricao || '') + (l.documento ? ` <small class="suave">${esc(l.documento)}</small>` : '') },
        { t: 'Valor', v: l => `<b class="${l.valor < 0 ? 'neg' : 'pos'}">${R$(l.valor)}</b>`, num: true },
        { t: 'Situação / sugestão', v: l => {
          if (l.lancamento_id) return `<span class="tag verde">conciliada</span> ${esc(l.lancamentos?.descricao || '')}`;
          if (l.ignorada) return '<span class="tag cinza">ignorada</span>';
          const s = sugestoes.find(x => x.linha_id === l.id);
          return s ? `<span class="tag azul">${esc(s.regra)}</span> ${esc(lancs[s.lancamento_id]?.descricao || '')}` : '<span class="tag laranja">sem par</span>';
        } },
        { t: '', v: l => {
          if (l.lancamento_id) return `<button class="btn peq" data-desf="${l.id}">Desfazer</button>`;
          if (l.ignorada) return `<button class="btn peq" data-reat="${l.id}">Reativar</button>`;
          const s = sugestoes.find(x => x.linha_id === l.id);
          return `${s ? `<button class="btn peq verde" data-ok="${l.id}">Aceitar</button>` : ''} <button class="btn peq" data-buscar="${l.id}">Escolher</button> <button class="btn peq" data-criar="${l.id}">Criar lançamento</button> <button class="btn peq fantasma" data-ign="${l.id}">Ignorar</button>`;
        } }], { vazio: 'Nenhuma linha. Importe o extrato OFX do banco.' });
      const linha = id => linhas.find(x => x.id === id);
      const acao = async (fn) => { try { await fn(); } catch (e) { erro(e); } };
      cont.querySelectorAll('[data-ok]').forEach(b => b.onclick = () => acao(async () => { const s = sugestoes.find(x => x.linha_id === b.dataset.ok); await rpc('fn_conciliar', { p_linha: s.linha_id, p_lancamento: s.lancamento_id }); }));
      cont.querySelectorAll('[data-desf]').forEach(b => b.onclick = () => acao(() => rpc('fn_desconciliar', { p_linha: b.dataset.desf })));
      cont.querySelectorAll('[data-ign]').forEach(b => b.onclick = () => acao(() => q(sb.from('extrato_linhas').update({ ignorada: true }).eq('id', b.dataset.ign))));
      cont.querySelectorAll('[data-reat]').forEach(b => b.onclick = () => acao(() => q(sb.from('extrato_linhas').update({ ignorada: false }).eq('id', b.dataset.reat))));
      cont.querySelectorAll('[data-criar]').forEach(b => b.onclick = () => criarDoExtrato(linha(b.dataset.criar)));
      cont.querySelectorAll('[data-buscar]').forEach(b => b.onclick = () => escolherLancamento(linha(b.dataset.buscar)));
    } catch (e) { erro(e); }
  };
  const criarDoExtrato = async (l) => {
    const campos = [{ nome: 'categoria', rotulo: 'Categoria', tipo: 'select', opcoes: await opcCategorias(l.valor > 0 ? 'entrada' : 'saida'), req: true }, { nome: 'descricao', rotulo: 'Descrição', padrao: l.descricao, inteiro: true }];
    abrirModal({ titulo: `Criar lançamento de ${R$(l.valor)} (${dataBR(l.data)})`, corpo: formulario(campos), botoes: [{ texto: 'Cancelar' }, { texto: 'Criar e conciliar', classe: 'primario', acao: async c => {
      const d = lerFormulario(c, campos); await rpc('fn_extrato_criar_lancamento', { p_linha: l.id, p_categoria: d.categoria, p_descricao: d.descricao }); toast('Lançado e conciliado.', 'ok');
    } }] });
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
        { t: 'Valor', v: c => `<b class="${Math.abs(c.valor - Math.abs(l.valor)) < 0.01 ? 'pos' : ''}">${R$(c.valor)}</b>`, num: true }], { clicavel: true, vazio: 'Nenhum lançamento compatível. Use "Criar lançamento".' });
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
      let txt = new TextDecoder('utf-8').decode(buf); if (txt.includes('�')) txt = new TextDecoder('windows-1252').decode(buf);
      const ls = lerOFX(txt);
      if (!ls.length) throw new Error('Não encontrei lançamentos neste arquivo. Confira se é OFX.');
      const conta = el.querySelector('[data-conta]').value;
      const { error, count } = await sb.from('extrato_linhas').upsert(ls.map(l => ({ ...l, conta_bancaria_id: conta })), { onConflict: 'conta_bancaria_id,fitid', ignoreDuplicates: true, count: 'exact' });
      if (error) throw error;
      const datas = ls.map(l => l.data).sort();
      el.querySelector('[data-de]').value = datas[0]; el.querySelector('[data-ate]').value = datas[datas.length - 1];
      toast(`${ls.length} linha(s) lidas${count != null ? ', ' + count + ' nova(s)' : ''}. Linhas repetidas são ignoradas.`, 'ok');
      carregar();
    } catch (e) { erro(e); } finally { ev.target.value = ''; }
  };
  el.querySelector('[data-aceitar]').onclick = async () => {
    if (!sugestoes.length) return toast('Nenhuma sugestão.', '');
    if (!(await confirmar(`Conciliar ${sugestoes.length} linha(s) com as sugestões automáticas?`))) return;
    let ok = 0; for (const s of sugestoes) { try { await rpc('fn_conciliar', { p_linha: s.linha_id, p_lancamento: s.lancamento_id }); ok++; } catch (e) { } }
    toast(`${ok} conciliada(s).`, 'ok');
  };
  el.querySelectorAll('select, input[type=date]').forEach(i => i.onchange = carregar);
  ctx.vivo(['extrato_linhas', 'lancamentos'], carregar);
  await carregar();
}

// ===================== DRE =====================
export async function dre(ctx) {
  const el = ctx.el;
  el.innerHTML = `<div class="barra"><label>De<input type="date" data-de value="${inicioMes()}"></label><label>Até<input type="date" data-ate value="${fimMes()}"></label>
    <button class="btn" data-mes="-1">Mês anterior</button><button class="btn" data-mes="0">Mês atual</button><span class="espaco"></span><button class="btn" onclick="window.print()">Imprimir</button></div><div class="card" data-dre></div>`;
  const carregar = async () => {
    try {
      const d = await rpc('fn_dre', { p_ini: el.querySelector('[data-de]').value, p_fim: el.querySelector('[data-ate]').value });
      const bruta = Number(d.receita_servicos_oficina) + Number(d.receita_estetica) + Number(d.receita_pecas);
      const imposto = Number(d.imposto_lancado) > 0 ? Number(d.imposto_lancado) : Number(d.imposto_estimado);
      const liquida = bruta - Number(d.descontos) - imposto - Number(d.taxas_cartao);
      const lucroBruto = liquida - Number(d.cmv_pecas);
      const porLinha = k => d.linhas.filter(x => x.dre_linha === k);
      const soma = arr => arr.reduce((s, x) => s + Number(x.valor), 0);
      const pess = porLinha('pessoal'), desp = porLinha('despesa'), mkt = porLinha('marketing'), custo = porLinha('custo');
      const operacional = lucroBruto - soma(custo) - soma(pess) - soma(desp) - soma(mkt);
      const fin = porLinha('financeiro'), inv = porLinha('investimento');
      const liquido = operacional - soma(fin);
      const p = v => bruta ? pct(v / bruta * 100) : '—';
      const linha = (t, v, cls = '', nivel = 0) => `<tr class="${cls}"><td style="padding-left:${8 + nivel * 18}px">${t}</td><td class="num">${R$(v)}</td><td class="num suave">${p(v)}</td></tr>`;
      const det = arr => arr.map(x => linha(esc(x.codigo + ' ' + x.nome), -x.valor, 'suave', 2)).join('');
      el.querySelector('[data-dre]').innerHTML = `<table class="dre"><thead><tr><th>DRE gerencial</th><th class="num">Valor</th><th class="num">% receita</th></tr></thead><tbody>
        ${linha('<b>Receita bruta</b>', bruta, 'forte')}
        ${linha('Serviços de oficina', d.receita_servicos_oficina, '', 1)}${linha('Serviços de estética', d.receita_estetica, '', 1)}${linha('Peças e produtos', d.receita_pecas, '', 1)}
        ${linha('(−) Descontos concedidos', -d.descontos, '', 1)}
        ${linha(`(−) Impostos ${Number(d.imposto_lancado) > 0 ? '(lançados)' : '(estimado)'}`, -imposto, '', 1)}
        ${linha('(−) Taxas de cartão', -d.taxas_cartao, '', 1)}
        ${linha('<b>Receita líquida</b>', liquida, 'forte')}
        ${linha('(−) Custo das peças vendidas (CMV)', -d.cmv_pecas, '', 1)}${det(custo)}
        ${linha('<b>Lucro bruto</b>', lucroBruto - soma(custo), 'forte')}
        ${linha('(−) Pessoal', -soma(pess), '', 1)}${det(pess)}
        ${linha('(−) Despesas operacionais', -soma(desp), '', 1)}${det(desp)}
        ${linha('(−) Marketing', -soma(mkt), '', 1)}${det(mkt)}
        ${linha('<b>Resultado operacional</b>', operacional, 'forte')}
        ${linha('(−) Despesas financeiras', -soma(fin), '', 1)}${det(fin)}
        ${linha('<b>Lucro líquido</b>', liquido, 'forte total-grande ' + (liquido < 0 ? 'neg' : 'pos'))}
        ${inv.length ? linha('Investimentos (fora do resultado)', -soma(inv), 'suave') + det(inv) : ''}
      </tbody></table><p class="suave">Receitas pelas ordens concluídas no período; despesas pelo vencimento. Compras de peças para estoque não entram: o custo aparece quando a peça é vendida (CMV).</p>`;
    } catch (e) { erro(e); }
  };
  el.querySelectorAll('input').forEach(i => i.onchange = carregar);
  el.querySelectorAll('[data-mes]').forEach(b => b.onclick = () => {
    let ref = hojeISO(); if (b.dataset.mes === '-1') ref = addDias(inicioMes(), -1);
    el.querySelector('[data-de]').value = inicioMes(ref); el.querySelector('[data-ate]').value = fimMes(ref); carregar();
  });
  ctx.vivo(['lancamentos', 'ordens', 'parametros'], carregar);
  await carregar();
}
