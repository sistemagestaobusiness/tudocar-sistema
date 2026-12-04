import { sb, q, rpc, esc, h, dataHoraBR, toast, erro, lista, estado, abrirModal, formulario, lerFormulario, tabelaHTML, confirmar, criarCtx } from '../core.js';

const ehGestor = () => estado.usuario?.perfil === 'GESTOR';

// ===================== USUARIOS E PERFIS =====================
export async function usuarios(ctx) {
  const el = ctx.el;
  el.innerHTML = `<div class="abas"><button class="aba ativa" data-aba="u">Usuários</button><button class="aba" data-aba="p">Telas de cada perfil</button></div><div data-cont></div>`;
  let sub = null;
  const abrir = async a => {
    el.querySelectorAll('[data-aba]').forEach(x => x.classList.toggle('ativa', x.dataset.aba === a));
    if (sub) sub.destruir(); sub = criarCtx(el.querySelector('[data-cont]'));
    await (a === 'u' ? abaUsuarios(sub) : abaPerfis(sub));
  };
  ctx.aoSair(() => sub && sub.destruir());
  el.querySelectorAll('[data-aba]').forEach(b => b.onclick = () => abrir(b.dataset.aba));
  await abrir('u');
}

async function abaUsuarios(ctx) {
  const el = ctx.el;
  const carregar = async () => {
    try {
      const [us, sess] = await Promise.all([q(sb.from('usuarios').select('*, perfis(nome), funcionarios(nome)').order('nome')), q(sb.from('sessao_unica').select('user_id, ultimo_em, ip'))]);
      const online = Object.fromEntries(sess.map(s => [s.user_id, s]));
      el.innerHTML = `<div class="card aviso"><b>Como criar um usuário novo:</b> no Supabase, menu <i>Authentication → Users → Add user → Create new user</i>, informe o e-mail e uma senha provisória e marque <i>Auto Confirm User</i>.
        Ele aparece aqui como <b>aguardando liberação</b>: clique nele, escolha o perfil e marque <i>Ativo</i>. A pessoa troca a senha em "Esqueci a senha" na tela de entrada.</div>` +
        tabelaHTML(us, [{ t: 'Nome', v: u => `<b>${esc(u.nome || '(sem nome)')}</b>` }, { t: 'E-mail', v: u => esc(u.email) }, { t: 'Perfil', v: u => esc(u.perfis?.nome || u.perfil) },
          { t: 'Funcionário', v: u => esc(u.funcionarios?.nome || '') }, { t: 'Situação', v: u => u.ativo ? '<span class="tag verde">ativo</span>' : '<span class="tag laranja">aguardando liberação</span>' },
          { t: 'Conectado', v: u => online[u.id] && (Date.now() - new Date(online[u.id].ultimo_em)) < 5 * 60000 ? `<span class="tag verde">agora</span>` : online[u.id] ? 'último sinal ' + dataHoraBR(online[u.id].ultimo_em) : '' }],
        { clicavel: ehGestor(), vazio: 'Nenhum usuário.' });
      if (ehGestor()) el.querySelectorAll('tbody tr').forEach(tr => tr.onclick = () => editar(us[tr.dataset.i]));
    } catch (e) { erro(e); }
  };
  const editar = async (u) => {
    const [perfis, funcs, telas, extras] = await Promise.all([q(sb.from('perfis').select('*').eq('ativo', true).order('nome')), lista('funcionarios'),
      q(sb.from('telas').select('*').order('ordem')), q(sb.from('usuario_telas_extra').select('tela').eq('usuario_id', u.id))]);
    const campos = [{ nome: 'nome', rotulo: 'Nome', req: true }, { nome: 'perfil', rotulo: 'Perfil', tipo: 'select', req: true, vazio: false, opcoes: perfis.map(p => ({ v: p.codigo, t: p.nome + (p.restrito ? ' (só na loja e no horário)' : '') })) },
      { nome: 'funcionario_id', rotulo: 'É o funcionário', tipo: 'select', opcoes: funcs.map(f => ({ v: f.id, t: f.nome })) }, { nome: 'ativo', rotulo: 'Ativo (pode entrar)', tipo: 'check' }];
    const ext = new Set(extras.map(x => x.tela));
    const corpo = h('<div></div>'); corpo.appendChild(formulario(campos, u));
    if (u.id !== estado.user.id) corpo.appendChild(h(`<div style="margin-top:12px"><b>Telas extras só para esta pessoa</b> <small class="suave">(além das do perfil)</small>
      <div class="grade g3" style="margin-top:6px">${telas.map(t => `<label class="check"><input type="checkbox" data-extra="${t.codigo}" ${ext.has(t.codigo) ? 'checked' : ''}> ${esc(t.nome)}</label>`).join('')}</div></div>`));
    abrirModal({ titulo: 'Usuário ' + u.email, corpo, largo: true, botoes: [{ texto: 'Cancelar' }, { texto: 'Salvar', classe: 'primario', acao: async c => {
      const d = lerFormulario(c, campos);
      await rpc('fn_usuario_salvar', { p_id: u.id, p_nome: d.nome, p_perfil: d.perfil, p_ativo: d.ativo, p_funcionario: d.funcionario_id });
      if (u.id !== estado.user.id) {
        const marcadas = [...c.querySelectorAll('[data-extra]')].filter(i => i.checked).map(i => i.dataset.extra);
        const tirar = [...ext].filter(t => !marcadas.includes(t)), por = [...marcadas].filter(t => !ext.has(t));
        if (tirar.length) await q(sb.from('usuario_telas_extra').delete().eq('usuario_id', u.id).in('tela', tirar));
        if (por.length) await q(sb.from('usuario_telas_extra').insert(por.map(t => ({ usuario_id: u.id, tela: t, concedido_por: estado.usuario.email }))));
      }
      toast('Salvo. A pessoa vê a mudança na hora.', 'ok');
    } }] });
  };
  ctx.vivo(['usuarios', 'sessao_unica', 'perfis', 'usuario_telas_extra'], carregar);
  await carregar();
}

async function abaPerfis(ctx) {
  const el = ctx.el;
  const carregar = async () => {
    try {
      const [perfis, telas, pt] = await Promise.all([q(sb.from('perfis').select('*').order('nome')), q(sb.from('telas').select('*').order('ordem')), q(sb.from('perfil_telas').select('*'))]);
      const tem = new Set(pt.map(x => x.perfil + '|' + x.tela));
      el.innerHTML = `<p class="suave">Marque as telas que cada perfil enxerga. ${ehGestor() ? 'A mudança vale na hora para quem estiver conectado.' : 'Somente o gestor altera.'} O Gestor vê tudo.</p>
        <div class="tabela-wrap"><table><thead><tr><th>Tela</th>${perfis.map(p => `<th style="text-align:center">${esc(p.nome)}${p.restrito ? '<br><small class="suave">restrito</small>' : ''}</th>`).join('')}</tr></thead><tbody>
        ${telas.map(t => `<tr><td>${esc(t.nome)} <small class="suave">${esc(t.grupo)}</small></td>${perfis.map(p => `<td style="text-align:center">${p.todas_telas ? '✔' : `<input type="checkbox" data-p="${p.codigo}" data-t="${t.codigo}" ${tem.has(p.codigo + '|' + t.codigo) ? 'checked' : ''} ${ehGestor() ? '' : 'disabled'}>`}</td>`).join('')}</tr>`).join('')}
        </tbody></table></div>
        ${ehGestor() ? `<h2 style="margin-top:16px">Restrições dos perfis</h2>${tabelaHTML(perfis.filter(p => !p.todas_telas), [{ t: 'Perfil', v: p => esc(p.nome) },
          { t: 'Só entra na internet da loja e no horário', v: p => `<input type="checkbox" data-restr="${p.codigo}" ${p.restrito ? 'checked' : ''}>` },
          { t: 'Tela inicial', v: p => `<select data-ini="${p.codigo}">${telas.map(t => `<option value="${t.codigo}" ${t.codigo === p.pagina_inicial ? 'selected' : ''}>${esc(t.nome)}</option>`).join('')}</select>` }])}` : ''}`;
      el.querySelectorAll('[data-p]').forEach(i => i.onchange = async () => {
        try {
          if (i.checked) await q(sb.from('perfil_telas').insert({ perfil: i.dataset.p, tela: i.dataset.t }));
          else await q(sb.from('perfil_telas').delete().eq('perfil', i.dataset.p).eq('tela', i.dataset.t));
        } catch (e) { erro(e); i.checked = !i.checked; }
      });
      el.querySelectorAll('[data-restr]').forEach(i => i.onchange = async () => { try { await q(sb.from('perfis').update({ restrito: i.checked }).eq('codigo', i.dataset.restr)); } catch (e) { erro(e); } });
      el.querySelectorAll('[data-ini]').forEach(s => s.onchange = async () => { try { await q(sb.from('perfis').update({ pagina_inicial: s.value }).eq('codigo', s.dataset.ini)); } catch (e) { erro(e); } });
    } catch (e) { erro(e); }
  };
  ctx.vivo(['perfis', 'perfil_telas'], carregar);
  await carregar();
}

// ===================== SEGURANCA =====================
const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
export async function seguranca(ctx) {
  const el = ctx.el;
  const carregar = async () => {
    try {
      const [cfg, hor, redes, sess, logs, meuIp] = await Promise.all([q(sb.from('seguranca_config').select('*')), q(sb.from('horario_funcionamento').select('*').order('dia_semana')),
        q(sb.from('loja_redes').select('*').order('cadastrado_em')), q(sb.from('sessao_unica').select('*').order('ultimo_em', { ascending: false })),
        q(sb.from('acessos_log').select('*').order('em', { ascending: false }).limit(150)), rpc('fn_meu_ip')]);
      const c = Object.fromEntries(cfg.map(x => [x.chave, x.valor]));
      const g = ehGestor() ? '' : 'disabled';
      const sel = (k, opts) => `<select data-cfg="${k}" ${g}>${opts.map(([v, t]) => `<option value="${v}" ${c[k] === v ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
      const modo = [['BLOQUEAR', 'Bloquear'], ['REGISTRAR', 'Só registrar']];
      const naLoja = redes.some(r => r.ip === meuIp);
      el.innerHTML = `
      <div class="grade g2">
        <div class="card"><h2>Regras para perfis restritos</h2><p class="suave">Atendente, Caixa e Mecânico. Gestor, Financeiro e Gerente entram de qualquer lugar.</p>
          <div class="grade g2">
            <label>Fora da internet da loja${sel('rede_loja_modo', modo)}</label><label>Fora do horário${sel('horario_loja_modo', modo)}</label>
            <label>Pelo celular${sel('celular_modo', modo)}</label><label>Tolerância de horário (min)<input type="number" data-cfg="horario_folga_min" value="${esc(c.horario_folga_min)}" ${g}></label>
            <label>Sair sozinho após (min sem uso)<input type="number" data-cfg="sessao_inativa_min" value="${esc(c.sessao_inativa_min)}" ${g}></label>
            <label>Código do app autenticador (2 fatores)${sel('mfa_exigir_para', [['NINGUEM', 'Ninguém'], ['GESTOR_FINANCEIRO', 'Gestor e Financeiro'], ['TODOS', 'Todos']])}</label>
          </div><p class="suave">Cada usuário só fica aberto em um computador por vez.</p></div>
        <div class="card"><h2>Internet da loja</h2>
          <p>Sua internet agora: <b>${esc(meuIp || 'não identificada')}</b> ${naLoja ? '<span class="tag verde">cadastrada</span>' : '<span class="tag laranja">não cadastrada</span>'}</p>
          ${ehGestor() && !naLoja ? '<p><button class="btn primario" data-rede>Estou na loja: cadastrar esta internet</button></p>' : ''}
          ${tabelaHTML(redes, [{ t: 'Endereço', v: r => esc(r.ip) }, { t: 'Descrição', v: r => esc(r.descricao || '') }, { t: 'Cadastrado', v: r => esc(r.cadastrado_por || '') + ' ' + dataHoraBR(r.cadastrado_em) },
            { t: '', v: r => ehGestor() ? `<button class="btn peq perigo" data-del-rede="${r.id}">Remover</button>` : '' }], { vazio: 'Nenhuma internet cadastrada: os perfis restritos não conseguem entrar até o gestor cadastrar de dentro da loja.' })}
          <p class="suave">Se a internet da loja mudar de endereço (comum em planos residenciais), os restritos ficam bloqueados até cadastrar o novo.</p></div>
      </div>
      <div class="grade g2">
        <div class="card"><h2>Horário de funcionamento</h2><div class="tabela-wrap"><table><thead><tr><th>Dia</th><th>Abre?</th><th>Abre</th><th>Fecha</th></tr></thead><tbody>
          ${hor.map(x => `<tr><td>${DIAS[x.dia_semana]}</td><td><input type="checkbox" data-h="${x.dia_semana}" data-k="aberta" ${x.aberta ? 'checked' : ''} ${g}></td>
            <td><input type="time" data-h="${x.dia_semana}" data-k="abre" value="${x.abre.slice(0, 5)}" ${g}></td><td><input type="time" data-h="${x.dia_semana}" data-k="fecha" value="${x.fecha.slice(0, 5)}" ${g}></td></tr>`).join('')}
          </tbody></table></div></div>
        <div class="card"><h2>Quem está conectado</h2>${tabelaHTML(sess, [{ t: 'Usuário', v: s => esc(s.email) }, { t: 'Desde', v: s => dataHoraBR(s.desde) }, { t: 'Último sinal', v: s => dataHoraBR(s.ultimo_em) },
          { t: 'Internet', v: s => esc(s.ip || '') }, { t: '', v: s => ehGestor() && s.user_id !== estado.user.id ? `<button class="btn peq perigo" data-derrubar="${s.user_id}">Desconectar</button>` : '' }], { vazio: 'Ninguém.' })}</div>
      </div>
      <div class="card"><h2>Registro de acessos</h2>${tabelaHTML(logs, [{ t: 'Quando', v: l => dataHoraBR(l.em) }, { t: 'Usuário', v: l => esc(l.email || '') }, { t: 'Perfil', v: l => esc(l.perfil || '') },
        { t: 'Resultado', v: l => `<span class="tag ${l.resultado === 'OK' ? 'verde' : l.resultado === 'BLOQUEADO' ? 'vermelho' : 'amarelo'}">${esc(l.resultado)}</span>` },
        { t: 'Motivo', v: l => esc(l.motivo || '') }, { t: 'Internet', v: l => esc(l.ip || '') }, { t: 'Aparelho', v: l => `<small>${esc((l.user_agent || '').slice(0, 60))}</small>` }], { vazio: 'Sem registros.' })}</div>`;
      el.querySelectorAll('[data-cfg]').forEach(i => i.onchange = async () => {
        try { await rpc('fn_seguranca_config', { p_chave: i.dataset.cfg, p_valor: String(i.value) }); toast('Configuração salva.', 'ok'); } catch (e) { erro(e); carregar(); }
      });
      el.querySelectorAll('[data-h]').forEach(i => i.onchange = async () => {
        try { await q(sb.from('horario_funcionamento').update({ [i.dataset.k]: i.type === 'checkbox' ? i.checked : i.value }).eq('dia_semana', Number(i.dataset.h))); toast('Horário salvo.', 'ok'); } catch (e) { erro(e); carregar(); }
      });
      const br = el.querySelector('[data-rede]');
      if (br) br.onclick = async () => {
        const desc = prompt('Nome desta internet (ex.: Loja - Wi-Fi):', 'Loja'); if (desc === null) return;
        try { const ip = await rpc('fn_loja_rede_salvar', { p_descricao: desc || 'Loja' }); toast('Internet ' + ip + ' cadastrada.', 'ok'); } catch (e) { erro(e); }
      };
      el.querySelectorAll('[data-del-rede]').forEach(b => b.onclick = async () => {
        if (!(await confirmar('Remover esta internet? Perfis restritos conectados por ela serão bloqueados.'))) return;
        try { await q(sb.from('loja_redes').delete().eq('id', b.dataset.delRede)); } catch (e) { erro(e); }
      });
      el.querySelectorAll('[data-derrubar]').forEach(b => b.onclick = async () => {
        if (!(await confirmar('Desconectar este usuário agora?'))) return;
        try { await q(sb.from('sessao_unica').delete().eq('user_id', b.dataset.derrubar)); toast('Desconectado.', 'ok'); } catch (e) { erro(e); }
      });
    } catch (e) { erro(e); }
  };
  ctx.vivo(['seguranca_config', 'horario_funcionamento', 'loja_redes', 'sessao_unica', 'acessos_log'], carregar);
  await carregar();
}

// ===================== AUDITORIA =====================
const NOMES_TAB = { ordens: 'Ordens', ordem_itens: 'Itens de OS', ordem_pagamentos: 'Pagamentos de OS', lancamentos: 'Financeiro', clientes: 'Clientes', produtos: 'Produtos', servicos: 'Serviços',
  funcionarios: 'Funcionários', funcionarios_pagamento: 'Salários', folha_lancamentos: 'Lançamentos de folha', folhas: 'Folhas', usuarios: 'Usuários', perfil_telas: 'Permissões', caixas: 'Caixas', estoque_movimentos: 'Estoque' };
export async function auditoria(ctx) {
  const el = ctx.el;
  el.innerHTML = `<div class="barra"><label>Tabela<select data-tab><option value="">Todas</option>${Object.entries(NOMES_TAB).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
    <label>Operação<select data-op><option value="">Todas</option><option value="INSERT">Inclusão</option><option value="UPDATE">Alteração</option><option value="DELETE">Exclusão</option></select></label>
    <label>Usuário<input data-us placeholder="e-mail"></label><label>De<input type="date" data-de></label><label>Até<input type="date" data-ate></label></div><div data-lista></div>`;
  let linhas = [];
  const carregar = async () => {
    try {
      let qb = sb.from('auditoria').select('*').order('em', { ascending: false }).limit(300);
      const g = s => el.querySelector(s).value;
      if (g('[data-tab]')) qb = qb.eq('tabela', g('[data-tab]'));
      if (g('[data-op]')) qb = qb.eq('operacao', g('[data-op]'));
      if (g('[data-us]')) qb = qb.ilike('usuario', '%' + g('[data-us]') + '%');
      if (g('[data-de]')) qb = qb.gte('em', g('[data-de]'));
      if (g('[data-ate]')) qb = qb.lte('em', g('[data-ate]') + 'T23:59:59');
      linhas = await q(qb);
      const cont = el.querySelector('[data-lista]');
      cont.innerHTML = tabelaHTML(linhas, [{ t: 'Quando', v: a => dataHoraBR(a.em) }, { t: 'Usuário', v: a => esc(a.usuario || 'sistema') }, { t: 'Tabela', v: a => esc(NOMES_TAB[a.tabela] || a.tabela) },
        { t: 'Operação', v: a => ({ INSERT: '<span class="tag verde">inclusão</span>', UPDATE: '<span class="tag azul">alteração</span>', DELETE: '<span class="tag vermelho">exclusão</span>' })[a.operacao] || a.operacao },
        { t: 'O que mudou', v: a => esc(resumo(a)).slice(0, 160) }], { clicavel: true, vazio: 'Nada registrado.' });
      cont.querySelectorAll('tbody tr').forEach(tr => tr.onclick = () => detalhe(linhas[tr.dataset.i]));
    } catch (e) { erro(e); }
  };
  el.querySelectorAll('select,input').forEach(i => i.onchange = carregar);
  // auditoria nao entra no tempo real (volume); recarrega quando as tabelas principais mudam
  ctx.vivo(Object.keys(NOMES_TAB), carregar);
  await carregar();
}
function difs(a) {
  if (a.operacao !== 'UPDATE' || !a.antes || !a.depois) return [];
  return Object.keys(a.depois).filter(k => JSON.stringify(a.antes[k]) !== JSON.stringify(a.depois[k]) && !['atualizado_em', 'updated_at'].includes(k)).map(k => [k, a.antes[k], a.depois[k]]);
}
function resumo(a) {
  if (a.operacao === 'UPDATE') return difs(a).map(([k, x, y]) => `${k}: ${x ?? '—'} → ${y ?? '—'}`).join('; ');
  const r = a.depois || a.antes || {};
  return r.descricao || r.nome || r.numero || r.email || a.registro || '';
}
function detalhe(a) {
  const d = difs(a);
  abrirModal({ titulo: `${a.operacao} em ${NOMES_TAB[a.tabela] || a.tabela} · ${dataHoraBR(a.em)}`, largo: true, corpo:
    `<p>Por <b>${esc(a.usuario || 'sistema')}</b> · registro ${esc(a.registro || '')}</p>` + (d.length
      ? tabelaHTML(d, [{ t: 'Campo', v: x => esc(x[0]) }, { t: 'Antes', v: x => esc(JSON.stringify(x[1])) }, { t: 'Depois', v: x => esc(JSON.stringify(x[2])) }])
      : `<pre style="white-space:pre-wrap;font-size:12px">${esc(JSON.stringify(a.depois || a.antes, null, 2))}</pre>`), botoes: [{ texto: 'Fechar' }] });
}
