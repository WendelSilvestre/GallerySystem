const $ = s => document.querySelector(s);
const S = { path: '', data: null, filter: 'all', sort: 'recent', q: '', list: [], idx: 0, speed: 1, dens: 5 };
const fmt = b => { const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; while (b >= 1024 && i < 4) { b /= 1024; i++; } return b.toFixed(i > 1 ? 1 : 0) + ' ' + u[i]; };
const pl = (n, a, b) => `${n} ${n === 1 ? a : b}`;
const dur = s => { s = Math.round(s); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const go = p => { location.hash = '/' + p.split('/').filter(Boolean).map(encodeURIComponent).join('/'); };
const summary = f => [f.images && pl(f.images, 'foto', 'fotos'), f.videos && pl(f.videos, 'vídeo', 'vídeos'), f.bytes && fmt(f.bytes)].filter(Boolean).join(' · ') || 'Vazia';
const hasThumb = k => S.data.caps[k];
const thumbUrl = (k, src) => (hasThumb(k) ? '/thumb/' : '/media/') + src;

// Carrega as miniaturas com bastante antecedência (1,5 telas à frente)
const io = new IntersectionObserver(es => es.forEach(e => {
  if (!e.isIntersecting) return; const el = e.target; io.unobserve(el); el.src = el.dataset.src;
}), { rootMargin: '1500px 0px' });
const lazy = (el, src) => { el.dataset.src = src; io.observe(el); return el; };
const fade = el => { el.addEventListener('load', () => el.classList.add('ok')); el.addEventListener('loadeddata', () => el.classList.add('ok')); return el; };

async function load() {
  S.path = decodeURIComponent(location.hash.slice(2));
  $('#stats').textContent = 'Lendo a pasta…';
  const r = await fetch('/api/list?path=' + encodeURIComponent(S.path));
  const d = await r.json();
  if (!r.ok) { $('#title').textContent = 'Pasta indisponível'; $('#stats').textContent = d.error + (d.root ? ' — confira GALLERY_PATH no arquivo .env.' : ''); $('#folders').innerHTML = $('#grid').innerHTML = ''; return; }
  S.data = d; scrollTo(0, 0); render();
}

function folderCover(c) {
  const t = c.kind === 'image' ? hasThumb('image') : hasThumb('video');
  if (c.kind === 'image' || t) return fade(lazy(Object.assign(document.createElement('img'), { alt: '', decoding: 'async' }), thumbUrl(c.kind, c.src)));
  const v = document.createElement('video'); v.muted = true; v.preload = 'metadata'; return fade(lazy(v, '/media/' + c.src + '#t=0.5'));
}

function render() {
  const d = S.data, parts = S.path.split('/').filter(Boolean), q = S.q.toLowerCase();
  $('#crumbs').innerHTML = [`<a data-p="">${esc(d.root)}</a>`, ...parts.map((p, i) => `<i>/</i><a data-p="${esc(parts.slice(0, i + 1).join('/'))}">${esc(p)}</a>`)].join('');
  $('#title').textContent = parts.length ? parts[parts.length - 1] : d.root;
  const imgs = d.files.filter(f => f.kind === 'image').length, vids = d.files.length - imgs;
  $('#stats').textContent = [d.folders.length && pl(d.folders.length, 'pasta', 'pastas'), imgs && pl(imgs, 'foto', 'fotos'), vids && pl(vids, 'vídeo', 'vídeos'), d.files.length && fmt(d.files.reduce((a, f) => a + f.size, 0))].filter(Boolean).join(' · ');

  const folders = d.folders.filter(f => !q || f.name.toLowerCase().includes(q)), fb = $('#folders'); fb.innerHTML = '';
  folders.forEach(f => {
    const a = document.createElement('a'); a.className = 'folder'; a.dataset.p = f.path;
    const m = document.createElement('div'); m.className = 'mosaic n' + f.covers.length; f.covers.forEach(c => m.append(folderCover(c)));
    a.append(m); a.insertAdjacentHTML('beforeend', `<b>${esc(f.name)}</b><small>${summary(f)}</small>`); fb.append(a);
  });

  const cmp = { recent: (a, b) => b.mtime - a.mtime, old: (a, b) => a.mtime - b.mtime, name: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }), size: (a, b) => b.size - a.size }[S.sort];
  S.list = d.files.filter(f => (S.filter === 'all' || f.kind === S.filter) && (!q || f.name.toLowerCase().includes(q))).sort(cmp);
  const grid = $('#grid'); grid.innerHTML = '';
  S.list.forEach((f, i) => { f.ar = Math.min(3, Math.max(0.4, f.w && f.h ? f.w / f.h : 1.5)); grid.append(tile(f, i)); });
  layout();
  const e = $('#empty'); e.hidden = folders.length || S.list.length;
  e.textContent = q || S.filter !== 'all' ? 'Nada encontrado com esses filtros.' : 'Esta pasta está vazia. Coloque fotos e vídeos nela e atualize a página.';
}

function tile(f, i) {
  const t = document.createElement('div'); t.className = 'tile'; t.tabIndex = 0; f.el = t;
  t.onclick = () => openLb(i); t.onkeydown = e => e.key === 'Enter' && openLb(i);
  if (f.kind === 'image') {
    const im = fade(lazy(Object.assign(document.createElement('img'), { alt: f.name, decoding: 'async' }), thumbUrl('image', f.src)));
    im.onerror = () => { if (!im.dataset.fb) { im.dataset.fb = 1; im.src = '/media/' + f.src; } };
    t.append(im);
  } else {
    const b = document.createElement('span'); b.className = 'badge'; b.textContent = '▶' + (f.d ? ' ' + dur(f.d) : '');
    let pv, timer;
    if (hasThumb('video')) t.append(fade(lazy(Object.assign(document.createElement('img'), { alt: f.name, decoding: 'async' }), '/thumb/' + f.src)));
    else { const v = document.createElement('video'); v.muted = v.loop = v.playsInline = true; v.preload = 'metadata'; v.onloadedmetadata = () => b.textContent = '▶ ' + dur(v.duration); t.append(fade(lazy(v, '/media/' + f.src + '#t=0.5'))); pv = v; }
    t.append(b);
    t.onmouseenter = () => { timer = setTimeout(() => { // prévia só depois de 250ms de mouse parado
      if (!pv || hasThumb('video')) { pv = document.createElement('video'); pv.muted = pv.loop = pv.playsInline = true; pv.src = '/media/' + f.src; pv.onplaying = () => pv.classList.add('ok'); t.insertBefore(pv, b); pv.tempo = true; }
      pv.play().catch(() => {});
    }, 250); };
    t.onmouseleave = () => { clearTimeout(timer); if (!pv) return; pv.pause(); if (pv.tempo) { pv.remove(); pv = null; } else pv.currentTime = 0.5; };
  }
  const n = document.createElement('span'); n.className = 'name'; n.textContent = f.name; t.append(n);
  return t;
}

// Layout em linhas justificadas (como o Google Fotos): tamanho de cada item é conhecido antes de carregar, então nada se mexe.
function layout() {
  const grid = $('#grid'), W = grid.clientWidth; if (!W) return;
  const gap = 8, H = 100 + (S.dens - 2) * 55; let row = [], sum = 0, y = 0;
  const place = (r, s, last) => {
    let h = (W - gap * (r.length - 1)) / s; if (last && h > H * 1.25) h = H;
    let x = 0; r.forEach(f => { const w = f.ar * h, st = f.el.style; st.left = x + 'px'; st.top = y + 'px'; st.width = w + 'px'; st.height = h + 'px'; x += w + gap; });
    y += h + gap;
  };
  S.list.forEach(f => { row.push(f); sum += f.ar; if (sum * H + gap * (row.length - 1) >= W) { place(row, sum, false); row = []; sum = 0; } });
  if (row.length) place(row, sum, true);
  grid.style.height = Math.max(0, y - gap) + 'px';
}
let raf; new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(layout); }).observe($('#grid'));

// Visualizador
function openLb(i) {
  const n = S.list.length; S.idx = (i + n) % n; const f = S.list[S.idx];
  $('#lb').hidden = false; document.body.style.overflow = 'hidden';
  let el;
  if (f.kind === 'image') {
    el = new Image(); el.decoding = 'async';
    if (hasThumb('image')) { // mostra a miniatura na hora e troca pela original quando terminar de carregar
      el.src = '/thumb/' + f.src; el.className = 'low';
      const full = new Image(); full.onload = () => { if (S.list[S.idx] === f) { el.src = full.src; el.className = ''; } }; full.src = '/media/' + f.src;
    } else el.src = '/media/' + f.src;
    [1, -1].forEach(d => { const o = S.list[(S.idx + d + n) % n]; if (o && o.kind === 'image') new Image().src = '/media/' + o.src; });
  } else {
    el = document.createElement('video'); el.src = '/media/' + f.src; el.controls = el.autoplay = true; el.preload = 'auto';
    el.addEventListener('loadedmetadata', () => el.playbackRate = S.speed);
  }
  $('#stage').replaceChildren(el);
  $('#cap').textContent = `${S.idx + 1}/${n} — ${f.name} (${fmt(f.size)})`;
  $('#speeds').hidden = f.kind !== 'video';
  $('#speeds').innerHTML = [0.5, 1, 1.5, 2].map(s => `<button data-s="${s}" class="${s === S.speed ? 'on' : ''}">${s}x</button>`).join('');
}
const closeLb = () => { $('#lb').hidden = true; $('#stage').replaceChildren(); document.body.style.overflow = ''; };
const vid = () => $('#stage video');
const markSpeed = () => $('#speeds').querySelectorAll('button').forEach(b => b.classList.toggle('on', +b.dataset.s === S.speed));

$('#lb').onclick = e => {
  if (e.target.dataset.s) { S.speed = +e.target.dataset.s; if (vid()) vid().playbackRate = S.speed; markSpeed(); }
  else if (e.target.id === 'close' || e.target.id === 'stage') closeLb();
  else if (e.target.classList.contains('prev')) openLb(S.idx - 1);
  else if (e.target.classList.contains('next')) openLb(S.idx + 1);
};
addEventListener('keydown', e => {
  if ($('#lb').hidden) return;
  const v = vid();
  if (e.key === 'Escape') closeLb();
  else if (e.key === 'ArrowRight') e.shiftKey && v ? v.currentTime += 10 : openLb(S.idx + 1);
  else if (e.key === 'ArrowLeft') e.shiftKey && v ? v.currentTime -= 10 : openLb(S.idx - 1);
  else if (e.key === ' ' && v) { e.preventDefault(); v.paused ? v.play() : v.pause(); }
  else if (e.key === 'f' && v) document.fullscreenElement ? document.exitFullscreen() : v.requestFullscreen();
  else if ((e.key === ']' || e.key === '[') && v) { const L = [0.5, 1, 1.5, 2], i = Math.max(0, Math.min(3, L.indexOf(S.speed) + (e.key === ']' ? 1 : -1))); S.speed = L[i]; v.playbackRate = S.speed; markSpeed(); }
});

// Controles
document.addEventListener('click', e => { const a = e.target.closest('[data-p]'); if (a) go(a.dataset.p); });
$('#filter').onclick = e => { if (!e.target.dataset.v) return; S.filter = e.target.dataset.v; document.querySelectorAll('#filter button').forEach(b => b.classList.toggle('on', b === e.target)); render(); };
$('#q').oninput = e => { S.q = e.target.value; render(); };

// Menu de ordenação próprio
const dd = $('#sort'), ddb = dd.querySelector('.ddb'), ddm = dd.querySelector('.ddm');
const toggleMenu = open => { ddm.hidden = !open; ddb.setAttribute('aria-expanded', open); };
ddb.onclick = e => { e.stopPropagation(); toggleMenu(ddm.hidden); };
ddm.onclick = e => {
  const li = e.target.closest('li'); if (!li) return;
  S.sort = li.dataset.v; ddb.querySelector('span').textContent = li.textContent;
  ddm.querySelectorAll('li').forEach(x => x.classList.toggle('on', x === li)); toggleMenu(false); render();
};
document.addEventListener('click', () => toggleMenu(false));
addEventListener('keydown', e => { if (e.key === 'Escape') toggleMenu(false); });

// Barra de tamanho própria (arrastar ou usar as setas do teclado)
const sl = $('#dens'); let slRaf;
const setDens = v => {
  S.dens = Math.max(2, Math.min(8, v)); sl.style.setProperty('--p', (S.dens - 2) / 6); sl.setAttribute('aria-valuenow', Math.round(S.dens));
  cancelAnimationFrame(slRaf); slRaf = requestAnimationFrame(layout);
};
const fromX = x => { const r = sl.getBoundingClientRect(); return 2 + 6 * Math.min(1, Math.max(0, (x - r.left - 10) / (r.width - 20))); };
sl.onpointerdown = e => { sl.setPointerCapture(e.pointerId); setDens(fromX(e.clientX)); };
sl.onpointermove = e => { if (sl.hasPointerCapture(e.pointerId)) setDens(fromX(e.clientX)); };
sl.onkeydown = e => {
  if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); setDens(S.dens + 0.5); }
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); setDens(S.dens - 0.5); }
};
sl.style.setProperty('--p', (S.dens - 2) / 6);
addEventListener('hashchange', load);
load();