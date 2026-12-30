// Editor de tierlist: lê e grava um .pptx fixo (mock). Requer: npm install jszip @xmldom/xmldom
const fs = require('fs'), path = require('path');
const JSZip = require('jszip'), { DOMParser, XMLSerializer } = require('@xmldom/xmldom');
const ENV = process.env.TIERLIST_DIR || (process.env.TIERLIST_PATH || '').replace(/[^\\/]*\.pptx$/i, ''); // aceita os dois nomes
const DIR = path.resolve(__dirname, ENV || (fs.existsSync(path.join(__dirname, 'TierList')) ? 'TierList' : 'mock'));
const states = new Map(); // cada arquivo tem seu cache e histórico
const listFiles = async () => (await fs.promises.readdir(DIR).catch(() => [])).filter(f => /\.pptx$/i.test(f) && !/^(\.|~\$)/.test(f)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
let FILE = '';
async function use(name) {
  const next = path.join(DIR, path.basename(name || (await listFiles())[0] || 'tierlist.pptx'));
  if (!/\.pptx$/i.test(next)) throw new Error('Arquivo inválido.');
  if (next === FILE) return;
  if (FILE) states.set(FILE, { zip, mtime, undo, redo });
  ({ zip, mtime, undo, redo } = states.get(next) || { mtime: 0, undo: [], redo: [] });
  FILE = next;
}
let clip, undo = [], redo = [], zip, mtime = 0, queue = Promise.resolve();

const all = (n, t) => Array.from(n.getElementsByTagName(t)), one = (n, t) => n && n.getElementsByTagName(t)[0];
const kids = n => Array.from(n.childNodes).filter(c => c.nodeType === 1), kid = (n, t) => n && kids(n).find(c => c.nodeName === t);
const xml = async p => new DOMParser().parseFromString(await zip.file(p).async('string'), 'text/xml');
const put = (p, doc) => zip.file(p, new XMLSerializer().serializeToString(doc));
const relsPath = p => `${path.posix.dirname(p)}/_rels/${path.posix.basename(p)}.rels`;
const rels = async p => Object.fromEntries(all(await xml(relsPath(p)), 'Relationship').map(r => {
  const t = r.getAttribute('Target');
  return [r.getAttribute('Id'), t.startsWith('/') ? t.slice(1) : path.posix.join(path.posix.dirname(p), t)];
}));

async function open() {
  const m = (await fs.promises.stat(FILE)).mtimeMs; // recarrega se o arquivo mudou fora da página
  if (mtime && m !== mtime) { undo = []; redo = []; } // histórico não vale para arquivo alterado por fora
  if (!zip || m !== mtime) { zip = await JSZip.loadAsync(await fs.promises.readFile(FILE)); mtime = m; }
}
async function save() {
  if (!fs.existsSync(FILE + '.bak')) await fs.promises.copyFile(FILE, FILE + '.bak');
  const buf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  await fs.promises.writeFile(FILE + '.tmp', buf);
  await fs.promises.rename(FILE + '.tmp', FILE);
  mtime = (await fs.promises.stat(FILE)).mtimeMs;
}
async function slidePaths() {
  const p = 'ppt/presentation.xml', doc = await xml(p), r = await rels(p), s = one(doc, 'p:sldSz');
  return { list: all(doc, 'p:sldId').map(e => r[e.getAttribute('r:id')]), cx: +s.getAttribute('cx'), cy: +s.getAttribute('cy') };
}

async function read(i) {
  const { list, cx, cy } = await slidePaths(), p = list[i], doc = await xml(p), r = await rels(p);
  const theme = zip.file('ppt/theme/theme1.xml') && await xml('ppt/theme/theme1.xml');
  const color = fill => {
    if (!fill) return null;
    const s = one(fill, 'a:srgbClr'); if (s) return '#' + s.getAttribute('val');
    const k = one(fill, 'a:schemeClr'); if (!k || !theme) return null;
    const n = k.getAttribute('val'), c = one(theme, 'a:' + ({ tx1: 'dk1', bg1: 'lt1', tx2: 'dk2', bg2: 'lt2' }[n] || n));
    const v = c && kids(c)[0]; return v ? '#' + (v.getAttribute('lastClr') || v.getAttribute('val')) : null;
  };
  const bodies = [...all(doc, 'p:txBody'), ...all(doc, 'a:txBody')];
  const text = b => b && ({ t: bodies.indexOf(b), text: all(b, 'a:p').map(a => all(a, 'a:t').map(t => t.textContent).join('')).join('\n'),
    size: +(one(b, 'a:rPr')?.getAttribute('sz') || 1800) / 100, color: color(kid(one(b, 'a:rPr') || b, 'a:solidFill')) });
  const items = [];
  const img = f => { const b = f && one(f, 'a:blip'); return b ? r[b.getAttribute('r:embed') || b.getAttribute('r:link')] : undefined; };
  const walk = (node, map, top) => {
    for (const el of kids(node)) {
      if (el.nodeName === 'mc:AlternateContent') { const alt = kid(el, 'mc:Fallback') || kid(el, 'mc:Choice'); if (alt) walk(alt, map, false); continue; }
      if (el.nodeName === 'p:grpSp') {
        const x = kid(kid(el, 'p:grpSpPr'), 'a:xfrm'); if (!x) continue;
        const v = (t, a) => +kid(x, t).getAttribute(a);
        const sx = v('a:ext', 'cx') / (v('a:chExt', 'cx') || 1), sy = v('a:ext', 'cy') / (v('a:chExt', 'cy') || 1);
        walk(el, b => map({ x: v('a:off', 'x') + (b.x - v('a:chOff', 'x')) * sx, y: v('a:off', 'y') + (b.y - v('a:chOff', 'y')) * sy, w: b.w * sx, h: b.h * sy }), false);
        continue;
      }
      const sp = kid(el, 'p:spPr'), x = kid(el, 'p:xfrm') || kid(sp, 'a:xfrm'); if (!x) continue;
      const o = kid(x, 'a:off'), e = kid(x, 'a:ext');
      const box = map({ x: +o.getAttribute('x'), y: +o.getAttribute('y'), w: +e.getAttribute('cx'), h: +e.getAttribute('cy') });
      const it = { id: one(el, 'p:cNvPr').getAttribute('id'), ...box, rot: +x.getAttribute('rot') / 60000, edit: top };
      if (el.nodeName === 'p:pic') items.push({ ...it, type: 'pic', media: img(el) });
      else if (el.nodeName === 'p:sp') items.push({ ...it, type: 'shape', media: img(kid(sp, 'a:blipFill')), crop: ['l', 't', 'r', 'b'].map(k => +(one(kid(sp, 'a:blipFill') || el, 'a:fillRect')?.getAttribute(k) || 0) / 1000), fill: kid(sp, 'a:noFill') ? null : color(kid(sp, 'a:solidFill') || one(el, 'a:fillRef')), body: text(kid(el, 'p:txBody')) });
      else if (one(el, 'a:tbl')) items.push({ ...it, type: 'table', edit: false,
        cols: all(el, 'a:gridCol').map(c => +c.getAttribute('w')),
        rows: all(el, 'a:tr').map(tr => ({ h: +tr.getAttribute('h'), cells: kids(tr).filter(c => c.nodeName === 'a:tc').map(c => ({
          span: +c.getAttribute('gridSpan') || 1, skip: c.hasAttribute('hMerge'), media: img(kid(kid(c, 'a:tcPr'), 'a:blipFill')), fill: color(kid(kid(c, 'a:tcPr'), 'a:solidFill')), body: text(kid(c, 'a:txBody')) })) })) });
    }
  };
  walk(one(doc, 'p:spTree'), b => b, true);
  return { cx, cy, count: list.length, bg: color(one(doc, 'p:bgPr')), bgMedia: img(one(doc, 'p:bgPr')), items };
}

async function change(i, op, image, type) {
  const { list, cx, cy } = await slidePaths(), p = list[i], doc = await xml(p), tree = one(doc, 'p:spTree');
  const find = id => kids(tree).find(el => one(el, 'p:cNvPr')?.getAttribute('id') === id);
  const clamp = b => { const k = Math.min(1, cx / b.w, cy / b.h), w = Math.round(b.w * k), h = Math.round(b.h * k);
    return { w, h, x: Math.round(Math.max(0, Math.min(b.x, cx - w))), y: Math.round(Math.max(0, Math.min(b.y, cy - h))) }; };
  const snap = async () => ({ i, p, xml: await zip.file(p).async('string'), rels: await zip.file(relsPath(p)).async('string') });
  if (op.op === 'copy') {
    const el = find(op.id); if (!el) throw new Error('Item não encontrado.');
    const src = new XMLSerializer().serializeToString(el);
    const used = all(await xml(relsPath(p)), 'Relationship').filter(r => src.includes(`"${r.getAttribute('Id')}"`));
    clip = { file: FILE, i, el: el.cloneNode(true), rels: used.map(r => ['Id', 'Type', 'Target', 'TargetMode'].map(k => r.getAttribute(k))) };
    return;
  }
  const before = await snap(); let newId;
  if (op.op === 'paste') {
    if (!clip || clip.file !== FILE) throw new Error('Nada copiado.');
    const el = doc.importNode(clip.el, true), rd = await xml(relsPath(p)), map = {};
    clip.rels.forEach(([old, type, target, mode], n) => {
      const r = rd.createElement('Relationship'), rid = `rIdC${Date.now()}${n}`; map[old] = rid;
      r.setAttribute('Id', rid); r.setAttribute('Type', type); r.setAttribute('Target', target); if (mode) r.setAttribute('TargetMode', mode);
      rd.documentElement.appendChild(r);
    });
    put(relsPath(p), rd);
    for (const node of [el, ...all(el, '*')]) for (const a of Array.from(node.attributes || [])) if (a.name.startsWith('r:') && map[a.value]) node.setAttribute(a.name, map[a.value]);
    let id = Math.max(0, ...all(doc, 'p:cNvPr').map(e => +e.getAttribute('id')));
    all(el, 'p:cNvPr').forEach((c, n) => { c.setAttribute('id', ++id); if (!n) newId = String(id); });
    const x = one(el, 'a:xfrm') || one(el, 'p:xfrm'), o = kid(x, 'a:off'), e = kid(x, 'a:ext'), d = clip.i === i ? cx * .015 : 0;
    const b = clamp({ x: +o.getAttribute('x') + d, y: +o.getAttribute('y') + d, w: +e.getAttribute('cx'), h: +e.getAttribute('cy') });
    o.setAttribute('x', b.x); o.setAttribute('y', b.y);
    tree.appendChild(el);
  } else if (image) {
    const ext = { 'image/png': 'png', 'image/jpeg': 'jpeg', 'image/gif': 'gif' }[type]; if (!ext) throw new Error('Use PNG, JPG ou GIF.');
    const name = `tier${Date.now()}.${ext}`, rid = 'rIdT' + Date.now(), b = clamp(op);
    zip.file('ppt/media/' + name, image);
    const rd = await xml(relsPath(p)), rel = rd.createElement('Relationship');
    rel.setAttribute('Id', rid); rel.setAttribute('Type', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image'); rel.setAttribute('Target', '../media/' + name);
    rd.documentElement.appendChild(rel); put(relsPath(p), rd);
    const ct = await xml('[Content_Types].xml');
    if (!all(ct, 'Default').some(d => d.getAttribute('Extension').toLowerCase() === ext)) {
      const d = ct.createElement('Default'); d.setAttribute('Extension', ext); d.setAttribute('ContentType', type); ct.documentElement.appendChild(d); put('[Content_Types].xml', ct);
    }
    const id = 1 + Math.max(0, ...all(doc, 'p:cNvPr').map(e => +e.getAttribute('id')));
    const frag = new DOMParser().parseFromString(`<p:pic xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:nvPicPr><p:cNvPr id="${id}" name="Imagem ${id}"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="${b.x}" y="${b.y}"/><a:ext cx="${b.w}" cy="${b.h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`, 'text/xml');
    tree.appendChild(doc.importNode(frag.documentElement, true));
    newId = String(id);
  } else if (op.op === 'text') {
    const body = [...all(doc, 'p:txBody'), ...all(doc, 'a:txBody')][op.t], ps = all(body, 'a:p'), rPr = one(body, 'a:rPr'), pPr = one(body, 'a:pPr');
    ps.forEach(a => body.removeChild(a));
    for (const line of String(op.text).split('\n')) {
      const a = doc.createElement('a:p'), run = doc.createElement('a:r'), t = doc.createElement('a:t');
      if (pPr) a.appendChild(pPr.cloneNode(true));
      if (rPr) run.appendChild(rPr.cloneNode(true));
      t.appendChild(doc.createTextNode(line)); run.appendChild(t); a.appendChild(run); body.appendChild(a);
    }
  } else {
    const el = find(op.id); if (!el) throw new Error('Item não encontrado.');
    if (op.op === 'delete') tree.removeChild(el);
    else {
      const x = one(el, 'a:xfrm') || one(el, 'p:xfrm'), b = clamp(op), o = kid(x, 'a:off'), e = kid(x, 'a:ext');
      o.setAttribute('x', b.x); o.setAttribute('y', b.y); e.setAttribute('cx', b.w); e.setAttribute('cy', b.h);
    }
  }
  put(p, doc); await save();
  undo.push(before); if (undo.length > 60) undo.shift(); redo = [];
  return newId;
}
async function travel(from, to) {
  const s = from.pop(); if (!s) return {};
  to.push({ ...s, xml: await zip.file(s.p).async('string'), rels: await zip.file(relsPath(s.p)).async('string') });
  zip.file(s.p, s.xml); zip.file(relsPath(s.p), s.rels);
  try { await save(); } catch (e) { zip = null; from.push(s); to.pop(); throw e; }
  return { slide: s.i, data: await read(s.i) };
}

const body = req => new Promise((ok, fail) => {
  const c = []; let n = 0;
  req.on('data', d => { n += d.length; if (n > 50e6) { fail(new Error('Imagem grande demais.')); req.destroy(); } else c.push(d); });
  req.on('end', () => ok(Buffer.concat(c))).on('error', fail);
});

module.exports = async (req, res, u, pathname, guard, json) => {
  if (req.method === 'POST' && !guard(req)) return json(res, 403, { error: 'Pedido não permitido.' });
  const data = req.method === 'POST' ? await body(req) : null, i = +u.searchParams.get('slide') || 0;
  if (pathname === '/api/tier/files') return json(res, 200, { files: await listFiles(), dir: DIR });
  const job = queue.then(async () => { // uma operação por vez, para não corromper o arquivo
    await use(u.searchParams.get('file'));
    await open();
    if (pathname === '/api/tier/media') {
      const m = u.searchParams.get('p') || '', f = m.startsWith('ppt/media/') && zip.file(m);
      if (!f) { res.writeHead(404); return res.end(); }
      const e = path.extname(m).slice(1).toLowerCase();
      let buf = await f.async('nodebuffer'), type = 'image/' + ({ svg: 'svg+xml', jpg: 'jpeg' }[e] || e);
      if (e === 'tif' || e === 'tiff') try { buf = await require('sharp')(buf).png().toBuffer(); type = 'image/png'; } catch {}
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'max-age=60' });
      return res.end(buf);
    }
    if (pathname === '/api/tier/undo') return json(res, 200, await travel(undo, redo));
    if (pathname === '/api/tier/redo') return json(res, 200, await travel(redo, undo));
    let newId;
    try {
      if (pathname === '/api/tier/op') newId = await change(i, JSON.parse(data));
      if (pathname === '/api/tier/image') newId = await change(i, Object.fromEntries(['x', 'y', 'w', 'h'].map(k => [k, +u.searchParams.get(k)])), data, req.headers['content-type']);
    } catch (e) { zip = null; throw e; }
    json(res, 200, { ...await read(i), newId });
  });
  queue = job.catch(() => {});
  try { await job; } catch (e) {
    json(res, 500, { error: e.code === 'ENOENT' ? `Arquivo não encontrado: ${FILE}` : ['EBUSY', 'EPERM', 'EACCES'].includes(e.code) ? 'Arquivo em uso. Feche o PowerPoint e tente de novo.' : e.message });
  }
};