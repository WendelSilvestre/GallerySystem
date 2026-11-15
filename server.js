// Servidor local sem dependências: lê a pasta definida em .env e serve a galeria.
const http = require('http'), fs = require('fs'), path = require('path');

try { // mini parser de .env
  for (const l of fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split(/\r?\n/)) {
    const m = l.match(/^\s*(\w+)\s*=\s*(.*?)\s*$/);
    if (m && !l.trim().startsWith('#')) process.env[m[1]] ??= m[2].replace(/^["']|["']$/g, '');
  }
} catch {}

const ROOT = path.resolve(__dirname, process.env.GALLERY_PATH || '../gallery');
const PORT = +process.env.PORT || 3000;
const IMG = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp', '.avif', '.bmp', '.svg']);
const VID = new Set(['.mp4', '.webm', '.mov', '.m4v', '.ogv', '.mkv']);
const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.bmp': 'image/bmp', '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/mp4', '.webm': 'video/webm', '.ogv': 'video/ogg', '.mkv': 'video/x-matroska',
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript' };

const kind = f => { const e = path.extname(f).toLowerCase(); return IMG.has(e) ? 'image' : VID.has(e) ? 'video' : null; };
const relOf = p => path.relative(ROOT, p).split(path.sep).join('/');
const enc = r => r.split('/').map(encodeURIComponent).join('/');
const safe = rel => { const p = path.resolve(ROOT, rel.replace(/^[\\/]+/, '')); return p === ROOT || p.startsWith(ROOT + path.sep) ? p : null; };
const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); };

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

async function list(dir) {
  const ents = (await fs.promises.readdir(dir, { withFileTypes: true })).filter(e => !e.name.startsWith('.'));
  const folders = await Promise.all(ents.filter(e => e.isDirectory()).map(async e => {
    const p = path.join(dir, e.name); return { name: e.name, path: relOf(p), ...(await scan(p)) };
  }));
  const files = (await Promise.all(ents.filter(e => e.isFile() && kind(e.name)).map(async e => {
    const p = path.join(dir, e.name), st = await fs.promises.stat(p);
    return { name: e.name, kind: kind(e.name), size: st.size, mtime: st.mtimeMs, src: enc(relOf(p)) };
  })));
  folders.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  return { root: path.basename(ROOT), folders, files };
}

function stream(req, res, file) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end('Not found'); }
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    if (m) {
      let s = m[1] ? +m[1] : st.size - +m[2], e = m[1] && m[2] ? +m[2] : st.size - 1;
      if (s >= st.size || e >= st.size || s > e) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
      res.writeHead(206, { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${s}-${e}/${st.size}`, 'Content-Length': e - s + 1 });
      fs.createReadStream(file, { start: s, end: e }).on('error', () => res.destroy()).pipe(res);
    } else {
      res.writeHead(200, { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': st.size, 'Cache-Control': 'public, max-age=3600' });
      fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
    }
  });
}

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'), pathname = decodeURIComponent(u.pathname);
  try {
    if (pathname === '/api/list') {
      const dir = safe(u.searchParams.get('path') || '');
      if (!dir) return json(res, 400, { error: 'Caminho inválido.' });
      return json(res, 200, await list(dir));
    }
    if (pathname.startsWith('/media/')) {
      const f = safe(pathname.slice(7)); return f && kind(f) ? stream(req, res, f) : (res.writeHead(403), res.end());
    }
    const pub = path.join(__dirname, 'public'), f = path.join(pub, pathname === '/' ? 'index.html' : pathname);
    if (!f.startsWith(pub)) { res.writeHead(403); return res.end(); }
    stream(req, res, f);
  } catch (e) {
    json(res, e.code === 'ENOENT' ? 404 : 500, { error: e.code === 'ENOENT' ? `Pasta não encontrada: ${ROOT}` : e.message, root: ROOT });
  }
}).listen(PORT, () => console.log(`\n  Galeria rodando em http://localhost:${PORT}\n  Pasta: ${ROOT}\n`));
