// Seção "TierList" na tela inicial: um cartão com a prévia do 1º slide de cada .pptx
(() => {
  const main = document.querySelector('main'), box = document.createElement('section'); box.hidden = true;
  box.innerHTML = '<style>.th2{font:600 clamp(34px,5vw,64px)/1.05 var(--serif);letter-spacing:-.02em;margin-top:48px}.tsub{color:var(--mute);margin:10px 0 32px}.tprev{position:relative;container-type:inline-size;overflow:hidden;border-radius:var(--r);background:#fff;color:#000;transition:transform .25s}.folder:hover .tprev{transform:translateY(-4px)}.tprev div,.tprev img{position:absolute}.tprev .t{inset:0;display:flex;align-items:center;justify-content:center;text-align:center;white-space:pre-wrap;line-height:1.15}</style><h2 class="th2">TierList</h2><p class="tsub"></p><div class="folders"></div>';
  main.querySelector('#folders').after(box);
  const add = (p, tag = 'div') => p.appendChild(document.createElement(tag));
  const get = async url => { const r = await fetch(url), d = await r.json(); if (!r.ok) throw new Error(d.error); return d; };
  function draw(view, D, q) {
    view.style.aspectRatio = D.cx / D.cy; view.style.background = D.bg || '#fff';
    const pos = (e, x, y, w, h) => Object.assign(e.style, { left: x / D.cx * 100 + '%', top: y / D.cy * 100 + '%', width: w / D.cx * 100 + '%', height: h / D.cy * 100 + '%' });
    const img = (p, m, [l, t, r, b] = [0, 0, 0, 0]) => Object.assign(add(p, 'img'), { src: '/api/tier/media?p=' + encodeURIComponent(m) + q, loading: 'lazy' }).style.cssText = `left:${l}%;top:${t}%;width:${100 - l - r}%;height:${100 - t - b}%`;
    const text = (p, b) => { if (!b?.text) return; const t = add(p); t.className = 't'; t.textContent = b.text; t.style.fontSize = b.size * 12700 / D.cx * 100 + 'cqw'; t.style.color = b.color || ''; };
    if (D.bgMedia) img(view, D.bgMedia);
    for (const it of D.items) {
      if (it.type === 'table') {
        let y = it.y; const total = it.cols.reduce((a, b) => a + b, 0);
        for (const row of it.rows) {
          let x = it.x, c = 0;
          for (const cell of row.cells) {
            const w = it.cols.slice(c, c + cell.span).reduce((a, b) => a + b, 0) / total * it.w;
            if (!cell.skip) { const e = add(view); pos(e, x, y, w, row.h); e.style.background = cell.fill || ''; text(e, cell.body); x += w; }
            c++;
          }
          y += row.h;
        }
        continue;
      }
      const e = add(view); pos(e, it.x, it.y, it.w, it.h); if (it.rot) e.style.rotate = it.rot + 'deg';
      if (it.fill) e.style.background = it.fill;
      if (it.media) { e.style.overflow = 'hidden'; img(e, it.media, it.crop); }
      text(e, it.body);
    }
  }
  let loading = 0;
  async function refresh() {
    const run = ++loading, root = !location.hash.replace(/^#\/?/, '');
    box.hidden = true; if (!root) return;
    const grid = box.querySelector('.folders');
    let files = [], msg = '';
    try { const r = await get('/api/tier/files'); files = r.files; if (!files.length) msg = 'Nenhum .pptx encontrado em ' + r.dir; }
    catch (e) { msg = 'Não foi possível ler a TierList: ' + e.message; }
    if (run !== loading) return;
    grid.textContent = msg; box.hidden = false;
    box.querySelector('.tsub').textContent = files.length === 1 ? '1 arquivo' : files.length + ' arquivos';
    for (const name of files) {
      const a = add(grid, 'a'), view = add(a), title = add(a, 'b'), info = add(a, 'small'), q = '&file=' + encodeURIComponent(name);
      a.className = 'folder'; a.href = '/tierlist.html?file=' + encodeURIComponent(name); view.className = 'tprev'; view.style.aspectRatio = 16 / 9;
      title.textContent = name.replace(/\.pptx$/i, '');
      get('/api/tier/slide?slide=0' + q).then(D => { draw(view, D, q); info.textContent = D.count === 1 ? '1 slide' : D.count + ' slides'; }).catch(e => info.textContent = e.message);
    }
  }
  addEventListener('hashchange', refresh);
  addEventListener('pageshow', refresh); // atualiza a prévia ao voltar do editor
})();