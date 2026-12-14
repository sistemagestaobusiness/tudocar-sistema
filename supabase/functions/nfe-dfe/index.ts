// Edge Function nfe-dfe · Centro Automotivo Tudocar
// Consulta as NF-e recebidas pelo CNPJ da empresa (Distribuição DF-e do Ambiente Nacional), dá a Ciência da Operação
// quando o usuário pede e guarda tudo nas tabelas nfe_*. NÃO emite nota.
//
// Ações (POST JSON {acao, ...}):
//   status               → mostra o certificado instalado e testa a conexão (não consulta documentos)
//   instalar_certificado → {pfx (base64), senha, uf}  só gestor; grava no Vault
//   consultar            → busca documentos novos a partir do último NSU (respeita o limite de 1 por hora)
//   manifestar           → {chave} Ciência da Operação (libera o XML completo)
//   baixar_xml           → {chave} pede o XML completo de uma nota já com ciência
//   importar_xml         → {xml} grava uma NF-e autorizada enviada à mão (não fala com a SEFAZ, não usa o PC da loja)
// Chamada pelo agendamento (pg_cron) com o cabeçalho x-cron-token (gerado no Vault; ninguém digita).
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { abrirPfx, ErroAmigavel, eventoCienciaAssinado, type Certificado } from './cert.ts';
import { gunzipBase64, lerDocumento, lerRetornoDist, lerRetornoEvento, lerXmlManual } from './xml.ts';
import { ACTION_DIST, ACTION_EVENTO, envelopeDist, envelopeEvento, exigirPcLigado, postSoap, testarConexao, URL_DIST, URL_EVENTO, usarBanco } from './sefaz.ts';

const URL = Deno.env.get('SUPABASE_URL')!;
const segredos = (() => { try { return JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}'); } catch { return {}; } })();
const publicas = (() => { try { return JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') || '{}'); } catch { return {}; } })();
const CHAVE_SERVICO = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || segredos.default;
const CHAVE_PUBLICA = Deno.env.get('SUPABASE_ANON_KEY') || publicas.default || Deno.env.get('SUPABASE_PUBLISHABLE_KEY');
const ORIGENS = ['https://tudocar.pages.dev', 'http://localhost:5500', 'http://127.0.0.1:5500', 'http://localhost:5502', 'http://127.0.0.1:5502'];
const MAX_CORPO = 3_000_000; // tamanho máximo do pedido (XML de nota grande; o A1 tem limite próprio de 200 KB)
const MAX_XML = 2_500_000;   // XML de NF-e enviado à mão
const MAX_PAGINAS = 2;       // cada página traz até 50 documentos; o resto vem na próxima rodada (sem espera)
const ESPERA_MIN = 61;       // minutos de espera quando não há documento novo (regra da SEFAZ: 1 hora)

const admin = createClient(URL, CHAVE_SERVICO, { auth: { persistSession: false } });
usarBanco(admin);

function cors(req: Request) {
  const o = req.headers.get('origin') || '';
  const permitido = ORIGENS.includes(o);   // só as origens listadas (sem curinga de subdomínio)
  return {
    'Access-Control-Allow-Origin': permitido ? o : ORIGENS[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}
const json = (req: Request, corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...cors(req), 'Content-Type': 'application/json; charset=utf-8' } });

async function rpc<T = any>(cli: SupabaseClient, fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await cli.rpc(fn, args);
  if (error) { console.error('rpc', fn, error.message); throw new ErroAmigavel('Falha ao gravar no sistema. Tente de novo.'); }
  return data as T;
}

// Quem está chamando: agendamento (token do Vault) ou usuário logado com permissão na tela
async function identificar(req: Request, acao: string): Promise<{ origem: string; usuario: string }> {
  const token = req.headers.get('x-cron-token');
  if (token) {
    if (acao === 'consultar' && await rpc<boolean>(admin, 'fn_nfe_srv_cron_ok', { p_token: token })) return { origem: 'automatica', usuario: 'agendamento' };
    throw new Response('Não autorizado', { status: 401 });
  }
  const auth = req.headers.get('authorization') || '';
  if (!auth.startsWith('Bearer ')) throw new Response('Entre no sistema.', { status: 401 });
  const usuario = createClient(URL, CHAVE_PUBLICA, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: u } = await usuario.auth.getUser(auth.slice(7));
  if (!u?.user) throw new Response('Sessão expirada. Entre novamente.', { status: 401 });
  const pode = await rpc<boolean>(usuario, 'fn_nfe_pode', { p_acao: acao === 'instalar_certificado' ? 'certificado' : acao });
  if (!pode) throw new Response(acao === 'instalar_certificado' ? 'Só o gestor instala o certificado.' : 'Sem permissão.', { status: 403 });
  return { origem: 'manual', usuario: (u.user.email || u.user.id).toLowerCase() };
}

async function certificadoInstalado(): Promise<{ cert: Certificado; config: any }> {
  const r = await rpc<any>(admin, 'fn_nfe_srv_certificado');
  // alternativa: certificado como secret da Edge Function (NFE_PFX_BASE64 / NFE_PFX_SENHA)
  const pfx = r?.pfx || Deno.env.get('NFE_PFX_BASE64');
  const senha = r?.pfx ? r?.senha : Deno.env.get('NFE_PFX_SENHA');
  if (!pfx || senha == null) throw new ErroAmigavel('Certificado ainda não instalado.');
  const cert = abrirPfx(pfx, senha);
  if (new Date(cert.validade) < new Date()) throw new ErroAmigavel(`Certificado vencido em ${cert.validade.slice(0, 10)}. Instale o novo.`);
  return { cert, config: r.config };
}

async function gravarDocumentos(docs: { nsu: string; schema: string; b64: string }[]) {
  let n = 0;
  for (const d of docs) {
    const xml = await gunzipBase64(d.b64);
    const doc = lerDocumento(d.schema, xml);
    if (!doc) continue;
    await rpc(admin, 'fn_nfe_srv_documento', { p_tipo: doc.tipo, p_nsu: d.nsu, p_d: doc.dados, p_xml: doc.tipo === 'resNFe' || doc.tipo === 'procNFe' ? xml : null });
    n++;
  }
  return n;
}

// ===================== ações =====================
async function consultar(origem: string, usuario: string) {
  await exigirPcLigado();   // PC desligado: não reserva a vez nem gasta a hora da SEFAZ
  const res = await rpc<any>(admin, 'fn_nfe_srv_reservar', { p_origem: origem });
  if (!res.ok) return { ok: false, motivo: res.motivo, proxima: res.proxima };
  const cfg = res.config;
  let ult = cfg.ult_nsu as string, max = cfg.max_nsu as string | null, cstat: string | null = null, motivo = '', docs = 0, espera = ESPERA_MIN;
  try {
    const { cert } = await certificadoInstalado();
    for (let pag = 0; pag < MAX_PAGINAS; pag++) {
      const r = await postSoap(URL_DIST[cfg.ambiente as 1 | 2], envelopeDist({ tpAmb: cfg.ambiente, uf: cfg.uf, cnpj: cfg.cnpj, ultNSU: ult }), ACTION_DIST, cert);
      if (r.status !== 200) { console.error('SEFAZ HTTP', r.status, r.corpo.slice(0, 300)); cstat = 'HTTP ' + r.status; motivo = 'SEFAZ respondeu HTTP ' + r.status; break; }
      const ret = lerRetornoDist(r.corpo);
      cstat = ret.cStat; motivo = ret.xMotivo;
      if (ret.ultNSU) ult = ret.ultNSU;
      if (ret.maxNSU) max = ret.maxNSU;
      if (ret.cStat === '138') {
        docs += await gravarDocumentos(ret.docs);
        await rpc(admin, 'fn_nfe_srv_salvar_nsu', { p_ult: ult, p_max: max }); // salva o NSU a cada página
        if (max && Number(ult) < Number(max)) { espera = 0; continue; }  // ainda há documentos: pode seguir na hora
        espera = ESPERA_MIN; break;
      }
      // 137 = nenhum documento; 656 = consumo indevido (bloqueio de 1 h); outros: aguarda 1 h por segurança
      espera = ESPERA_MIN; break;
    }
  } catch (e) {
    console.error('consultar:', (e as Error).message);
    cstat = cstat ?? 'ERRO'; motivo = e instanceof ErroAmigavel ? (e as Error).message.slice(0, 500) : 'Erro ao consultar a SEFAZ. Tente de novo.';
    espera = cstat === 'ERRO' ? 15 : ESPERA_MIN;
  } finally {
    await rpc(admin, 'fn_nfe_srv_finalizar', { p_origem: origem, p_cstat: cstat, p_motivo: motivo, p_ult: ult, p_max: max, p_docs: docs, p_espera_min: espera, p_usuario: usuario });
  }
  return { ok: cstat === '137' || cstat === '138', cstat, motivo, documentos: docs, ult_nsu: ult, max_nsu: max };
}

async function manifestar(chave: string, usuario: string) {
  if (!/^\d{44}$/.test(chave)) throw new ErroAmigavel('Chave inválida.');
  const { data: n } = await admin.from('nfe_recebidas').select('chave, manifestacao, situacao').eq('chave', chave).maybeSingle();
  if (!n) throw new ErroAmigavel('Nota não encontrada.');
  if (n.manifestacao === 'ciencia') return { ok: true, motivo: 'Ciência já registrada.' };
  await exigirPcLigado();
  const { cert, config } = await certificadoInstalado();
  const ev = eventoCienciaAssinado(cert, { chave, cnpj: config.cnpj, tpAmb: config.ambiente });
  let ultimoErro = '';
  for (const url of URL_EVENTO[config.ambiente as 1 | 2]) {
    let r;
    try { r = await postSoap(url, envelopeEvento(ev.xml), ACTION_EVENTO, cert); }
    catch (e) { ultimoErro = (e as Error).message; continue; }   // não conectou: tenta o outro endereço
    if (r.status === 404) { ultimoErro = 'HTTP 404 em ' + url; continue; }
    if (r.status !== 200) { ultimoErro = `HTTP ${r.status}: ${r.corpo.slice(0, 200)}`; break; }
    const ret = lerRetornoEvento(r.corpo);
    // 135 registrado; 136 registrado sem vínculo; 573 já registrado antes (ex.: pelo outro sistema)
    const ok = ret.cStatLote === '128' && ['135', '136', '573'].includes(String(ret.cStat));
    const msg = ok ? `Ciência registrada (${ret.cStat} ${ret.xMotivo}${ret.protocolo ? ', protocolo ' + ret.protocolo : ''})`
                   : `${ret.cStat ?? ret.cStatLote} ${ret.xMotivo ?? ret.xMotivoLote}`;
    await rpc(admin, 'fn_nfe_srv_manifestada', { p_chave: chave, p_ok: ok, p_msg: msg, p_usuario: usuario });
    return { ok, motivo: msg };
  }
  const msgSegura = 'Não foi possível registrar a ciência agora. Tente de novo mais tarde.';
  console.error('manifestar:', ultimoErro.slice(0, 300));
  await rpc(admin, 'fn_nfe_srv_manifestada', { p_chave: chave, p_ok: false, p_msg: msgSegura, p_usuario: usuario });
  return { ok: false, motivo: msgSegura };
}

async function baixarXml(chave: string, usuario: string) {
  if (!/^\d{44}$/.test(chave)) throw new ErroAmigavel('Chave inválida.');
  await exigirPcLigado();
  const res = await rpc<any>(admin, 'fn_nfe_srv_reservar_chave', { p_chave: chave });
  if (!res.ok) return { ok: false, motivo: res.motivo };
  const cfg = res.config;
  const { cert } = await certificadoInstalado();
  const r = await postSoap(URL_DIST[cfg.ambiente as 1 | 2], envelopeDist({ tpAmb: cfg.ambiente, uf: cfg.uf, cnpj: cfg.cnpj, chave }), ACTION_DIST, cert);
  if (r.status !== 200) throw new ErroAmigavel('SEFAZ respondeu HTTP ' + r.status);
  const ret = lerRetornoDist(r.corpo);
  let docs = 0;
  if (ret.cStat === '138') docs = await gravarDocumentos(ret.docs);
  if (ret.cStat === '656') {
    await rpc(admin, 'fn_nfe_srv_finalizar', { p_origem: 'chave', p_cstat: ret.cStat, p_motivo: ret.xMotivo, p_ult: null, p_max: null, p_docs: 0, p_espera_min: ESPERA_MIN, p_usuario: usuario });
  } else {
    await admin.from('nfe_consultas').insert({ origem: 'chave', cstat: ret.cStat, motivo: `${chave}: ${ret.xMotivo}`, documentos: docs, usuario });
  }
  return { ok: ret.cStat === '138', cstat: ret.cStat, motivo: ret.xMotivo, documentos: docs };
}

// XML enviado à mão: confere se é NF-e autorizada destinada ao CNPJ da empresa e grava como nota completa.
// Não consulta a SEFAZ (não gasta o limite de 1 por hora) e não precisa do PC da loja.
async function importarXml(xmlBruto: string, usuario: string) {
  const xml = String(xmlBruto || '').replace(/^\uFEFF/, '').trim();
  if (!xml) throw new ErroAmigavel('Arquivo vazio.');
  if (xml.length > MAX_XML) throw new ErroAmigavel('Arquivo grande demais para um XML de NF-e.');
  const r = lerXmlManual(xml);
  if (r.modelo && r.modelo !== '55') throw new ErroAmigavel(`Este XML é de modelo ${r.modelo} (NFC-e/outro). Só NF-e modelo 55 entra aqui.`);
  const cfg = (await rpc<any>(admin, 'fn_nfe_srv_certificado'))?.config;   // mesma leitura da configuração usada nas consultas
  const so = (x: unknown) => String(x ?? '').replace(/\W/g, '').toUpperCase();
  if (!cfg?.cnpj) throw new ErroAmigavel('O CNPJ da empresa ainda não está configurado (instale o certificado primeiro).');
  if (so(r.cnpjDest) !== so(cfg.cnpj)) {
    throw new ErroAmigavel(`Esta nota não foi emitida para a empresa: destinatário ${r.cnpjDest || 'sem CNPJ'}. Só entram notas de compra da Tudocar.`);
  }
  const { data: antes } = await admin.from('nfe_recebidas').select('completa, status').eq('chave', r.chave).maybeSingle();
  await rpc(admin, 'fn_nfe_srv_documento', { p_tipo: 'procNFe', p_nsu: null, p_d: r.doc.dados, p_xml: xml });
  const d = r.doc.dados as any;
  const situacao = !antes ? 'nova' : antes.completa ? 'ja_existia' : 'completada';
  const { error: e2 } = await admin.from('nfe_consultas').insert({ origem: 'xml', motivo: `${r.chave}: XML importado à mão (${situacao})`, documentos: 1, usuario });
  if (e2) console.error('nfe_consultas:', e2.message);
  return { ok: true, situacao, chave: r.chave, emitente: d.emitente, numero: d.numero, valor: d.valor, emissao: d.emissao, status: antes?.status ?? 'nova' };
}

async function instalarCertificado(corpo: any, usuario: string) {
  const pfx = String(corpo.pfx || ''), senha = String(corpo.senha ?? ''), uf = String(corpo.uf || '');
  if (!pfx) throw new ErroAmigavel('Escolha o arquivo .pfx do certificado.');
  if (!/^\d{2}$/.test(uf)) throw new ErroAmigavel('Escolha a UF da empresa.');
  if (pfx.length > 200_000) throw new ErroAmigavel('Arquivo grande demais para ser um certificado A1.');
  if (senha.length > 200) throw new ErroAmigavel('Senha grande demais.');
  const cert = abrirPfx(pfx, senha);
  if (new Date(cert.validade) < new Date()) throw new ErroAmigavel(`Este certificado venceu em ${cert.validade.slice(0, 10)}.`);
  if (!cert.cnpj) throw new ErroAmigavel('Não encontrei o CNPJ dentro do certificado. Confira se é o e-CNPJ (A1) da empresa.');
  await rpc(admin, 'fn_nfe_srv_certificado_gravar', { p_pfx: pfx.replace(/\s/g, ''), p_senha: senha, p_titular: cert.titular, p_cnpj: cert.cnpj,
    p_validade: cert.validade, p_uf: uf, p_usuario: usuario });
  return { ok: true, titular: cert.titular, cnpj: cert.cnpj, validade: cert.validade };
}

async function status() {
  try {
    const { cert, config } = await certificadoInstalado();
    let conexao: any;
    try { await exigirPcLigado(); conexao = await testarConexao(config.ambiente, cert); }
    catch (e) { console.error('conexao:', (e as Error).message); conexao = { ok: false, erro: e instanceof ErroAmigavel ? (e as Error).message : 'Falha de conexão com a SEFAZ.' }; }
    return { ok: true, certificado: { titular: cert.titular, cnpj: cert.cnpj, validade: cert.validade }, cnpj_config: config.cnpj, uf: config.uf, conexao };
  } catch (e) {
    return { ok: false, motivo: e instanceof ErroAmigavel ? (e as Error).message : 'Erro interno. Tente de novo.' };
  }
}

// Erro assíncrono solto não pode derrubar a função inteira (HTTP 503): registra no log.
globalThis.addEventListener('unhandledrejection', (ev: any) => { ev.preventDefault?.(); console.error('erro assíncrono solto:', ev.reason?.message ?? String(ev.reason)); });
globalThis.addEventListener('error', (ev: any) => { ev.preventDefault?.(); console.error('erro solto:', ev.message ?? ev.error?.message); });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) });
  if (req.method !== 'POST') return json(req, { ok: false, motivo: 'Use POST.' }, 405);
  try {
    const texto = await req.text();
    if (texto.length > MAX_CORPO) return json(req, { ok: false, motivo: 'Pedido grande demais.' }, 413);
    let corpo: any = {};
    try { corpo = JSON.parse(texto || '{}'); } catch { corpo = {}; }
    const acao = String(corpo.acao || '');
    if (!['status', 'instalar_certificado', 'consultar', 'manifestar', 'baixar_xml', 'importar_xml'].includes(acao)) return json(req, { ok: false, motivo: 'Ação inválida.' }, 400);
    const quem = await identificar(req, acao);
    if (acao === 'status') return json(req, await status());
    if (acao === 'instalar_certificado') return json(req, await instalarCertificado(corpo, quem.usuario));
    if (acao === 'consultar') return json(req, await consultar(quem.origem, quem.usuario));
    if (acao === 'manifestar') return json(req, await manifestar(String(corpo.chave || ''), quem.usuario));
    if (acao === 'baixar_xml') return json(req, await baixarXml(String(corpo.chave || ''), quem.usuario));
    if (acao === 'importar_xml') return json(req, await importarXml(String(corpo.xml || ''), quem.usuario));
  } catch (e) {
    if (e instanceof Response) return json(req, { ok: false, motivo: await e.text() }, e.status);
    if (e instanceof ErroAmigavel) return json(req, { ok: false, motivo: e.message }, 400);
    console.error('nfe-dfe:', (e as Error)?.message);
    return json(req, { ok: false, motivo: 'Erro interno. Tente de novo.' }, 500);
  }
  return json(req, { ok: false }, 400);
});
