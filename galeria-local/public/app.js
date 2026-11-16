const $ = s => document.querySelector(s);
const S = { sel: new Set(), last: null, path: '', data: null, filter: 'all', sort: 'recent', q: '', list: [], idx: 0, speed: 1, dens: 5 };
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

async function load(keep) {
  const y = scrollY; S.path = decodeURIComponent(location.hash.slice(2));
  $('#stats').textContent = 'Lendo a pasta…';
  const r = await fetch('/api/list?path=' + encodeURIComponent(S.path));
  const d = await r.json();
  if (!r.ok) { $('#title').textContent = 'Pasta indisponível'; $('#stats').textContent = d.error + (d.root ? ' — confira GALLERY_PATH no arquivo .env.' : ''); $('#folders').innerHTML = $('#grid').innerHTML = ''; return; }
  if (!keep) { S.sel.clear(); S.last = null; } S.data = d; render(); scrollTo(0, keep ? y : 0);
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
  const vis = new Set(S.list.map(f => f.path)); S.sel = new Set([...S.sel].filter(p => vis.has(p))); S.last = null;
  const grid = $('#grid'); grid.innerHTML = '';
  S.list.forEach((f, i) => { f.ar = Math.min(3, Math.max(0.4, f.w && f.h ? f.w / f.h : 1.5)); grid.append(tile(f, i)); });
  layout(); paintSel();
  const e = $('#empty'); e.hidden = folders.length || S.list.length;
  e.textContent = q || S.filter !== 'all' ? 'Nada encontrado com esses filtros.' : 'Esta pasta está vazia. Coloque fotos e vídeos nela e atualize a página.';
}

function tile(f, i) {
  const t = document.createElement('div'); t.className = 'tile'; t.tabIndex = 0; f.el = t;
  t.onclick = e => { if (e.target.closest('.chk') || S.sel.size) toggleSel(i, e.shiftKey); else openLb(i); };
  t.onkeydown = e => { if (e.key === 'Enter') openLb(i); else if (e.key === ' ') { e.preventDefault(); toggleSel(i); } };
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
  t.insertAdjacentHTML('beforeend', '<span class="chk" role="checkbox" title="Selecionar"><svg viewBox="0 0 12 12"><path d="M2 6.5l2.5 2.5L10 3.5"/></svg></span>');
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
  else if (e.target.id === 'lbMove') openMove([S.list[S.idx].path]);
  else if (e.target.id === 'lbDel') delOne();
  else if (e.target.id === 'close' || e.target.id === 'stage') closeLb();
  else if (e.target.classList.contains('prev')) openLb(S.idx - 1);
  else if (e.target.classList.contains('next')) openLb(S.idx + 1);
};
addEventListener('keydown', e => {
  if ($('#lb').hidden || $('.modal:not([hidden])')) return;
  const v = vid();
  if (e.key === 'Escape') closeLb();
  else if (e.key === 'Delete') delOne();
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
addEventListener('hashchange', () => load());

// ---------- Envio de arquivos (escolher, arrastar ou colar) ----------
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'image/avif': 'avif', 'image/bmp': 'bmp', 'image/svg+xml': 'svg', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'video/ogg': 'ogv', 'video/x-matroska': 'mkv' };
const OKEXT = /\.(jpe?g|png|gif|webp|avif|bmp|svg|mp4|webm|mov|m4v|ogv|mkv)$/i;
const up = { items: [], busy: false };
const upOpen = () => !$('#up').hidden;
const stamp = () => new Date().toISOString().replace(/\D/g, '').slice(0, 14);
const toast = (msg, act) => {
  const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(t.tm);
  if (act) { const b = document.createElement('button'); b.textContent = act.label; b.onclick = () => { t.hidden = true; act.fn(); }; t.append(b); }
  t.tm = setTimeout(() => t.hidden = true, act ? 10000 : 3500);
};

function addFiles(list) {
  let skipped = 0;
  for (const f of list) {
    let name = f.name || '';
    if (!OKEXT.test(name)) { const ext = EXT[f.type]; if (!ext) { skipped++; continue; } name = (name.replace(/\.[^.]*$/, '') || 'colado') + '.' + ext; }
    if (/^image\.\w+$/i.test(name)) name = 'colado-' + stamp() + name.slice(5); // prints e imagens coladas chegam como "image.png"
    up.items.push({ file: f, name, status: 'wait' });
  }
  $('#upMsg').textContent = skipped ? `${skipped} arquivo(s) ignorado(s): só fotos e vídeos.` : '';
  renderItems();
}

function renderItems() {
  const ul = $('#items'); ul.innerHTML = '';
  up.items.forEach((it, i) => {
    const li = document.createElement('li'); it.el = li;
    const isImg = it.file.type.startsWith('image/');
    const th = document.createElement(isImg ? 'img' : 'div'); th.className = 'th';
    if (isImg) { it.url ||= URL.createObjectURL(it.file); th.src = it.url; th.alt = ''; } else th.textContent = '▶';
    const nm = document.createElement('div'); nm.className = 'nm';
    nm.innerHTML = `<span>${esc(it.name)}</span><small>${fmt(it.file.size)}</small>`;
    const x = document.createElement('button'); x.className = 'x'; x.textContent = '✕'; x.title = 'Remover'; x.disabled = up.busy;
    x.onclick = () => { if (it.url) URL.revokeObjectURL(it.url); up.items.splice(i, 1); renderItems(); };
    const pg = document.createElement('i'); pg.className = 'prog';
    li.append(th, nm, x, pg); ul.append(li);
  });
  $('#upGo').disabled = up.busy || !up.items.length;
  $('#upGo').textContent = up.items.length > 1 ? `Salvar ${up.items.length} arquivos` : 'Salvar';
}
const paint = (it, text, cls) => { const s = it.el?.querySelector('small'); if (s) { s.textContent = text; s.className = cls || ''; } if (it.el) it.el.querySelector('.prog').style.width = ((it.pct || 0) * 100) + '%'; };

function openUp(files) {
  const d = S.data; $('#dest').textContent = d ? (S.path ? d.root + '/' + S.path : d.root) : '';
  $('#up').hidden = false; if (files?.length) addFiles(files); else renderItems();
}
function closeUp() { if (up.busy) return; up.items.forEach(i => i.url && URL.revokeObjectURL(i.url)); up.items = []; $('#up').hidden = true; $('#sub').value = ''; $('#upMsg').textContent = ''; }

const send = it => new Promise(done => {
  const x = new XMLHttpRequest();
  x.open('POST', '/api/upload?' + new URLSearchParams({ path: S.path, sub: $('#sub').value.trim(), name: it.name }));
  x.setRequestHeader('X-Gallery', '1');
  x.upload.onprogress = e => { it.pct = e.loaded / e.total; paint(it, `Enviando ${Math.round(it.pct * 100)}%`); };
  x.onload = () => {
    if (x.status === 200) { it.status = 'ok'; it.pct = 1; paint(it, 'Salvo ✓', 'okk'); }
    else { it.status = 'err'; let m = 'Falha no envio'; try { m = JSON.parse(x.responseText).error || m; } catch {} paint(it, m, 'err'); }
    done();
  };
  x.onerror = () => { it.status = 'err'; paint(it, 'Sem conexão com o servidor', 'err'); done(); };
  x.send(it.file);
});

async function saveAll() {
  up.busy = true; renderItems(); $('#upCancel').disabled = true; $('#upMsg').textContent = 'Enviando…';
  for (const it of up.items) { it.pct = 0; await send(it); }
  const ok = up.items.filter(i => i.status === 'ok').length, bad = up.items.length - ok;
  up.busy = false; $('#upCancel').disabled = false; $('#upGo').disabled = !bad;
  if (ok) { await load(); toast(pl(ok, 'arquivo salvo', 'arquivos salvos') + ' na galeria'); }
  if (!bad) closeUp();
  else { up.items = up.items.filter(i => i.status === 'err'); up.items.forEach(i => i.status = 'wait'); renderItems(); $('#upMsg').textContent = `${pl(bad, 'arquivo falhou', 'arquivos falharam')}. Tente de novo.`; }
}

$('#upBtn').onclick = () => openUp([]);
$('#upCancel').onclick = closeUp;
$('#upGo').onclick = saveAll;
$('#up').onclick = e => { if (e.target.id === 'up') closeUp(); };
$('#drop').onclick = () => $('#file').click();
$('#drop').onkeydown = e => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), $('#file').click());
$('#file').onchange = e => { addFiles([...e.target.files]); e.target.value = ''; };
['dragenter', 'dragover'].forEach(t => $('#drop').addEventListener(t, e => { e.preventDefault(); $('#drop').classList.add('over'); }));
['dragleave', 'drop'].forEach(t => $('#drop').addEventListener(t, () => $('#drop').classList.remove('over')));
const hasFiles = e => e.dataTransfer?.types?.includes('Files');
addEventListener('dragover', e => hasFiles(e) && e.preventDefault());
addEventListener('drop', e => { if (!hasFiles(e)) return; e.preventDefault(); if (up.busy) return; if (upOpen()) addFiles([...e.dataTransfer.files]); else openUp([...e.dataTransfer.files]); });
addEventListener('paste', e => { // Ctrl+V com imagem ou arquivo copiado: abre o envio já com o arquivo
  const files = [...(e.clipboardData?.files || [])]; if (!files.length || up.busy) return;
  e.preventDefault(); if (upOpen()) addFiles(files); else openUp(files);
});
addEventListener('keydown', e => { if (e.key === 'Escape' && upOpen()) closeUp(); });

// ---------- Seleção, exclusão (com lixeira) e mover ----------
const api = async (url, body) => {
  const r = await fetch(url, { method: 'POST', headers: { 'X-Gallery': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || 'Falha na operação'); return d;
};
function paintSel() {
  S.list.forEach(f => f.el.classList.toggle('sel', S.sel.has(f.path)));
  $('#grid').classList.toggle('sel-on', S.sel.size > 0);
  $('#selbar').hidden = !S.sel.size; $('#selN').textContent = pl(S.sel.size, 'selecionado', 'selecionados');
}
function toggleSel(i, range) { // Shift+clique seleciona o intervalo
  const f = S.list[i];
  if (range && S.last != null && S.list[S.last]) { for (let k = Math.min(S.last, i); k <= Math.max(S.last, i); k++) S.sel.add(S.list[k].path); }
  else if (S.sel.has(f.path)) S.sel.delete(f.path); else S.sel.add(f.path);
  S.last = i; paintSel();
}

async function deleteFiles(paths) {
  try {
    const d = await api('/api/delete', { paths }), ids = d.done.map(x => x.id);
    S.sel.clear(); await load(true);
    let msg = ids.length ? pl(ids.length, 'arquivo movido', 'arquivos movidos') + ' para a lixeira' : 'Nada foi excluído';
    if (d.failed.length) msg += ` · ${d.failed.length} falhou (${d.failed[0].error})`;
    toast(msg, ids.length && { label: 'Desfazer', fn: async () => { try { await api('/api/restore', { ids }); await load(true); toast('Restaurado ✓'); } catch (e) { toast(e.message); } } });
    return ids.length;
  } catch (e) { toast(e.message); return 0; }
}
async function delOne() {
  const i = S.idx, f = S.list[i]; if (!f) return;
  if (await deleteFiles([f.path])) S.list.length ? openLb(Math.min(i, S.list.length - 1)) : closeLb();
}

// Seletor de pasta de destino
const mv = { paths: [], dir: '' }, mvOpen = () => !$('#mv').hidden;
const mvLabel = () => [S.data.root, ...mv.dir.split('/'), $('#mvNew').value.trim()].filter(Boolean).join(' / ');
function mvUpdate() { $('#mvDest').textContent = mvLabel(); $('#mvGo').disabled = mv.dir === S.path && !$('#mvNew').value.trim(); }
async function mvBrowse(dir) {
  mv.dir = dir; const parts = dir.split('/').filter(Boolean);
  $('#mvCrumbs').innerHTML = [`<a data-d="">${esc(S.data.root)}</a>`, ...parts.map((p, i) => `<i>/</i><a data-d="${esc(parts.slice(0, i + 1).join('/'))}">${esc(p)}</a>`)].join('');
  mvUpdate();
  try {
    const d = await (await fetch('/api/dirs?path=' + encodeURIComponent(dir))).json();
    if (mv.dir !== dir) return; $('#mvList').innerHTML = (d.dirs || []).map(n => `<li data-d="${esc(dir ? dir + '/' + n : n)}"><span>${esc(n)}</span></li>`).join('');
  } catch { $('#mvList').innerHTML = ''; }
}
function openMove(paths) {
  if (!paths.length) return; mv.paths = paths; $('#mvCount').textContent = pl(paths.length, 'arquivo', 'arquivos');
  $('#mvNew').value = ''; $('#mvMsg').textContent = ''; $('#mv').hidden = false; mvBrowse(S.path);
}
const closeMv = () => { $('#mv').hidden = true; };
async function confirmMove() {
  $('#mvGo').disabled = true; $('#mvMsg').textContent = 'Movendo…';
  const lbIdx = $('#lb').hidden ? null : S.idx;
  try {
    const d = await api('/api/move', { paths: mv.paths, dest: mv.dir, newFolder: $('#mvNew').value.trim() });
    closeMv(); S.sel.clear(); await load(true);
    if (lbIdx !== null) S.list.length ? openLb(Math.min(lbIdx, S.list.length - 1)) : closeLb();
    toast(d.moved ? `${pl(d.moved, 'arquivo movido', 'arquivos movidos')} para ${d.dest || S.data.root}` + (d.failed.length ? ` · ${d.failed.length} falhou` : '') : (d.failed[0]?.error || 'Nada foi movido'));
  } catch (e) { $('#mvMsg').textContent = e.message; mvUpdate(); }
}
$('#mvCrumbs').onclick = e => { const a = e.target.closest('[data-d]'); if (a) mvBrowse(a.dataset.d); };
$('#mvList').onclick = e => { const li = e.target.closest('[data-d]'); if (li) mvBrowse(li.dataset.d); };
$('#mvNew').oninput = mvUpdate;
$('#mvGo').onclick = confirmMove; $('#mvCancel').onclick = closeMv;
$('#mv').onclick = e => { if (e.target.id === 'mv') closeMv(); };

$('#selAll').onclick = () => { S.list.forEach(f => S.sel.add(f.path)); paintSel(); };
$('#selClear').onclick = () => { S.sel.clear(); paintSel(); };
$('#selMove').onclick = () => openMove([...S.sel]);
$('#selDel').onclick = () => deleteFiles([...S.sel]);
addEventListener('keydown', e => {
  if (e.key === 'Escape' && mvOpen()) return closeMv();
  if ($('.modal:not([hidden])') || !$('#lb').hidden || e.target.matches?.('input,textarea')) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); S.list.forEach(f => S.sel.add(f.path)); paintSel(); }
  else if (e.key === 'Escape' && S.sel.size) { S.sel.clear(); paintSel(); }
  else if (e.key === 'Delete' && S.sel.size) deleteFiles([...S.sel]);
});

load();