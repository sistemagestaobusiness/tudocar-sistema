import { sb, q, rpc, esc, h, R$, N, dataBR, dataHoraBR, toast, erro, crud, lista, pode, aoVivo, aoFecharModal,
  abrirModal, formulario, lerFormulario, tabelaHTML, tagStatus, TIPO_ORDEM, confirmar, hojeISO, estado } from '../core.js';
import { gerenciarModelos } from './checklist.js';

const SETORES = [{ v: 'oficina', t: 'Oficina' }, { v: 'estetica', t: 'Estética' }, { v: 'autopecas', t: 'Autopeças' }, { v: 'administrativo', t: 'Administrativo' }];

// ===================== CLIENTES E VEICULOS =====================
export async function clientes(ctx) {
  const canais = await lista('mkt_canais', { ordem: 'ordem' });
  await crud(ctx, {
    tabela: 'clientes', titulo: 'cliente', largo: true,
    select: '*, veiculos(placa, modelo)',
    busca: ['nome', 'telefone', 'cpf_cnpj', l => (l.veiculos || []).map(v => v.placa).join(' ')],
    tabelasExtras: ['veiculos'],
    podeApagar: estado.usuario.perfil === 'GESTOR',
    colunas: [
      { t: 'Nome', v: l => `<b>${esc(l.nome)}</b>` },
      { t: 'Telefone', v: l => esc(l.telefone) },
      { t: 'Veículos', v: l => (l.veiculos || []).map(v => `<span class="tag">${esc(v.placa)} ${esc(v.modelo || '')}</span>`).join(' ') },
      { t: 'Origem', v: l => esc(canais.find(c => c.codigo === l.origem_canal)?.nome || '') },
      { t: 'Desde', v: l => dataBR(l.created_at) },
      { t: '', v: l => l.ativo === false ? '<span class="tag cinza">inativo</span>' : '' }
    ],
    filtrosHTML: `<label>Mostrar<select data-filtro="ativo"><option value="1">Ativos</option><option value="">Todos</option><option value="0">Inativos</option></select></label>`,
    filtro: (qb, el) => { const v = el.querySelector('[data-filtro=ativo]').value; return v === '' ? qb : qb.eq('ativo', v === '1'); },
    padroes: { ativo: true },
    campos: [
      { nome: 'ativo', rotulo: 'Ativo (desmarque em vez de apagar: o histórico continua guardado)', tipo: 'check', inteiro: true },
      { nome: 'nome', rotulo: 'Nome', req: true },
      { nome: 'telefone', rotulo: 'Telefone / WhatsApp', tipo: 'tel' },
      { nome: 'cpf_cnpj', rotulo: 'CPF / CNPJ' },
      { nome: 'email', rotulo: 'E-mail', tipo: 'email' },
      { nome: 'origem_canal', rotulo: 'Como conheceu o Centro Automotivo Tudocar', tipo: 'select', opcoes: canais.map(c => ({ v: c.codigo, t: c.nome })) },
      { nome: 'endereco', rotulo: 'Endereço' },
      { nome: 'observacoes', rotulo: 'Observações', tipo: 'textarea' }
    ],
    extra: async (cli) => painelVeiculos(cli)
  });
  // permite buscar por placa
  const busca = ctx.el.querySelector('[data-busca]');
  busca.placeholder = 'Nome, telefone, CPF ou placa';
}

export function painelVeiculos(cli) {
  const box = h(`<div><h2 style="margin-top:8px">Veículos</h2><div data-veic></div>
    <div class="grade g4" style="margin-top:8px">
      <label>Placa<input data-v="placa" style="text-transform:uppercase"></label><label>Marca<input data-v="marca"></label>
      <label>Modelo<input data-v="modelo"></label><label>Ano<input data-v="ano"></label>
      <label>Cor<input data-v="cor"></label><label>KM<input data-v="km" type="number"></label>
      <label>&nbsp;<button class="btn" data-add>+ Adicionar veículo</button></label>
    </div><h2 style="margin-top:14px">Histórico</h2><div data-hist></div></div>`);
  const carregar = async () => {
    const vs = await q(sb.from('veiculos').select('*').eq('cliente_id', cli.id).order('created_at'));
    box.querySelector('[data-veic]').innerHTML = tabelaHTML(vs, [
      { t: 'Placa', v: v => `<b>${esc(v.placa)}</b>` }, { t: 'Veículo', v: v => esc([v.marca, v.modelo, v.ano, v.cor].filter(Boolean).join(' · ')) },
      { t: 'KM', v: v => v.km ? N(v.km) : '', num: true },
      { t: '', v: v => v.ativo === false ? `<span class="tag cinza">não é mais do cliente</span> <button class="btn peq" data-at="${v.id}" data-val="1">Reativar</button>`
        : `<button class="btn peq" data-at="${v.id}" data-val="0" title="Vendeu ou trocou de carro: o histórico do veículo continua guardado">Inativar</button>` }
    ], { vazio: 'Nenhum veículo.' });
    box.querySelectorAll('[data-at]').forEach(b => b.onclick = async () => {
      try { await q(sb.from('veiculos').update({ ativo: b.dataset.val === '1' }).eq('id', b.dataset.at)); } catch (e) { erro(e); }
    });
    if (pode('ordens', 'agenda', 'pdv', 'financeiro')) {
      const os = await q(sb.from('ordens').select('numero, tipo, status, total, data_abertura, veiculos(placa)').eq('cliente_id', cli.id).order('numero', { ascending: false }).limit(30));
      box.querySelector('[data-hist]').innerHTML = tabelaHTML(os, [
        { t: 'Nº', v: o => o.numero }, { t: 'Tipo', v: o => TIPO_ORDEM[o.tipo] }, { t: 'Data', v: o => dataBR(o.data_abertura) },
        { t: 'Veículo', v: o => esc(o.veiculos?.placa || '') }, { t: 'Status', v: o => tagStatus(o.status) }, { t: 'Total', v: o => R$(o.total), num: true }
      ], { vazio: 'Sem atendimentos ainda.' });
    }
  };
  box.querySelector('[data-add]').onclick = async (ev) => {
    ev.preventDefault();
    const g = k => box.querySelector(`[data-v="${k}"]`).value.trim();
    if (!g('placa')) return toast('Informe a placa.', 'erro');
    try {
      await q(sb.from('veiculos').insert({ cliente_id: cli.id, placa: g('placa').toUpperCase(), marca: g('marca') || null, modelo: g('modelo') || null, ano: g('ano') || null, cor: g('cor') || null, km: g('km') ? Number(g('km')) : null }));
      box.querySelectorAll('[data-v]').forEach(i => i.value = '');
    } catch (e) { erro(e); }
  };
  const parar = aoVivo(['veiculos', 'ordens'], carregar);
  aoFecharModal(parar);
  carregar();
  return box;
}

// ===================== PRODUTOS =====================
export async function produtos(ctx) {
  await crud(ctx, {
    tabela: 'produtos', titulo: 'produto', ordem: 'descricao', busca: ['descricao', 'codigo', 'categoria'],
    podeIncluir: pode('produtos', 'estoque'), podeEditar: pode('produtos', 'estoque'), podeApagar: estado.usuario.perfil === 'GESTOR',
    colunas: [
      { t: 'Código', v: l => esc(l.codigo) }, { t: 'Descrição', v: l => `<b>${esc(l.descricao)}</b>` }, { t: 'Categoria', v: l => esc(l.categoria) },
      { t: 'Custo', v: l => R$(l.custo), num: true }, { t: 'Venda', v: l => R$(l.preco_venda), num: true },
      { t: 'Margem', v: l => l.preco_venda > 0 ? Math.round((1 - l.custo / l.preco_venda) * 100) + '%' : '', num: true },
      { t: 'Estoque', v: l => `<span class="${l.estoque <= l.estoque_minimo ? 'neg' : ''}">${N(l.estoque)} ${esc(l.unidade)}</span>`, num: true },
      { t: '', v: l => l.ativo ? '' : '<span class="tag cinza">inativo</span>' }
    ],
    campos: [
      { nome: 'descricao', rotulo: 'Descrição', req: true, inteiro: true },
      { nome: 'codigo', rotulo: 'Código / referência' }, { nome: 'categoria', rotulo: 'Categoria (ex.: filtros, óleos, estética)' },
      { nome: 'unidade', rotulo: 'Unidade', tipo: 'select', vazio: false, opcoes: ['UN', 'L', 'KG', 'M', 'JG', 'CX', 'PC'].map(v => ({ v, t: v })), padrao: 'UN' },
      { nome: 'custo', rotulo: 'Custo (R$)', tipo: 'money', padrao: 0 }, { nome: 'preco_venda', rotulo: 'Preço de venda (R$)', tipo: 'money', padrao: 0 },
      { nome: 'estoque_minimo', rotulo: 'Estoque mínimo', tipo: 'number', padrao: 0 },
      { nome: 'ativo', rotulo: 'Ativo', tipo: 'check', padrao: true }
    ],
    padroes: { ativo: true, unidade: 'UN', custo: 0, preco_venda: 0, estoque_minimo: 0 }
  });
}

// ===================== SERVICOS =====================
export async function servicos(ctx) {
  await crud(ctx, {
    tabela: 'servicos', titulo: 'serviço', ordem: 'descricao', busca: ['descricao'],
    podeApagar: estado.usuario.perfil === 'GESTOR',
    colunas: [
      { t: 'Serviço', v: l => `<b>${esc(l.descricao)}</b>` }, { t: 'Setor', v: l => l.setor === 'estetica' ? 'Estética' : 'Oficina' },
      { t: 'Preço', v: l => R$(l.preco), num: true }, { t: 'Duração', v: l => l.duracao_min ? l.duracao_min + ' min' : '', num: true },
      { t: '', v: l => l.ativo ? '' : '<span class="tag cinza">inativo</span>' }
    ],
    campos: [
      { nome: 'descricao', rotulo: 'Descrição', req: true, inteiro: true },
      { nome: 'setor', rotulo: 'Setor', tipo: 'select', vazio: false, opcoes: [{ v: 'oficina', t: 'Oficina' }, { v: 'estetica', t: 'Estética' }] },
      { nome: 'preco', rotulo: 'Preço (R$)', tipo: 'money', padrao: 0 }, { nome: 'duracao_min', rotulo: 'Duração (minutos)', tipo: 'number' },
      { nome: 'ativo', rotulo: 'Ativo', tipo: 'check' }
    ],
    padroes: { ativo: true, setor: 'oficina', preco: 0 }
  });
  const btn = h('<button class="btn">Modelos de checklist</button>');
  btn.onclick = () => gerenciarModelos();
  ctx.el.querySelector('.barra .espaco').after(btn);
}

// ===================== FORNECEDORES =====================
export async function fornecedores(ctx) {
  await crud(ctx, {
    tabela: 'fornecedores', titulo: 'fornecedor', busca: ['nome', 'cnpj'], podeApagar: estado.usuario.perfil === 'GESTOR',
    colunas: [{ t: 'Nome', v: l => `<b>${esc(l.nome)}</b>` }, { t: 'CNPJ', v: l => esc(l.cnpj) }, { t: 'Telefone', v: l => esc(l.telefone) }, { t: 'E-mail', v: l => esc(l.email) },
      { t: '', v: l => l.ativo === false ? '<span class="tag cinza">inativo</span>' : '' }],
    campos: [{ nome: 'nome', rotulo: 'Nome', req: true }, { nome: 'cnpj', rotulo: 'CNPJ' }, { nome: 'telefone', rotulo: 'Telefone', tipo: 'tel' }, { nome: 'email', rotulo: 'E-mail', tipo: 'email' },
      { nome: 'ativo', rotulo: 'Ativo (desmarque em vez de apagar)', tipo: 'check' }],
    padroes: { ativo: true }
  });
}

// ===================== FUNCIONARIOS =====================
export async function funcionarios(ctx) {
  const veSalario = pode('folha');
  let pagamentos = {};
  const carregarPag = async () => {
    if (!veSalario) return;
    const ps = await q(sb.from('funcionarios_pagamento').select('*'));
    pagamentos = Object.fromEntries(ps.map(p => [p.funcionario_id, p]));
  };
  await carregarPag();
  const camposPag = veSalario ? [
    { nome: 'salario_base', rotulo: 'Salário base (R$)', tipo: 'money' },
    { nome: 'comissao_servico_pct', rotulo: 'Comissão sobre serviços (%)', tipo: 'number' },
    { nome: 'comissao_peca_pct', rotulo: 'Comissão sobre peças (%)', tipo: 'number' },
    { nome: 'cpf', rotulo: 'CPF' }, { nome: 'pix', rotulo: 'Chave Pix' }
  ] : [];
  const c = await crud(ctx, {
    tabela: 'funcionarios', titulo: 'funcionário', tabelasExtras: ['funcionarios_pagamento'],
    podeIncluir: pode('funcionarios', 'folha'), podeEditar: pode('funcionarios', 'folha'), podeApagar: false,
    colunas: [
      { t: 'Nome', v: l => `<b>${esc(l.nome)}</b>` }, { t: 'Cargo', v: l => esc(l.cargo) }, { t: 'Setor', v: l => SETORES.find(s => s.v === l.setor)?.t },
      ...(veSalario ? [
        { t: 'Salário', v: l => R$(pagamentos[l.id]?.salario_base), num: true },
        { t: 'Comissão serv./peça', v: l => pagamentos[l.id] ? `${N(pagamentos[l.id].comissao_servico_pct)}% / ${N(pagamentos[l.id].comissao_peca_pct)}%` : '', num: true }] : []),
      { t: 'Admissão', v: l => dataBR(l.admissao) }, { t: '', v: l => l.ativo ? '<span class="tag verde">ativo</span>' : '<span class="tag cinza">desligado</span>' }
    ],
    campos: (l) => {
      const p = l ? pagamentos[l.id] || {} : {};
      if (l) Object.assign(l, { salario_base: p.salario_base ?? 0, comissao_servico_pct: p.comissao_servico_pct ?? 0, comissao_peca_pct: p.comissao_peca_pct ?? 0, cpf: p.cpf, pix: p.pix });
      return [
        { nome: 'nome', rotulo: 'Nome', req: true }, { nome: 'cargo', rotulo: 'Cargo' },
        { nome: 'setor', rotulo: 'Setor', tipo: 'select', vazio: false, opcoes: SETORES }, { nome: 'telefone', rotulo: 'Telefone', tipo: 'tel' },
        { nome: 'admissao', rotulo: 'Admissão', tipo: 'date' }, { nome: 'ativo', rotulo: 'Ativo (desmarque para desligar)', tipo: 'check' },
        ...camposPag
      ];
    },
    padroes: { ativo: true, setor: 'oficina', salario_base: 0, comissao_servico_pct: 0, comissao_peca_pct: 0 },
    salvar: async (d, linha) => {
      const base = { nome: d.nome, cargo: d.cargo, setor: d.setor, telefone: d.telefone, admissao: d.admissao, ativo: d.ativo };
      const salvo = linha
        ? await q(sb.from('funcionarios').update(base).eq('id', linha.id).select().single())
        : await q(sb.from('funcionarios').insert(base).select().single());
      if (veSalario) {
        await q(sb.from('funcionarios_pagamento').upsert({ funcionario_id: salvo.id, salario_base: d.salario_base || 0,
          comissao_servico_pct: d.comissao_servico_pct || 0, comissao_peca_pct: d.comissao_peca_pct || 0, cpf: d.cpf, pix: d.pix,
          updated_at: new Date().toISOString() }));
      }
      return salvo;
    }
  });
  ctx.vivo(['funcionarios_pagamento'], async () => { await carregarPag(); c.recarregar(); });
}

// ===================== ESTOQUE =====================
export async function estoque(ctx) {
  const el = ctx.el;
  el.innerHTML = `<div class="abas"><button class="aba ativa" data-aba="saldo">Saldo</button><button class="aba" data-aba="mov">Movimentos</button></div>
    <div class="barra"><label style="min-width:260px">Buscar<input type="search" data-busca></label>
      <label class="check"><input type="checkbox" data-baixo> Só abaixo do mínimo</label><span class="espaco"></span>
      ${pode('estoque') ? '<button class="btn primario" data-entrada>+ Entrada (compra)</button><button class="btn" data-ajuste>Ajuste / inventário</button>' : ''}</div>
    <div data-conteudo></div>`;
  let aba = 'saldo', prods = [], movs = [];
  const desenhar = () => {
    const t = el.querySelector('[data-busca]').value.toLowerCase();
    const cont = el.querySelector('[data-conteudo]');
    if (aba === 'saldo') {
      let f = prods.filter(p => p.ativo && (!t || (p.descricao + ' ' + (p.codigo || '')).toLowerCase().includes(t)));
      if (el.querySelector('[data-baixo]').checked) f = f.filter(p => Number(p.estoque) <= Number(p.estoque_minimo));
      cont.innerHTML = tabelaHTML(f, [
        { t: 'Código', v: p => esc(p.codigo) }, { t: 'Produto', v: p => `<b>${esc(p.descricao)}</b>` },
        { t: 'Saldo', v: p => `<b class="${Number(p.estoque) <= Number(p.estoque_minimo) ? 'neg' : ''}">${N(p.estoque)}</b> ${esc(p.unidade)}`, num: true },
        { t: 'Mínimo', v: p => N(p.estoque_minimo), num: true }, { t: 'Custo', v: p => R$(p.custo), num: true },
        { t: 'Valor em estoque', v: p => R$(p.estoque * p.custo), num: true, total: l => R$(l.reduce((s, p) => s + p.estoque * p.custo, 0)) }
      ], { rodape: true });
    } else {
      const f = movs.filter(m => !t || (m.produtos?.descricao || '').toLowerCase().includes(t));
      cont.innerHTML = tabelaHTML(f, [
        { t: 'Data', v: m => dataHoraBR(m.created_at) }, { t: 'Produto', v: m => esc(m.produtos?.descricao) },
        { t: 'Tipo', v: m => `<span class="tag ${m.tipo === 'entrada' ? 'verde' : m.tipo === 'saida' ? 'laranja' : 'azul'}">${m.tipo}</span>` },
        { t: 'Qtd', v: m => N(m.quantidade), num: true }, { t: 'Custo un.', v: m => m.custo_unit != null ? R$(m.custo_unit) : '', num: true },
        { t: 'Origem', v: m => esc(m.observacao || m.fornecedores?.nome || '') }
      ]);
    }
  };
  const carregar = async () => {
    try {
      prods = await q(sb.from('produtos').select('*').order('descricao'));
      if (aba === 'mov') movs = await q(sb.from('estoque_movimentos').select('*, produtos(descricao), fornecedores(nome)').order('created_at', { ascending: false }).limit(500));
      desenhar();
    } catch (e) { erro(e); }
  };
  el.querySelectorAll('[data-aba]').forEach(b => b.onclick = () => { aba = b.dataset.aba; el.querySelectorAll('.aba').forEach(x => x.classList.toggle('ativa', x === b)); carregar(); });
  el.querySelector('[data-busca]').oninput = desenhar;
  el.querySelector('[data-baixo]').onchange = desenhar;
  const opcoesProd = () => prods.filter(p => p.ativo).map(p => ({ v: p.id, t: `${p.descricao}${p.codigo ? ' (' + p.codigo + ')' : ''} · saldo ${N(p.estoque)}` }));
  const be = el.querySelector('[data-entrada]');
  if (be) be.onclick = async () => {
    const forn = await lista('fornecedores');
    const contas = pode('financeiro') ? await lista('contas_bancarias', { filtro: { ativa: true } }) : [];
    const campos = [
      { nome: 'produto_id', rotulo: 'Produto', tipo: 'select', opcoes: opcoesProd(), req: true, inteiro: true },
      { nome: 'quantidade', rotulo: 'Quantidade', tipo: 'number', req: true }, { nome: 'custo_unit', rotulo: 'Custo unitário (R$)', tipo: 'money', req: true },
      { nome: 'fornecedor_id', rotulo: 'Fornecedor', tipo: 'select', opcoes: forn.map(f => ({ v: f.id, t: f.nome })) },
      { nome: 'observacao', rotulo: 'Nota fiscal / observação' },
      ...(pode('financeiro') ? [
        { nome: 'gerar_conta', rotulo: 'Gerar conta a pagar (3.01 Compra de peças)', tipo: 'check', inteiro: true },
        { nome: 'vencimento', rotulo: 'Vencimento', tipo: 'date', padrao: hojeISO() },
        { nome: 'conta_bancaria_id', rotulo: 'Pago agora pela conta (deixe vazio se for pagar depois)', tipo: 'select', opcoes: contas.map(c => ({ v: c.id, t: c.nome })) }] : [])
    ];
    abrirModal({ titulo: 'Entrada de mercadoria', corpo: formulario(campos, { gerar_conta: true, vencimento: hojeISO() }), botoes: [{ texto: 'Cancelar' }, { texto: 'Lançar entrada', classe: 'primario', acao: async c => {
      const d = lerFormulario(c, campos);
      await q(sb.from('estoque_movimentos').insert({ produto_id: d.produto_id, tipo: 'entrada', quantidade: d.quantidade, custo_unit: d.custo_unit, fornecedor_id: d.fornecedor_id, observacao: d.observacao }));
      if (d.gerar_conta) {
        const cat = (await lista('categorias_financeiras', { ordem: 'codigo' })).find(x => x.codigo === '3.01');
        const prod = prods.find(p => p.id === d.produto_id);
        await q(sb.from('lancamentos').insert({ tipo: 'saida', descricao: `Compra ${prod?.descricao || ''}${d.observacao ? ' - ' + d.observacao : ''}`, categoria_id: cat.id,
          valor: Math.round(d.quantidade * d.custo_unit * 100) / 100, vencimento: d.vencimento || hojeISO(), fornecedor_id: d.fornecedor_id,
          conta_bancaria_id: d.conta_bancaria_id, data_pagamento: d.conta_bancaria_id ? hojeISO() : null, documento: d.observacao }));
      }
      toast('Entrada lançada.', 'ok');
    } }] });
  };
  const ba = el.querySelector('[data-ajuste]');
  if (ba) ba.onclick = () => {
    const campos = [
      { nome: 'produto_id', rotulo: 'Produto', tipo: 'select', opcoes: opcoesProd(), req: true, inteiro: true },
      { nome: 'contado', rotulo: 'Quantidade contada (saldo real)', tipo: 'number', req: true },
      { nome: 'observacao', rotulo: 'Motivo (inventário, perda, avaria...)', req: true }
    ];
    abrirModal({ titulo: 'Ajuste de estoque', corpo: formulario(campos), botoes: [{ texto: 'Cancelar' }, { texto: 'Ajustar', classe: 'primario', acao: async c => {
      const d = lerFormulario(c, campos);
      const p = prods.find(x => x.id === d.produto_id);
      const delta = Math.round((d.contado - Number(p.estoque)) * 1000) / 1000;
      if (!delta) { toast('O saldo já está igual.'); return; }
      await q(sb.from('estoque_movimentos').insert({ produto_id: d.produto_id, tipo: 'ajuste', quantidade: delta, observacao: 'Ajuste: ' + d.observacao }));
      toast(`Ajustado (${delta > 0 ? '+' : ''}${N(delta)}).`, 'ok');
    } }] });
  };
  ctx.vivo(['produtos', 'estoque_movimentos'], carregar);
  await carregar();
}
