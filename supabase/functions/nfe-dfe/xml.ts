// Leitura dos documentos da Distribuição DF-e (resNFe, procNFe, resEvento, procEventoNFe).
import { XMLParser } from 'fast-xml-parser';
import { ErroAmigavel } from './cert.ts';

const LIMITE_XML = 20 * 1024 * 1024;   // um XML de NF-e passa bem disso; acima disso é suspeito (ex.: arquivo de bomba)

const LISTAS = new Set(['docZip', 'det', 'dup', 'detPag', 'retEvento']);
export const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  removeNSPrefix: true,
  parseTagValue: false,          // chaves, CNPJ e números ficam como texto (não perde zeros)
  parseAttributeValue: false,
  trimValues: true,
  isArray: (nome) => LISTAS.has(nome),
});

const num = (v: unknown) => (v === undefined || v === null || v === '' ? null : Number(v));
const txt = (v: unknown) => (v === undefined || v === null ? null : String(typeof v === 'object' ? (v as any)['#text'] ?? '' : v));

export async function gunzipBase64(b64: string): Promise<string> {
  const bin = Uint8Array.from(atob(b64.replace(/\s/g, '')), (c) => c.charCodeAt(0));
  const stream = new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip'));
  const leitor = stream.getReader();
  const partes: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.length;
    if (total > LIMITE_XML) { await leitor.cancel(); throw new ErroAmigavel('XML grande demais.'); }
    partes.push(value);
  }
  const todo = new Uint8Array(total);
  let o = 0;
  for (const p of partes) { todo.set(p, o); o += p.length; }
  return new TextDecoder().decode(todo);
}

// Da chave de acesso: série (3) e número (9)
const serieDaChave = (ch: string) => String(Number(ch.slice(22, 25)));
const numeroDaChave = (ch: string) => String(Number(ch.slice(25, 34)));

function primeiroFilho(o: any): any {
  if (!o || typeof o !== 'object') return {};
  const k = Object.keys(o).find((x) => !x.startsWith('@'));
  return k ? o[k] : {};
}

export type Documento = { tipo: string; dados: Record<string, unknown> } | null;

export function lerDocumento(schema: string, xml: string): Documento {
  const o = parser.parse(xml);
  if (o.resNFe) {
    const r = o.resNFe;
    const ch = txt(r.chNFe)!;
    return { tipo: 'resNFe', dados: {
      chave: ch, cnpj_emitente: txt(r.CNPJ) ?? txt(r.CPF), emitente: txt(r.xNome), ie_emitente: txt(r.IE),
      numero: numeroDaChave(ch), serie: serieDaChave(ch), emissao: txt(r.dhEmi), valor: num(r.vNF),
      situacao: txt(r.cSitNFe) ?? '1', dados: { tipo_nf: txt(r.tpNF), protocolo: txt(r.nProt) } } };
  }
  if (o.nfeProc || o.NFe) {
    const nfe = o.nfeProc ? o.nfeProc.NFe : o.NFe;
    const inf = nfe.infNFe;
    const ch = String(inf['@Id'] || '').replace(/^NFe/, '') || txt(o.nfeProc?.protNFe?.infProt?.chNFe)!;
    const ide = inf.ide || {}, emit = inf.emit || {}, tot = inf.total?.ICMSTot || {};
    const itens = (inf.det || []).map((d: any) => {
      const p = d.prod || {}, imp = d.imposto || {};
      const icms = primeiroFilho(imp.ICMS);
      const ipi = imp.IPI?.IPITrib?.vIPI;
      const v = (x: unknown) => Number(x || 0);
      const custo = v(p.vProd) - v(p.vDesc) + v(p.vFrete) + v(p.vSeg) + v(p.vOutro) + v(ipi) + v(icms.vICMSST) + v(icms.vFCPST);
      return {
        n: txt(d['@nItem']), codigo: txt(p.cProd), ean: txt(p.cEAN), descricao: txt(p.xProd), ncm: txt(p.NCM), cfop: txt(p.CFOP),
        unidade: txt(p.uCom), quantidade: num(p.qCom), valor_unit: num(p.vUnCom), valor: num(p.vProd), desconto: num(p.vDesc),
        ipi: num(ipi), st: num(icms.vICMSST), custo_total: Math.round(custo * 100) / 100,
      };
    });
    const dups = (inf.cobr?.dup || []).map((d: any) => ({ numero: txt(d.nDup), vencimento: txt(d.dVenc), valor: num(d.vDup) }));
    const pags = (inf.pag?.detPag || []).map((p: any) => ({ forma: txt(p.tPag), valor: num(p.vPag) }));
    const cfops = [...new Set(itens.map((i: any) => i.cfop).filter(Boolean))];
    const prot = o.nfeProc?.protNFe?.infProt || {};
    return { tipo: 'procNFe', dados: {
      chave: ch, cnpj_emitente: txt(emit.CNPJ) ?? txt(emit.CPF), emitente: txt(emit.xNome), ie_emitente: txt(emit.IE),
      numero: txt(ide.nNF) ?? numeroDaChave(ch), serie: txt(ide.serie) ?? serieDaChave(ch), emissao: txt(ide.dhEmi) ?? txt(ide.dEmi),
      valor: num(tot.vNF), natureza: txt(ide.natOp), situacao: '1',
      dados: {
        tipo_nf: txt(ide.tpNF), fantasia: txt(emit.xFant), uf_emitente: txt(emit.enderEmit?.UF), protocolo: txt(prot.nProt),
        totais: { produtos: num(tot.vProd), frete: num(tot.vFrete), desconto: num(tot.vDesc), ipi: num(tot.vIPI), st: num(tot.vST), nota: num(tot.vNF) },
        fatura: inf.cobr?.fat ? { numero: txt(inf.cobr.fat.nFat), valor: num(inf.cobr.fat.vLiq ?? inf.cobr.fat.vOrig) } : null,
        duplicatas: dups, pagamento: pags, cfops, itens,
        info: txt(inf.infAdic?.infCpl)?.slice(0, 2000) ?? null,
      } } };
  }
  if (o.resEvento) {
    const r = o.resEvento;
    return { tipo: 'resEvento', dados: {
      chave: txt(r.chNFe), tp_evento: txt(r.tpEvento), n_seq: num(r.nSeqEvento), descricao: txt(r.xEvento),
      data_evento: txt(r.dhEvento), cnpj_autor: txt(r.CNPJ) ?? txt(r.CPF) } };
  }
  if (o.procEventoNFe) {
    const ev = o.procEventoNFe.evento?.infEvento || {};
    return { tipo: 'procEventoNFe', dados: {
      chave: txt(ev.chNFe), tp_evento: txt(ev.tpEvento), n_seq: num(ev.nSeqEvento), descricao: txt(ev.detEvento?.descEvento),
      data_evento: txt(ev.dhEvento), cnpj_autor: txt(ev.CNPJ) ?? txt(ev.CPF) } };
  }
  console.log('Documento não tratado:', schema);
  return null;
}

export type RetornoDist = { cStat: string; xMotivo: string; ultNSU: string; maxNSU: string; docs: { nsu: string; schema: string; b64: string }[] };

export function lerRetornoDist(soap: string): RetornoDist {
  const o = parser.parse(soap);
  const ret = o?.Envelope?.Body?.nfeDistDFeInteresseResponse?.nfeDistDFeInteresseResult?.retDistDFeInt;
  if (!ret) { console.error('resposta SEFAZ:', soap.slice(0, 300)); throw new ErroAmigavel('Resposta inesperada da SEFAZ. Tente mais tarde.'); }
  const docs = (ret.loteDistDFeInt?.docZip || []).map((d: any) => ({ nsu: d['@NSU'], schema: d['@schema'], b64: d['#text'] }));
  return { cStat: txt(ret.cStat)!, xMotivo: txt(ret.xMotivo)!, ultNSU: txt(ret.ultNSU) ?? '', maxNSU: txt(ret.maxNSU) ?? '', docs };
}

export function lerRetornoEvento(soap: string) {
  const o = parser.parse(soap);
  const ret = o?.Envelope?.Body?.nfeRecepcaoEventoNFResult?.retEnvEvento ?? o?.Envelope?.Body?.nfeResultMsg?.retEnvEvento;
  if (!ret) { console.error('resposta SEFAZ:', soap.slice(0, 300)); throw new ErroAmigavel('Resposta inesperada da SEFAZ. Tente mais tarde.'); }
  const ev = ret.retEvento?.[0]?.infEvento || {};
  return { cStatLote: txt(ret.cStatLote ?? ret.cStat)!, xMotivoLote: txt(ret.xMotivo)!, cStat: txt(ev.cStat), xMotivo: txt(ev.xMotivo), protocolo: txt(ev.nProt) };
}
