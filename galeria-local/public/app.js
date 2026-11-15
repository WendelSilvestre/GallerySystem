const $ = s => document.querySelector(s);
const S = { path: '', data: null, filter: 'all', sort: 'recent', q: '', list: [], idx: 0, speed: 1 };
const fmt = b => { const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; while (b >= 1024 && i < 4) { b /= 1024; i++; } return b.toFixed(i > 1 ? 1 : 0) + ' ' + u[i]; };
const pl = (n, a, b) => `${n} ${n === 1 ? a : b}`;
const dur = s => { s = Math.round(s); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const go = p => { location.hash = '/' + p.split('/').filter(Boolean).map(encodeURIComponent).join('/'); };
const summary = f => [f.images && pl(f.images, 'foto', 'fotos'), f.videos && pl(f.videos, 'vídeo', 'vídeos'), f.bytes && fmt(f.bytes)].filter(Boolean).join(' · ') || 'Vazia';

// Carrega mídia só quando chega perto da tela (rápido mesmo com milhares de arquivos)
const io = new IntersectionObserver(es => es.forEach(e => {
  if (!e.isIntersecting) return; const el = e.target; io.unobserve(el);
  el.src = el.dataset.src;
}), { rootMargin: '800px' });
const lazy = el => { io.observe(el); return el; };

async function load() {
  S.path = decodeURIComponent(location.hash.slice(2));
  const r = await fetch('/api/list?path=' + encodeURIComponent(S.path));
  const d = await r.json();
  if (!r.ok) { $('#title').textContent = 'Pasta indisponível'; $('#stats').textContent = d.error + (d.root ? ' — confira GALLERY_PATH no arquivo .env.' : ''); $('#folders').innerHTML = $('#grid').innerHTML = ''; return; }
  S.data = d; render();
}

function render() {
  const d = S.data, parts = S.path.split('/').filter(Boolean), q = S.q.toLowerCase();
  $('#crumbs').innerHTML = [`<a data-p="">${esc(d.root)}</a>`, ...parts.map((p, i) => `<i>/</i><a data-p="${esc(parts.slice(0, i + 1).join('/'))}">${esc(p)}</a>`)].join('');
  $('#title').textContent = parts.length ? parts[parts.length - 1] : d.root;
  const imgs = d.files.filter(f => f.kind === 'image').length, vids = d.files.length - imgs;
  $('#stats').textContent = [d.folders.length && pl(d.folders.length, 'pasta', 'pastas'), imgs && pl(imgs, 'foto', 'fotos'), vids && pl(vids, 'vídeo', 'vídeos'), d.files.length && fmt(d.files.reduce((a, f) => a + f.size, 0))].filter(Boolean).join(' · ');

  const folders = d.folders.filter(f => !q || f.name.toLowerCase().includes(q));
  $('#folders').innerHTML = folders.map(f => `<a class="folder" data-p="${esc(f.path)}"><div class="mosaic n${f.covers.length}">${f.covers.map(c => c.kind === 'image' ? `<img data-src="/media/${c.src}" alt="">` : `<video muted preload="metadata" data-src="/media/${c.src}#t=0.5"></video>`).join('')}</div><b>${esc(f.name)}</b><small>${summary(f)}</small></a>`).join('');
  $('#folders').querySelectorAll('[data-src]').forEach(lazy);

  const cmp = { recent: (a, b) => b.mtime - a.mtime, old: (a, b) => a.mtime - b.mtime, name: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }), size: (a, b) => b.size - a.size }[S.sort];
  S.list = d.files.filter(f => (S.filter === 'all' || f.kind === S.filter) && (!q || f.name.toLowerCase().includes(q))).sort(cmp);
  const grid = $('#grid'); grid.innerHTML = '';
  S.list.forEach((f, i) => {
    const t = document.createElement('div'); t.className = 'tile'; t.tabIndex = 0; t.onclick = () => openLb(i); t.onkeydown = e => e.key === 'Enter' && openLb(i);
    if (f.kind === 'image') t.append(lazy(Object.assign(document.createElement('img'), { alt: f.name, decoding: 'async' })));
    else {
      const v = document.createElement('video'); v.muted = true; v.loop = true; v.preload = 'metadata'; v.playsInline = true;
      const b = document.createElement('span'); b.className = 'badge'; b.textContent = '▶';
      v.onloadedmetadata = () => b.textContent = '▶ ' + dur(v.duration);
      t.onmouseenter = () => v.play().catch(() => {}); t.onmouseleave = () => { v.pause(); v.currentTime = 0.5; };
      t.append(v, b);
    }
    (t.firstChild).dataset.src = '/media/' + f.src + (f.kind === 'video' ? '#t=0.5' : '');
    lazy(t.firstChild);
    const n = document.createElement('span'); n.className = 'name'; n.textContent = f.name; t.append(n); grid.append(t);
  });
  const e = $('#empty'); e.hidden = folders.length || S.list.length;
  e.textContent = q || S.filter !== 'all' ? 'Nada encontrado com esses filtros.' : 'Esta pasta está vazia. Coloque fotos e vídeos nela e atualize a página.';
}

// Visualizador
function openLb(i) {
  S.idx = (i + S.list.length) % S.list.length; const f = S.list[S.idx];
  $('#lb').hidden = false; document.body.style.overflow = 'hidden';
  const el = document.createElement(f.kind === 'image' ? 'img' : 'video'); el.src = '/media/' + f.src;
  if (f.kind === 'video') { el.controls = el.autoplay = true; el.playbackRate = S.speed; el.addEventListener('loadedmetadata', () => el.playbackRate = S.speed); }
  $('#stage').replaceChildren(el);
  $('#cap').textContent = `${S.idx + 1}/${S.list.length} — ${f.name} (${fmt(f.size)})`;
  $('#speeds').hidden = f.kind !== 'video';
  $('#speeds').innerHTML = [0.5, 1, 1.5, 2].map(s => `<button data-s="${s}" class="${s === S.speed ? 'on' : ''}">${s}x</button>`).join('');
}
const closeLb = () => { $('#lb').hidden = true; $('#stage').replaceChildren(); document.body.style.overflow = ''; };
const vid = () => $('#stage video');

$('#lb').onclick = e => {
  if (e.target.dataset.s) { S.speed = +e.target.dataset.s; if (vid()) vid().playbackRate = S.speed; openSpeeds(); }
  else if (e.target.id === 'close' || e.target.id === 'stage') closeLb();
  else if (e.target.classList.contains('prev')) openLb(S.idx - 1);
  else if (e.target.classList.contains('next')) openLb(S.idx + 1);
};
const openSpeeds = () => $('#speeds').querySelectorAll('button').forEach(b => b.classList.toggle('on', +b.dataset.s === S.speed));
addEventListener('keydown', e => {
  if ($('#lb').hidden) return;
  const v = vid();
  if (e.key === 'Escape') closeLb();
  else if (e.key === 'ArrowRight') e.shiftKey && v ? v.currentTime += 10 : openLb(S.idx + 1);
  else if (e.key === 'ArrowLeft') e.shiftKey && v ? v.currentTime -= 10 : openLb(S.idx - 1);
  else if (e.key === ' ' && v) { e.preventDefault(); v.paused ? v.play() : v.pause(); }
  else if (e.key === 'f' && v) document.fullscreenElement ? document.exitFullscreen() : v.requestFullscreen();
  else if ((e.key === ']' || e.key === '[') && v) { const L = [0.5, 1, 1.5, 2], i = Math.max(0, Math.min(3, L.indexOf(S.speed) + (e.key === ']' ? 1 : -1))); S.speed = L[i]; v.playbackRate = S.speed; openSpeeds(); }
});

// Controles
document.addEventListener('click', e => { const a = e.target.closest('[data-p]'); if (a) go(a.dataset.p); });
$('#filter').onclick = e => { if (!e.target.dataset.v) return; S.filter = e.target.dataset.v; document.querySelectorAll('#filter button').forEach(b => b.classList.toggle('on', b === e.target)); render(); };
$('#sort').onchange = e => { S.sort = e.target.value; render(); };
$('#q').oninput = e => { S.q = e.target.value; render(); };
$('#dens').oninput = e => document.documentElement.style.setProperty('--cols', 10 - e.target.value);
addEventListener('hashchange', load);
load();
