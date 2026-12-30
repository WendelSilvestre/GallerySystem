// Servidor local: lê a pasta definida em .env, mede os arquivos e gera miniaturas em cache.
const { pipeline } = require('stream');
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process'), crypto = require('crypto');

try { // mini parser de .env
  for (const l of fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split(/\r?\n/)) {
    const m = l.match(/^\s*(\w+)\s*=\s*(.*?)\s*$/);
    if (m && !l.trim().startsWith('#')) process.env[m[1]] ??= m[2].replace(/^["']|["']$/g, '');
  }
} catch {}

const ROOT = path.resolve(__dirname, process.env.GALLERY_PATH || '../gallery');
const PORT = +process.env.PORT || 3000;
const HOST = process.env.HOST || '127.0.0.1'; // só este computador acessa (o envio de arquivos grava no seu disco)
const CACHE = path.resolve(__dirname, process.env.CACHE_PATH || '.cache');
const THUMB = 800; // maior lado da miniatura, em px
fs.mkdirSync(path.join(CACHE, 'thumbs'), { recursive: true });

let sharp = null; try { sharp = require('sharp'); sharp.cache(false); sharp.concurrency(2); } catch {}
const has = c => { try { cp.execFileSync(c, ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } };
const FFMPEG = has('ffmpeg') && has('ffprobe');
const run = (c, a) => new Promise((res, rej) => cp.execFile(c, a, { maxBuffer: 1e7, timeout: 30000, windowsHide: true }, (e, out) => e ? rej(e) : res(out)));

const IMG = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp', '.avif', '.bmp', '.svg']);
const VID = new Set(['.mp4', '.webm', '.mov', '.m4v', '.ogv', '.mkv']);
const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.bmp': 'image/bmp', '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/mp4', '.webm': 'video/webm', '.ogv': 'video/ogg', '.mkv': 'video/x-matroska',
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };

const kind = f => { const e = path.extname(f).toLowerCase(); return IMG.has(e) ? 'image' : VID.has(e) ? 'video' : null; };
const relOf = p => path.relative(ROOT, p).split(path.sep).join('/');
const enc = r => r.split('/').map(encodeURIComponent).join('/');
const safe = rel => { const p = path.resolve(ROOT, rel.replace(/^[\\/]+/, '')); return p === ROOT || p.startsWith(ROOT + path.sep) ? p : null; };
const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); };

// Fila com limite de trabalho simultâneo; pedidos da tela têm prioridade sobre o preparo em segundo plano.
function pool(n) {
  const hi = [], lo = []; let active = 0;
  const next = () => {
    if (active >= n) return; const j = hi.shift() || lo.shift(); if (!j) return;
    active++; j.fn().then(j.res, j.rej).finally(() => { active--; next(); });
  };
  return (fn, low) => new Promise((res, rej) => { (low ? lo : hi).push({ fn, res, rej }); next(); });
}
const heavy = pool(Math.max(2, os.cpus().length >> 1)), light = pool(8);

// Medidas (largura, altura, duração) guardadas em disco: só calcula uma vez por arquivo.
const META = path.join(CACHE, 'meta.json'); let meta = {}, dirty = false;
try { meta = JSON.parse(fs.readFileSync(META, 'utf8')); } catch {}
setInterval(() => { if (dirty) { dirty = false; fs.writeFile(META, JSON.stringify(meta), () => {}); } }, 4000).unref();
const keyOf = (rel, st) => `${rel}|${st.size}|${Math.round(st.mtimeMs)}`;

async function getMeta(p, rel, st, k) {
  const key = keyOf(rel, st); if (meta[key]) return meta[key];
  let m = {};
  try {
    if (k === 'image' && sharp) {
      const i = await sharp(p, { failOn: 'none' }).metadata(), sw = i.orientation >= 5;
      m = { w: sw ? i.height : i.width, h: sw ? i.width : i.height };
    } else if (k === 'video' && FFMPEG) {
      const j = JSON.parse(await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_streams', '-show_format', '-of', 'json', p]));
      const s = j.streams?.[0] || {}, rot = Math.abs(+(s.side_data_list?.[0]?.rotation ?? s.tags?.rotate ?? 0)) % 180 === 90;
      m = { w: rot ? s.height : s.width, h: rot ? s.width : s.height, d: +j.format?.duration || undefined };
    }
  } catch {}
  meta[key] = m; dirty = true; return m;
}

// Miniaturas em cache (webp para fotos, jpg para vídeos).
const inflight = new Map();
function thumb(p, rel, st, k, low) {
  const out = path.join(CACHE, 'thumbs', crypto.createHash('md5').update(`${keyOf(rel, st)}|${THUMB}`).digest('hex') + (k === 'video' ? '.jpg' : '.webp'));
  if (fs.existsSync(out)) return Promise.resolve(out);
  if (inflight.has(out)) return inflight.get(out);
  const job = heavy(async () => {
    const tmp = out.replace(/(\.\w+)$/, `.${process.pid}.tmp$1`);
    if (k === 'image') {
      await sharp(p, { failOn: 'none' }).rotate().resize({ width: THUMB, height: THUMB, fit: 'inside', withoutEnlargement: true }).webp({ quality: 78 }).toFile(tmp);
    } else {
      const d = (await getMeta(p, rel, st, k)).d || 0;
      await run('ffmpeg', ['-v', 'error', '-y', '-ss', String(Math.min(1, d / 3)), '-i', p, '-frames:v', '1', '-vf', `scale='min(${THUMB},iw)':-2`, '-q:v', '4', tmp]);
    }
    fs.renameSync(tmp, out); return out;
  }, low).finally(() => inflight.delete(out));
  inflight.set(out, job); return job;
}

// Resumo das pastas (com cache curto para não varrer tudo a cada clique).
async function scan(dir, depth = 0, acc = { images: 0, videos: 0, bytes: 0, covers: [] }) {
  let ents; try { ents = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return acc; }
  for (const e of ents) {
    if (e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (depth < 4) await scan(p, depth + 1, acc); continue; }
    const k = kind(e.name); if (!k) continue;
    acc[k + 's']++; acc.bytes += (await fs.promises.stat(p)).size;
    if (acc.covers.length < 4) acc.covers.push({ kind: k, src: enc(relOf(p)) });
  }
  return acc;
}
const scanCache = new Map();
async function scanCached(dir) {
  const c = scanCache.get(dir); if (c && Date.now() - c.t < 20000) return c.v;
  const v = await scan(dir); scanCache.set(dir, { t: Date.now(), v }); return v;
}

async function list(dir) {
  const ents = (await fs.promises.readdir(dir, { withFileTypes: true })).filter(e => !e.name.startsWith('.'));
  const folders = await Promise.all(ents.filter(e => e.isDirectory()).map(async e => {
    const p = path.join(dir, e.name); return { name: e.name, path: relOf(p), ...(await scanCached(p)) };
  }));
  const files = await Promise.all(ents.filter(e => e.isFile() && kind(e.name)).map(e => light(async () => {
    const p = path.join(dir, e.name), st = await fs.promises.stat(p), k = kind(e.name), rel = relOf(p), m = await getMeta(p, rel, st, k);
    return { name: e.name, path: rel, kind: k, size: st.size, mtime: st.mtimeMs, src: enc(rel), w: m.w, h: m.h, d: m.d };
  })));
  folders.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  return { root: path.basename(ROOT), folders, files, caps: { image: !!sharp, video: FFMPEG } };
}

// Prepara tudo em segundo plano, sem atrapalhar o que você está abrindo.
async function warm() {
  if (process.env.WARM === '0' || (!sharp && !FFMPEG)) return;
  const all = [];
  (async function walk(d) {
    for (const e of await fs.promises.readdir(d, { withFileTypes: true }).catch(() => [])) {
      if (e.name.startsWith('.')) continue; const p = path.join(d, e.name);
      if (e.isDirectory()) await walk(p); else { const k = kind(e.name); if (k && (k === 'image' ? sharp : FFMPEG)) all.push([p, k]); }
    }
  })(ROOT).then(async () => {
    console.log(`  Preparando miniaturas: ${all.length} arquivos (em segundo plano)`);
    for (let i = 0; i < all.length; i += 16) {
      await Promise.all(all.slice(i, i + 16).map(async ([p, k]) => {
        try { const st = await fs.promises.stat(p), rel = relOf(p); await getMeta(p, rel, st, k); await thumb(p, rel, st, k, true); } catch {}
      }));
      if ((i / 16) % 20 === 19) console.log(`  ... ${Math.min(i + 16, all.length)}/${all.length}`);
    }
    console.log('  Miniaturas prontas.');
  });
}

function stream(req, res, file, fresh) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Arquivo não encontrado: ' + file); }
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    if (m) {
      let s = m[1] ? +m[1] : st.size - +m[2], e = m[1] && m[2] ? +m[2] : st.size - 1;
      if (s >= st.size || e >= st.size || s > e) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
      res.writeHead(206, { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${s}-${e}/${st.size}`, 'Content-Length': e - s + 1 });
      fs.createReadStream(file, { start: s, end: e }).on('error', () => res.destroy()).pipe(res);
    } else {
      res.writeHead(200, { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': st.size, 'Cache-Control': fresh ? 'no-cache' : 'public, max-age=3600' });
      fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
    }
  });
}

// Recebe um arquivo enviado pela página e grava na pasta da galeria (nunca sobrescreve: cria "nome (1).ext").
const clean = s => s.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/^\.+/, '').replace(/[. ]+$/, '').slice(0, 150);
async function upload(req, res, u) {
  if (!guard(req)) return json(res, 403, { error: 'Pedido não permitido.' });
  let dir = safe(u.searchParams.get('path') || '');
  const sub = (u.searchParams.get('sub') || '').split(/[\\/]+/).map(clean).filter(Boolean);
  if (dir && sub.length) { dir = path.join(dir, ...sub); if (!dir.startsWith(ROOT + path.sep)) dir = null; }
  if (!dir) return json(res, 400, { error: 'Pasta inválida.' });
  const name = clean(u.searchParams.get('name') || '');
  if (!name || !kind(name)) return json(res, 400, { error: 'Tipo de arquivo não suportado.' });
  await fs.promises.mkdir(dir, { recursive: true });
  const ext = path.extname(name), base = name.slice(0, -ext.length); let final = path.join(dir, name), n = 0;
  while (fs.existsSync(final)) final = path.join(dir, `${base} (${++n})${ext}`);
  const tmp = final + '.part';
  try {
    await new Promise((ok, fail) => pipeline(req, fs.createWriteStream(tmp), e => e ? fail(e) : ok()));
    await fs.promises.rename(tmp, final);
  } catch (e) { fs.unlink(tmp, () => {}); return json(res, 500, { error: 'Falha ao gravar o arquivo.' }); }
  scanCache.clear();
  json(res, 200, { name: path.basename(final), src: enc(relOf(final)) });
}

// ---------- Proteção, lixeira, excluir e mover ----------
// Só aceita pedidos feitos pela própria página (cabeçalho próprio + origem/host locais).
const guard = req => {
  const host = (req.headers.host || '').replace(/:\d+$/, ''), origin = req.headers.origin;
  return ['localhost', '127.0.0.1', '[::1]', HOST].includes(host) && req.headers['x-gallery'] === '1' && (!origin || origin === `http://${req.headers.host}`);
};
const readJson = req => new Promise((ok, fail) => {
  let b = ''; req.on('data', c => { b += c; if (b.length > 2e6) { fail(new Error('Pedido grande demais')); req.destroy(); } });
  req.on('end', () => { try { ok(JSON.parse(b || '{}')); } catch (e) { fail(e); } }); req.on('error', fail);
});
const hidden = rel => rel.split(/[\\/]+/).some(s => s.startsWith('.'));
const srcFile = rel => { if (typeof rel !== 'string' || hidden(rel)) return null; const p = safe(rel); return p && p !== ROOT && kind(p) ? p : null; };
const uniq = (dir, name) => { const ext = path.extname(name), base = name.slice(0, name.length - ext.length); let f = path.join(dir, name), n = 0; while (fs.existsSync(f)) f = path.join(dir, `${base} (${++n})${ext}`); return f; };
async function moveFile(a, b) { try { await fs.promises.rename(a, b); } catch (e) { if (e.code !== 'EXDEV') throw e; await fs.promises.copyFile(a, b); await fs.promises.unlink(a); } }

// Lixeira: .trash dentro da própria galeria (pasta oculta, não aparece na página). Dá para desfazer.
const TRASH = path.join(ROOT, '.trash');
async function toTrash(p) {
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7), file = id + '__' + path.basename(p);
  await fs.promises.mkdir(TRASH, { recursive: true });
  await moveFile(p, path.join(TRASH, file));
  await fs.promises.writeFile(path.join(TRASH, id + '.json'), JSON.stringify({ file, from: relOf(p) }));
  return id;
}
(async () => { // limpa da lixeira o que for mais antigo que TRASH_DAYS (0 = nunca limpar)
  const days = +(process.env.TRASH_DAYS ?? 30); if (!days) return;
  try { for (const f of await fs.promises.readdir(TRASH)) {
    if (!f.endsWith('.json')) continue; const jf = path.join(TRASH, f);
    if (Date.now() - (await fs.promises.stat(jf)).mtimeMs < days * 864e5) continue;
    try { const m = JSON.parse(await fs.promises.readFile(jf, 'utf8')); await fs.promises.unlink(path.join(TRASH, path.basename(m.file))); } catch {}
    await fs.promises.unlink(jf);
  } } catch {}
})();

async function delFiles(req, res) {
  if (!guard(req)) return json(res, 403, { error: 'Pedido não permitido.' });
  const { paths } = await readJson(req), done = [], failed = [];
  for (const rel of (Array.isArray(paths) ? paths : []).slice(0, 10000)) {
    const p = srcFile(rel); if (!p) { failed.push({ path: rel, error: 'Arquivo inválido' }); continue; }
    try { done.push({ path: rel, id: await toTrash(p) }); } catch { failed.push({ path: rel, error: 'Não foi possível excluir (arquivo em uso?)' }); }
  }
  scanCache.clear(); json(res, 200, { done, failed });
}
async function restoreFiles(req, res) {
  if (!guard(req)) return json(res, 403, { error: 'Pedido não permitido.' });
  const { ids } = await readJson(req); let restored = 0;
  for (const id of (Array.isArray(ids) ? ids : []).slice(0, 10000)) {
    if (!/^[a-z0-9]+$/.test(String(id))) continue;
    try {
      const jf = path.join(TRASH, id + '.json'), m = JSON.parse(await fs.promises.readFile(jf, 'utf8'));
      const d = path.dirname(m.from), dir = safe(d === '.' ? '' : d); if (!dir) continue;
      await fs.promises.mkdir(dir, { recursive: true });
      await moveFile(path.join(TRASH, path.basename(m.file)), uniq(dir, path.basename(m.from)));
      await fs.promises.unlink(jf); restored++;
    } catch {}
  }
  scanCache.clear(); json(res, 200, { restored });
}
async function moveFiles(req, res) {
  if (!guard(req)) return json(res, 403, { error: 'Pedido não permitido.' });
  const { paths, dest, newFolder } = await readJson(req);
  let dir = typeof dest === 'string' && !hidden(dest) ? safe(dest) : null;
  const sub = String(newFolder || '').split(/[\\/]+/).map(clean).filter(Boolean);
  if (dir && sub.length) { dir = path.join(dir, ...sub); if (!dir.startsWith(ROOT + path.sep)) dir = null; }
  if (!dir) return json(res, 400, { error: 'Pasta de destino inválida.' });
  await fs.promises.mkdir(dir, { recursive: true });
  let moved = 0; const failed = [];
  for (const rel of (Array.isArray(paths) ? paths : []).slice(0, 10000)) {
    const p = srcFile(rel); if (!p) { failed.push({ path: rel, error: 'Arquivo inválido' }); continue; }
    if (path.dirname(p) === dir) { failed.push({ path: rel, error: 'Já está nesta pasta' }); continue; }
    try { await moveFile(p, uniq(dir, path.basename(p))); moved++; } catch { failed.push({ path: rel, error: 'Não foi possível mover (arquivo em uso?)' }); }
  }
  scanCache.clear(); json(res, 200, { moved, failed, dest: relOf(dir) });
}

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'); let pathname;
  try { pathname = decodeURIComponent(u.pathname); } catch { res.writeHead(400); return res.end(); }
  try {
    if (pathname.startsWith('/api/tier/')) return await require('./tierlist')(req, res, u, pathname, guard, json);
    if (req.method === 'POST') {
      if (pathname === '/api/upload') return await upload(req, res, u);
      if (pathname === '/api/delete') return await delFiles(req, res);
      if (pathname === '/api/restore') return await restoreFiles(req, res);
      if (pathname === '/api/move') return await moveFiles(req, res);
    }
    if (pathname === '/api/dirs') { // só os nomes das subpastas (rápido), para o seletor de destino
      const dir = safe(u.searchParams.get('path') || ''); if (!dir) return json(res, 400, { error: 'Caminho inválido.' });
      const ents = await fs.promises.readdir(dir, { withFileTypes: true });
      return json(res, 200, { dirs: ents.filter(e => e.isDirectory() && !e.name.startsWith('.')).map(e => e.name).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })) });
    }
    if (pathname === '/api/list') {
      const dir = safe(u.searchParams.get('path') || '');
      if (!dir) return json(res, 400, { error: 'Caminho inválido.' });
      return json(res, 200, await list(dir));
    }
    if (pathname.startsWith('/media/')) {
      const f = safe(pathname.slice(7)); return f && kind(f) ? stream(req, res, f) : (res.writeHead(403), res.end());
    }
    if (pathname.startsWith('/thumb/')) {
      const f = safe(pathname.slice(7)), k = f && kind(f);
      if (!k) { res.writeHead(403); return res.end(); }
      if (k === 'image' && !sharp) return stream(req, res, f);
      if (k === 'video' && !FFMPEG) { res.writeHead(404); return res.end(); }
      try { return stream(req, res, await thumb(f, relOf(f), await fs.promises.stat(f), k)); }
      catch { return k === 'image' ? stream(req, res, f) : (res.writeHead(404), res.end()); }
    }
    const pub = path.join(__dirname, 'public'), f = path.join(pub, pathname === '/' ? 'index.html' : pathname);
    if (!f.startsWith(pub)) { res.writeHead(403); return res.end(); }
    stream(req, res, f, true);
  } catch (e) {
    json(res, e.code === 'ENOENT' ? 404 : 500, { error: e.code === 'ENOENT' ? `Pasta não encontrada: ${ROOT}` : e.message, root: ROOT });
  }
}).listen(PORT, HOST, () => {
  console.log(`\n  Galeria rodando em http://localhost:${PORT}\n  Pasta: ${ROOT}`);
  console.log(`  Miniaturas de fotos: ${sharp ? 'ativas' : 'DESATIVADAS (rode: npm install)'}`);
  console.log(`  Miniaturas de vídeos: ${FFMPEG ? 'ativas' : 'desativadas (instale o ffmpeg para ativar)'}\n`);
  warm();
});