// Comunicação com os serviços do Ambiente Nacional (SOAP 1.2 com certificado do cliente / mTLS).
// Só CONSULTA (Distribuição DF-e) e o evento de Ciência da Operação. Nada de emissão.
import { type Certificado, ErroAmigavel } from './cert.ts';

export const URL_DIST = {
  1: 'https://www1.nfe.fazenda.gov.br/NFeDistribuicaoDFe/NFeDistribuicaoDFe.asmx',
  2: 'https://hom1.nfe.fazenda.gov.br/NFeDistribuicaoDFe/NFeDistribuicaoDFe.asmx',
} as const;
// Recepção de eventos do Ambiente Nacional (cOrgao 91). Tenta o primeiro endereço; se não conectar, o segundo.
export const URL_EVENTO = {
  1: ['https://www.nfe.fazenda.gov.br/NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx', 'https://www1.nfe.fazenda.gov.br/NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx'],
  2: ['https://hom1.nfe.fazenda.gov.br/NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx'],
} as const;

// Intermediário público do Let's Encrypt (YR2), usado por www.nfe.fazenda.gov.br; vale até 09/2028.
// Entra como certificado extra de confiança caso o runtime ainda não conheça a raiz "ISRG Root YR".
const CA_EXTRA = `-----BEGIN CERTIFICATE-----
MIIE2jCCAsKgAwIBAgIQTr0klH4k05SALYSlL9WzGTANBgkqhkiG9w0BAQsFADAu
MQswCQYDVQQGEwJVUzENMAsGA1UEChMESVNSRzEQMA4GA1UEAxMHUm9vdCBZUjAe
Fw0yNTA5MDMwMDAwMDBaFw0yODA5MDIyMzU5NTlaMDMxCzAJBgNVBAYTAlVTMRYw
FAYDVQQKEw1MZXQncyBFbmNyeXB0MQwwCgYDVQQDEwNZUjIwggEiMA0GCSqGSIb3
DQEBAQUAA4IBDwAwggEKAoIBAQDZ0LxwBppqh84luqMerV/eeL/fXQ7mLQQv1Lnp
WKZbyvGpx6wh6AfnslAnF6ewTkcHA+gSOoBvm3Dfm06AuGiF+KRut4fAcowqnAQQ
CW98+QPP/eOv/wug7Iyk4NkOxf2I6g2f55T6nJoOTLFcukeRq80JGQEYan+dPFr9
OGUgQK2hGKgNkW87pappsOAuUJcroYhRt5uUis4qaZireiseu32gzDJNBAiKtsvd
6HX4v25bpkRNcS/B/Gtc9kVbUpD+2PLPxdei3Tim55k4tfAEXwD2qyiPTxrTNq6l
N+AMr5g2c1dNqkOTwjxeV6L5lpP1rGiYvLnRaPlOqyZRPW+5AgMBAAGjge4wgesw
DgYDVR0PAQH/BAQDAgGGMBMGA1UdJQQMMAoGCCsGAQUFBwMBMBIGA1UdEwEB/wQI
MAYBAf8CAQAwHQYDVR0OBBYEFEAVLSZ57TIgnt+ach3WMh+BDIEMMB8GA1UdIwQY
MBaAFN7nW2DQIm1AKH0/DQH+pLVStFGUMDIGCCsGAQUFBwEBBCYwJDAiBggrBgEF
BQcwAoYWaHR0cDovL3lyLmkubGVuY3Iub3JnLzATBgNVHSAEDDAKMAgGBmeBDAEC
ATAnBgNVHR8EIDAeMBygGqAYhhZodHRwOi8veXIuYy5sZW5jci5vcmcvMA0GCSqG
SIb3DQEBCwUAA4ICAQB0ZUQWZ9/Yn9COEpo+JfecMnB0h0vwDm/M66IqXqw3LoaL
mx9lZvRTeDIS67PUeI3yCA2W6PKRD0/FE/G57lOmS+Xy5AaaL00ICGOqjNcCaMWW
8o8nevHOd4i4lqgtznE/28QwlcdJyF8yBiWHpnyjhEpmNWJURgOCOg2xpwRMBCsj
MScqYPtOhBeuYQvSwAEeTML2Ukh6uGuX4E14q65Ja8cdjF5bAldnP1eE4FBaAwsZ
G2fOqqrKV03Y85Nw2btedP1AtliQuJZs/Jo/gXxXdc7LrH3McgnpnbTiAncX7yES
hP6kzQejllqMCIt52HOjxDGWafS7Xw+DKwqmH+Eqy8dcbOuag/1AYlQoKNVK3F5q
Hh6tEDiMqQcLIibGKteE6iHo4A/bIScbzrhXUYuism42ZYzmc48FMVIH3qy4L84E
TdAH2gtxw0PAhvRVXp8HP7wfngpzsN/8xOTpeRSbM4+Qbc56G6+Bifmv6sk1ieQb
NA3wJdl4DDUuQSV8hBgx6zoI1ZSGORprDFux7c6rhc77QZMSRrEgomBeklervEve
86ylWmZ3WWHV6RLMi8xNvjd71r4EPIGgY7BZU/VPBkq+uA7Gb6mbJnFgV43uh3xy
LRFgxIAphIukwTGSMZZR+AI+Qnp0BYTWovHXozOf3H8r6hozEoT02JHn0AeTfA==
-----END CERTIFICATE-----
`;

export type Resposta = { status: number; corpo: string; via: string };
type Req = { url: string; metodo: 'GET' | 'POST'; corpo?: string; headers: Record<string, string> };

// 1) fetch com Deno.createHttpClient (cert do cliente)
async function viaCreateHttpClient(r: Req, c: Certificado): Promise<Resposta> {
  const D: any = Deno;
  if (typeof D.createHttpClient !== 'function') throw new ErroAmigavel('createHttpClient indisponível');
  // A SEFAZ só aceita HTTP/1.1 (com HTTP/2 responde "endpoint requires HTTP/1.1")
  const client = D.createHttpClient({ cert: c.chainPem, key: c.keyPem, certChain: c.chainPem, privateKey: c.keyPem, caCerts: [CA_EXTRA], http1: true, http2: false });
  try {
    const resp = await fetch(r.url, { method: r.metodo, headers: r.headers, body: r.corpo, client, signal: AbortSignal.timeout(60_000) } as any);
    return { status: resp.status, corpo: await resp.text(), via: 'createHttpClient' };
  } finally { try { client.close(); } catch (_) { /* */ } }
}

// 2) node:https com key/cert
async function viaNodeHttps(r: Req, c: Certificado): Promise<Resposta> {
  const https: any = await import('node:https');
  return await new Promise((ok, falha) => {
    const u = new URL(r.url);
    const req = https.request({ hostname: u.hostname, port: 443, path: u.pathname + u.search, method: r.metodo,
      headers: { ...r.headers, ...(r.corpo ? { 'Content-Length': new TextEncoder().encode(r.corpo).length } : {}) },
      key: c.keyPem, cert: c.chainPem, timeout: 60_000 }, (res: any) => {
      const partes: Uint8Array[] = [];
      res.on('data', (d: Uint8Array) => partes.push(d));
      res.on('end', () => ok({ status: res.statusCode, corpo: new TextDecoder().decode(concat(partes)), via: 'node:https' }));
    });
    req.on('timeout', () => req.destroy(new Error('Tempo esgotado')));
    req.on('error', falha);
    if (r.corpo) req.write(r.corpo);
    req.end();
  });
}

// 3) TLS direto (Deno.connectTls) com HTTP/1.1 escrito à mão
async function viaConnectTls(r: Req, c: Certificado): Promise<Resposta> {
  const u = new URL(r.url);
  const conn = await Deno.connectTls({ hostname: u.hostname, port: 443, cert: c.chainPem, key: c.keyPem, caCerts: [CA_EXTRA] } as any);
  try {
    const corpo = new TextEncoder().encode(r.corpo || '');
    const cab = [`${r.metodo} ${u.pathname}${u.search} HTTP/1.1`, `Host: ${u.hostname}`, 'Connection: close',
      ...Object.entries(r.headers).map(([k, v]) => `${k}: ${v}`), ...(r.corpo ? [`Content-Length: ${corpo.length}`] : []), '', ''].join('\r\n');
    await escreverTudo(conn, new TextEncoder().encode(cab));
    if (corpo.length) await escreverTudo(conn, corpo);
    const partes: Uint8Array[] = [];
    const buf = new Uint8Array(64 * 1024);
    const limite = Date.now() + 60_000;
    while (Date.now() < limite) {
      const n = await conn.read(buf);
      if (n === null) break;
      partes.push(buf.slice(0, n));
    }
    const bruto = concat(partes);
    const txt = new TextDecoder('latin1').decode(bruto);
    const fim = txt.indexOf('\r\n\r\n');
    const cabecalho = txt.slice(0, fim);
    const status = Number(cabecalho.split(' ')[1]);
    let corpoResp = bruto.slice(fim + 4);
    if (/transfer-encoding:\s*chunked/i.test(cabecalho)) corpoResp = dechunk(corpoResp);
    return { status, corpo: new TextDecoder().decode(corpoResp), via: 'connectTls' };
  } finally { try { conn.close(); } catch (_) { /* */ } }
}

async function escreverTudo(conn: Deno.Conn, dados: Uint8Array) {
  let n = 0;
  while (n < dados.length) n += await conn.write(dados.subarray(n));
}
function concat(partes: Uint8Array[]) {
  const t = new Uint8Array(partes.reduce((s, p) => s + p.length, 0));
  let o = 0; for (const p of partes) { t.set(p, o); o += p.length; }
  return t;
}
function dechunk(b: Uint8Array) {
  const out: Uint8Array[] = []; let i = 0;
  const td = new TextDecoder('latin1');
  while (i < b.length) {
    const fimLinha = td.decode(b.subarray(i, Math.min(i + 20, b.length))).indexOf('\r\n');
    const tam = parseInt(td.decode(b.subarray(i, i + fimLinha)), 16);
    if (!tam) break;
    i += fimLinha + 2; out.push(b.subarray(i, i + tam)); i += tam + 2;
  }
  return concat(out);
}

let transporteBom: ((r: Req, c: Certificado) => Promise<Resposta>) | null = null;
const TRANSPORTES = [viaCreateHttpClient, viaNodeHttps, viaConnectTls];

// Tenta os três jeitos de mandar o certificado do cliente; guarda o que funcionou.
// Só passa ao próximo jeito se a conexão falhou (nada chegou à SEFAZ) ou se o servidor recusou o certificado (403).
async function enviar(r: Req, c: Certificado): Promise<Resposta> {
  const erros: string[] = [];
  for (const t of transporteBom ? [transporteBom] : TRANSPORTES) {
    console.log('SEFAZ tentando', t.name, r.metodo, new URL(r.url).host);
    try {
      // limite de tempo por tentativa: um jeito que trava não pode prender o pedido inteiro
      let relogio: number | undefined;
      const limite = new Promise<never>((_, falha) => { relogio = setTimeout(() => falha(new Error('sem resposta em 40 s')), 40_000); });
      const resp = await Promise.race([t(r, c), limite]).finally(() => clearTimeout(relogio));
      console.log('SEFAZ resposta', t.name, resp.status);
      if (resp.status === 403 && !transporteBom) { erros.push(`${resp.via}: HTTP 403 (certificado não enviado/aceito)`); continue; }
      transporteBom = t;
      return resp;
    } catch (e) {
      console.error('SEFAZ falhou', t.name, (e as Error)?.message);
      erros.push(`${t.name}: ${(e as Error)?.message}`);
    }
  }
  console.error('SEFAZ transporte:', erros.join(' | '));
  throw new ErroAmigavel('Falha de conexão com a SEFAZ. Tente de novo.');
}

// O pedido SOAP sai por UM só caminho, já testado com o ?wsdl (sem reenvio automático: evita consulta em dobro na SEFAZ).
export async function postSoap(url: string, envelope: string, action: string | null, c: Certificado): Promise<Resposta> {
  if (!transporteBom) await enviar({ url: url + '?wsdl', metodo: 'GET', headers: {} }, c);
  const t = transporteBom!;
  return t({ url, metodo: 'POST', corpo: envelope,
    headers: { 'Content-Type': `application/soap+xml; charset=utf-8${action ? `; action="${action}"` : ''}` } }, c);
}

// Teste de conexão com o certificado: só baixa a descrição do serviço (?wsdl). Não é consulta de documentos.
export async function testarConexao(ambiente: 1 | 2, c: Certificado) {
  const r = await enviar({ url: URL_DIST[ambiente] + '?wsdl', metodo: 'GET', headers: {} }, c);
  return { ok: r.status === 200 && r.corpo.includes('nfeDistDFeInteresse'), status: r.status, via: r.via };
}

export function envelopeDist(p: { tpAmb: number; uf: string; cnpj: string; ultNSU?: string; chave?: string }) {
  const doc = /^\d{11}$/.test(p.cnpj) ? `<CPF>${p.cnpj}</CPF>` : `<CNPJ>${p.cnpj}</CNPJ>`;
  const pedido = p.chave ? `<consChNFe><chNFe>${p.chave}</chNFe></consChNFe>` : `<distNSU><ultNSU>${(p.ultNSU || '0').padStart(15, '0')}</ultNSU></distNSU>`;
  const dist = `<distDFeInt xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.01"><tpAmb>${p.tpAmb}</tpAmb><cUFAutor>${p.uf}</cUFAutor>${doc}${pedido}</distDFeInt>`;
  return `<?xml version="1.0" encoding="utf-8"?><soap12:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:soap12="http://www.w3.org/2003/05/soap-envelope">` +
    `<soap12:Body><nfeDistDFeInteresse xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeDistribuicaoDFe"><nfeDadosMsg>${dist}</nfeDadosMsg></nfeDistDFeInteresse></soap12:Body></soap12:Envelope>`;
}
export const ACTION_DIST = 'http://www.portalfiscal.inf.br/nfe/wsdl/NFeDistribuicaoDFe/nfeDistDFeInteresse';

export function envelopeEvento(eventoXml: string) {
  const idLote = String(Date.now()).slice(-15);
  return `<?xml version="1.0" encoding="utf-8"?><soap12:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:soap12="http://www.w3.org/2003/05/soap-envelope">` +
    `<soap12:Body><nfeDadosMsg xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeRecepcaoEvento4"><envEvento xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.00">` +
    `<idLote>${idLote}</idLote>${eventoXml}</envEvento></nfeDadosMsg></soap12:Body></soap12:Envelope>`;
}
export const ACTION_EVENTO = 'http://www.portalfiscal.inf.br/nfe/wsdl/NFeRecepcaoEvento4/nfeRecepcaoEventoNF';
