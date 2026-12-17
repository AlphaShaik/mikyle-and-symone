const $ = id => document.getElementById(id);
const root = document.documentElement;
const fine = matchMedia('(pointer: fine)').matches;
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ============ album ============ */
let photos = [], owner = false;
const shown = new Set(), shapes = new Map();

const fromUpload = p => ({ id: p.id, small: `photos/${p.id}-small.jpg`, full: `photos/${p.id}.jpg`, ar: p.w / p.h });
const fromDrive = p => ({ id: p.id, small: `https://lh3.googleusercontent.com/d/${p.id}=w1000`, full: `https://lh3.googleusercontent.com/d/${p.id}=w2400`, ar: p.w ? p.w / p.h : shapes.get(p.id) || 1.5 });

async function api(path, body, headers = {}) {
  let res;
  try { res = await fetch('api/' + path, { method: 'POST', headers: { 'X-Album': '1', ...headers }, body }); }
  catch { throw new Error('The album helper has stopped. Open “Start album” again, then reload this page.'); }
  if (path === 'convert' && res.ok) return res.blob();
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Something went wrong. Reload the page and try again.');
  return data;
}

/* On your computer the helper answers; on the published site only album.json exists. */
async function start() {
  let album = null;
  if (['localhost', '127.0.0.1'].includes(location.hostname)) {
    const res = await fetch('api/album').catch(() => null);
    if (res?.ok) { album = await res.json(); owner = true; }
  }
  if (!album) album = await fetch('album.json', { cache: 'no-cache' }).then(r => r.json()).catch(() => ({ title: 'The Proposal', caption: '', uploads: [], drivePhotos: [] }));
  root.classList.toggle('is-owner', owner);
  if (owner) setUpOwner();
  render(album);
}

function render(album) {
  photos = [...album.uploads.map(fromUpload), ...album.drivePhotos.map(fromDrive)];
  for (const [el, text] of [[$('title'), album.title], [$('caption'), album.caption]])
    if (document.activeElement !== el) el.textContent = text;
  document.title = album.title;
  $('caption').hidden = !owner && !album.caption;

  const chosen = (album.cover || []).map(id => photos.find(p => p.id === id)).filter(Boolean);
  const cover = [...new Set([...chosen, ...photos])].slice(0, 3);
  const any = photos.length > 0;
  root.classList.toggle('no-photos', !any);
  $('gallery').hidden = $('seeWrap').hidden = !any;
  const folder = /^https:\/\/drive\.google\.com\//.test(album.download || '') ? album.download : null;
  $('downloadWrap').hidden = !folder;
  if (folder) $('download').href = folder;
  $('soon').hidden = any || owner;
  $('gallery').replaceChildren(...photos.map(tile));
  $('pile').replaceChildren(...cover.map(p => {
    const d = document.createElement('div'); d.className = 'print';
    d.append(image(p.small, '')); return d;
  }));

  if (owner) {
    $('driveNew').hidden = !!album.drive; $('driveOn').hidden = !album.drive;
    const n = album.drivePhotos.length;
    if (album.drive) { $('driveInfo').textContent = `Linked. Showing ${n} ${n === 1 ? 'photo' : 'photos'} from your folder.`; $('link').value = album.drive.link; }
  }
}

/* Google sometimes refuses a burst of requests, so try its other address once. */
function retry(img) {
  img.addEventListener('error', () => {
    const m = img.src.match(/googleusercontent\.com\/d\/([\w-]+)=w(\d+)/);
    if (m) setTimeout(() => { img.src = `https://drive.google.com/thumbnail?id=${m[1]}&sz=w${m[2]}`; }, 600);
  });
  return img;
}
function image(src, alt) {
  const img = retry(new Image()); img.referrerPolicy = 'no-referrer'; img.alt = alt; img.draggable = false; img.src = src; return img;
}

function tile(p, i) {
  const el = document.createElement('figure'); el.className = 'tile'; el.style.setProperty('--ar', p.ar);
  const open = document.createElement('button'); open.className = 'open'; open.dataset.cursor = 'Open';
  const img = retry(new Image()); img.loading = 'lazy'; img.referrerPolicy = 'no-referrer'; img.alt = `Photo ${i + 1} of ${photos.length}`; img.draggable = false;
  img.onload = () => { p.ar = img.naturalWidth / img.naturalHeight; shapes.set(p.id, p.ar); el.style.setProperty('--ar', p.ar); };
  img.src = p.small;
  open.append(img); open.onclick = () => openBox(i, open); el.append(open);
  if (owner) {
    const rm = document.createElement('button'); rm.className = 'remove'; rm.textContent = 'Remove'; rm.setAttribute('aria-label', `Remove photo ${i + 1}`);
    rm.onclick = () => act(rm, async () => { render(await api('remove', JSON.stringify({ id: p.id }))); toast('Photo removed from the album.'); });
    el.append(rm);
  }
  if (fine && !reduce) {
    el.onpointermove = e => {
      const r = el.getBoundingClientRect(); el.classList.add('is-tilting');
      el.style.setProperty('--ry', ((e.clientX - r.left) / r.width - .5) * 7 + 'deg');
      el.style.setProperty('--rx', (.5 - (e.clientY - r.top) / r.height) * 7 + 'deg');
    };
    el.onpointerleave = () => { el.classList.remove('is-tilting'); el.style.setProperty('--rx', '0deg'); el.style.setProperty('--ry', '0deg'); };
  }
  if (shown.has(p.id)) el.classList.add('is-in'); else { el.dataset.id = p.id; io.observe(el); }
  return el;
}
const io = new IntersectionObserver(es => es.forEach(e => {
  if (!e.isIntersecting) return;
  io.unobserve(e.target); shown.add(e.target.dataset.id); e.target.classList.add('is-in');
}), { threshold: .05 });

/* ============ owner tools ============ */
let toastTimer;
function toast(text, stay = false) {
  $('toast').textContent = text; $('toast').classList.add('is-on'); clearTimeout(toastTimer);
  if (!stay) toastTimer = setTimeout(() => $('toast').classList.remove('is-on'), 3500 + text.length * 40);
}
async function act(btn, job) {
  btn.disabled = true;
  try { await job(); } catch (err) { toast(err.message); }
  btn.disabled = false;
}

/* Photos are redrawn at web size, which also drops the GPS location phones store in them. */
async function shrink(bitmap, max, quality) {
  const k = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const c = document.createElement('canvas'); c.width = Math.round(bitmap.width * k); c.height = Math.round(bitmap.height * k);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(bitmap, 0, 0, c.width, c.height);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', quality));
  return { blob, w: c.width, h: c.height };
}
async function uploadOne(file) {
  let bmp;
  try { bmp = await createImageBitmap(file); }
  catch { bmp = await createImageBitmap(await api('convert', file)); }
  const full = await shrink(bmp, 2400, .88), small = await shrink(bmp, 1000, .82); bmp.close();
  return api('upload', new Blob([full.blob, small.blob]), { 'X-Full-Length': full.blob.size, 'X-Width': full.w, 'X-Height': full.h });
}
let busy = false;
async function upload(list) {
  const files = [...list].filter(f => f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name));
  if (!files.length) return toast('Those aren’t photos. Choose image files such as JPEG, PNG or HEIC.');
  if (busy) return toast('Still adding the last photos. Try again in a moment.');
  busy = true;
  let album, failed = [], reason = '';
  for (const [i, f] of files.entries()) {
    toast(`Adding photo ${i + 1} of ${files.length}…`, true);
    try { album = await uploadOne(f); } catch (err) { failed.push(f.name); reason = err.message; }
  }
  busy = false;
  if (album) render(album);
  const ok = files.length - failed.length;
  toast((ok ? `Added ${ok} ${ok === 1 ? 'photo' : 'photos'}. ` : '') + (failed.length ? `Couldn’t add ${failed.slice(0, 3).join(', ')}${failed.length > 3 ? ` and ${failed.length - 3} more` : ''}. ${reason}` : ''));
  if (ok) $('gallery').scrollIntoView();
}

function setUpOwner() {
  $('title').dataset.placeholder = 'The Proposal';
  $('caption').dataset.placeholder = 'Click to add names, a date or a place';
  for (const [el, label] of [[$('title'), 'Album title'], [$('caption'), 'Caption']]) {
    el.contentEditable = 'true'; el.setAttribute('role', 'textbox'); el.setAttribute('aria-label', label); el.spellcheck = false;
    let before;
    el.onfocus = () => { before = el.textContent; };
    el.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); el.blur(); } };
    el.onpaste = e => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain').replace(/\s+/g, ' ')); };
    el.onblur = async () => {
      if (el.textContent === before) return;
      try { const a = await api('text', JSON.stringify({ title: $('title').textContent, caption: $('caption').textContent })); $('title').textContent = document.title = a.title; $('caption').textContent = a.caption; toast('Saved.'); }
      catch (err) { toast(err.message); }
    };
  }
  $('files').onchange = e => { upload(e.target.files); e.target.value = ''; };

  const linkFolder = async () => {
    toast('Reading your Drive folder…', true);
    const before = photos.length, album = await api('drive', JSON.stringify({ link: $('link').value }));
    render(album);
    const n = album.drivePhotos.length, added = photos.length - before;
    const skip = album.skipped ? ` ${album.skipped} other ${album.skipped === 1 ? 'file was' : 'files were'} skipped because only photos are shown.` : '';
    return { n, added, skip };
  };
  $('driveForm').onsubmit = e => {
    e.preventDefault();
    if (!$('link').value.trim()) { $('link').focus(); return toast('Paste your Drive folder link first.'); }
    act(e.submitter || $('link'), async () => { const r = await linkFolder(); toast(`Folder linked with ${r.n} ${r.n === 1 ? 'photo' : 'photos'}.${r.skip}`); $('gallery').scrollIntoView(); });
  };
  $('sync').onclick = e => act(e.currentTarget, async () => { const r = await linkFolder(); toast(r.added > 0 ? `Found ${r.added} new.` : 'The album matches your folder.'); });
  $('unlink').onclick = e => act(e.currentTarget, async () => { render(await api('unlink')); $('link').value = ''; toast('Folder unlinked. Your photos are still in Drive.'); });

  const hasFiles = e => e.dataTransfer?.types.includes('Files');
  addEventListener('dragover', e => { if (hasFiles(e)) { e.preventDefault(); $('dropping').classList.add('is-on'); } });
  addEventListener('dragleave', e => { if (!e.relatedTarget) $('dropping').classList.remove('is-on'); });
  addEventListener('drop', e => { $('dropping').classList.remove('is-on'); if (hasFiles(e)) { e.preventDefault(); upload(e.dataTransfer.files); } });
}

/* ============ viewer ============ */
let at = 0, opener = null;
function showPhoto(i) {
  at = (i + photos.length) % photos.length;
  const p = photos[at], img = image(p.small, `Photo ${at + 1} of ${photos.length}`);
  img.id = 'boxImg'; $('boxImg').replaceWith(img);
  const big = image(p.full, ''); big.onload = () => { if (photos[at] === p) img.src = p.full; };
  $('boxCount').textContent = `${at + 1} / ${photos.length}`;
  if (photos.length > 1) image(photos[(at + 1) % photos.length].full, '');
}
function openBox(i, from) {
  opener = from; $('box').hidden = false; $('page').inert = true; document.body.style.overflow = 'hidden';
  $('boxPrev').hidden = $('boxNext').hidden = photos.length < 2;
  showPhoto(i); $('boxClose').focus({ focusVisible: false });
}
function closeBox() { $('box').hidden = true; $('page').inert = false; document.body.style.overflow = ''; opener?.focus({ preventScroll: true, focusVisible: false }); }
$('boxClose').onclick = closeBox;
$('boxPrev').onclick = () => showPhoto(at - 1);
$('boxNext').onclick = () => showPhoto(at + 1);
addEventListener('keydown', e => {
  if ($('box').hidden) return;
  if (e.key === 'Escape') closeBox();
  if (photos.length > 1 && e.key === 'ArrowLeft') showPhoto(at - 1);
  if (photos.length > 1 && e.key === 'ArrowRight') showPhoto(at + 1);
});
let sx = null, sy = 0, swiped = false;
$('box').addEventListener('touchstart', e => { swiped = false; sx = e.touches.length === 1 ? e.touches[0].clientX : null; sy = e.touches[0].clientY; }, { passive: true });
$('box').addEventListener('touchend', e => {
  if (sx === null || photos.length < 2) return;
  const t = e.changedTouches[0], d = t.clientX - sx;
  if (Math.abs(d) > 50 && Math.abs(d) > Math.abs(t.clientY - sy)) { swiped = true; showPhoto(at + (d < 0 ? 1 : -1)); }
});
$('box').addEventListener('click', e => { if (e.target === $('box') && !swiped) closeBox(); });

/* ============ pointer, cursor, magnets, hero prints ============ */
const P = { x: innerWidth / 2, y: innerHeight * .4, px: 0, py: 0, vx: 0, vy: 0, moved: false };
const setP = (x, y) => { P.x = x; P.y = y; P.moved = true; if (fine) root.classList.add('js-cursor'); };
addEventListener('pointermove', e => setP(e.clientX, e.clientY), { passive: true });
addEventListener('touchmove', e => { const t = e.touches[0]; if (t) setP(t.clientX, t.clientY); }, { passive: true });

const dot = document.querySelector('.c-dot'), ring = document.querySelector('.c-ring'), ringText = ring.firstElementChild;
const R = { x: P.x, y: P.y }; let hover = null;
document.addEventListener('pointerover', e => { hover = e.target.closest('a, button, label.btn'); });
function updateCursor() {
  if (!fine) return;
  R.x += (P.x - R.x) * .2; R.y += (P.y - R.y) * .2;
  dot.style.transform = `translate3d(${P.x}px,${P.y}px,0)`; ring.style.transform = `translate3d(${R.x}px,${R.y}px,0)`;
  const live = hover?.isConnected && !(hover.closest('#page') && $('page').inert) ? hover : null, label = live?.dataset.cursor;
  ring.classList.toggle('is-label', !!label); ring.classList.toggle('is-hover', !!live && !label);
  if (label) ringText.textContent = label;
}
const mags = [...document.querySelectorAll('[data-magnetic]')].map(el => ({ el, x: 0, y: 0 }));
const cap = v => Math.max(-6, Math.min(6, v));
function updateMagnets() {
  if (!fine || reduce || scrollY > innerHeight) return;
  for (const m of mags) {
    const r = m.el.getBoundingClientRect(), dx = P.x - (r.left + r.width / 2 - m.x), dy = P.y - (r.top + r.height / 2 - m.y);
    const near = Math.hypot(dx, dy) < r.width / 2 + 50;
    m.x += ((near ? cap(dx * .2) : 0) - m.x) * .18; m.y += ((near ? cap(dy * .25) : 0) - m.y) * .18;
    m.el.style.transform = `translate3d(${m.x.toFixed(2)}px,${m.y.toFixed(2)}px,0)`;
  }
}
const depth = [14, 30, 46], pile = { x: 0, y: 0 };
function updatePile(t) {
  if (reduce || scrollY > innerHeight * 1.5) return;
  const tx = fine ? P.x / innerWidth - .5 : 0, ty = fine ? P.y / innerHeight - .5 : 0;
  pile.x += (tx - pile.x) * .07; pile.y += (ty - pile.y) * .07;
  [...$('pile').children].forEach((el, i) => {
    el.style.transform = `translate3d(${(-pile.x * depth[i]).toFixed(2)}px,${(-pile.y * depth[i] + Math.sin(t * .7 + i * 2) * 5).toFixed(2)}px,0)`;
  });
}

/* ============ liquid dusk background ============ */
let liquidTick = () => {};
async function liquid() {
  const THREE = await import('https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js');
  const canvas = $('liquid');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5)); renderer.setSize(innerWidth, innerHeight, false);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), quad = new THREE.PlaneGeometry(2, 2);
  const vertexShader = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
  const opts = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
  let SW, SH, a, b;
  const targets = () => {
    const r = innerWidth / innerHeight; SW = r >= 1 ? 320 : Math.round(320 * r); SH = r >= 1 ? Math.round(320 / r) : 320;
    a?.dispose(); b?.dispose(); a = new THREE.WebGLRenderTarget(SW, SH, opts); b = new THREE.WebGLRenderTarget(SW, SH, opts);
  };
  targets();
  const sim = new THREE.ShaderMaterial({
    uniforms: { prev: { value: null }, texel: { value: new THREE.Vector2() }, drop: { value: new THREE.Vector3(-9, -9, 0) }, radius: { value: .02 }, aspect: { value: 1 } }, vertexShader,
    fragmentShader: `
      uniform sampler2D prev; uniform vec2 texel; uniform vec3 drop; uniform float radius; uniform float aspect; varying vec2 vUv;
      void main(){
        vec4 s = texture2D(prev, vUv);
        float avg = (texture2D(prev, vUv + vec2(texel.x,0.)).r + texture2D(prev, vUv - vec2(texel.x,0.)).r
                   + texture2D(prev, vUv + vec2(0.,texel.y)).r + texture2D(prev, vUv - vec2(0.,texel.y)).r) * .25;
        float vel = (s.g + (avg - s.r) * 2.0) * 0.985;
        float h = (s.r + vel) * 0.997;
        vec2 d = vUv - drop.xy; d.x *= aspect; float l = length(d);
        if (l < radius) h += drop.z * (0.5 + 0.5 * cos(3.14159 * l / radius));
        gl_FragColor = vec4(clamp(h, -1., 1.), clamp(vel, -1., 1.), 0., 1.);
      }`
  });
  const view = new THREE.ShaderMaterial({
    uniforms: { ripple: { value: null }, texel: { value: new THREE.Vector2() }, time: { value: 0 }, aspect: { value: 1 }, scroll: { value: 0 } }, vertexShader,
    fragmentShader: `
      uniform sampler2D ripple; uniform vec2 texel; uniform float time; uniform float aspect; uniform float scroll; varying vec2 vUv;
      float H(vec2 p){ return texture2D(ripple, p).r; }
      float blob(vec2 p, vec2 c, float s){ vec2 d = p - c; return exp(-dot(d,d) * s); }
      float hash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
      void main(){
        vec2 e = texel * 1.5;
        vec2 n = vec2(H(vUv - vec2(e.x,0.)) - H(vUv + vec2(e.x,0.)), H(vUv - vec2(0.,e.y)) - H(vUv + vec2(0.,e.y)));
        vec2 uv = vUv + n * 0.4, p = vec2(uv.x * aspect, uv.y);
        float t = time * 0.08, y = uv.y + 0.07 * sin(uv.x * 3.0 + t * 2.0) + scroll * 0.35;
        vec3 sky = vec3(0.945, 0.915, 0.870), rose = vec3(0.900, 0.835, 0.755), gold = vec3(0.820, 0.715, 0.605);
        vec3 col = mix(gold, rose, smoothstep(0.0, 0.5, y));
        col = mix(col, sky, smoothstep(0.45, 1.15, y));
        col = mix(col, vec3(0.970, 0.915, 0.840), 0.65 * blob(p, vec2(aspect * (0.72 + 0.06 * sin(t)), 0.30 + 0.05 * cos(t * 1.4)), 5.0));
        col = mix(col, vec3(0.850, 0.745, 0.655), 0.45 * blob(p, vec2(aspect * (0.15 + 0.08 * cos(t * .9)), 0.65), 4.0));
        float l = dot(n, normalize(vec2(-0.55, 0.85)));
        col += vec3(0.14, 0.13, 0.11) * clamp(l * 9.0, 0.0, 1.0);
        col -= vec3(0.09, 0.11, 0.13) * clamp(-l * 9.0, 0.0, 1.0);
        col += (hash(vUv * 517.0 + fract(time * 0.37) * 61.0) - 0.5) * 0.02;
        gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
      }`
  });
  const simScene = new THREE.Scene(), viewScene = new THREE.Scene();
  simScene.add(new THREE.Mesh(quad, sim)); viewScene.add(new THREE.Mesh(quad, view));
  const step = (u, v, s, r = .022) => {
    const q = sim.uniforms; q.prev.value = a.texture; q.texel.value.set(1 / SW, 1 / SH); q.aspect.value = innerWidth / innerHeight; q.drop.value.set(u, v, s); q.radius.value = r;
    renderer.setRenderTarget(b); renderer.render(simScene, cam); [a, b] = [b, a];
  };
  let splash = null, last = null, drip = 1;
  addEventListener('pointerdown', e => { if (!e.target.closest('a, button, input, label, [contenteditable], .box')) splash = [e.clientX / innerWidth, 1 - e.clientY / innerHeight]; });
  addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight, false); targets(); if (reduce) liquidTick(0, 0); });
  liquidTick = (dt, t) => {
    if (!reduce) {
      if (splash) { step(...splash, .35, .05); splash = null; }
      if (P.moved) {
        const u = P.x / innerWidth, v = 1 - P.y / innerHeight, s = .015 + Math.min(Math.hypot(P.vx, P.vy) / 40, 1) * .05;
        if (last) step((u + last[0]) / 2, (v + last[1]) / 2, s);
        step(u, v, s); last = [u, v];
      } else { step(-9, -9, 0); step(-9, -9, 0); last = null; }
      if ((drip -= dt) < 0) { drip = 1.4 + Math.random() * 2; step(Math.random(), Math.random(), .04, .015); }
    }
    const q = view.uniforms; q.ripple.value = a.texture; q.texel.value.set(1 / SW, 1 / SH); q.time.value = reduce ? 0 : t; q.aspect.value = innerWidth / innerHeight;
    q.scroll.value = scrollY / Math.max(root.scrollHeight - innerHeight, 1);
    renderer.setRenderTarget(null); renderer.render(viewScene, cam);
  };
}
liquid().catch(() => { $('liquid').remove(); });   // the CSS gradient stays as the background

/* ============ one loop ============ */
let lastT = performance.now();
function loop(now) {
  const dt = Math.min((now - lastT) / 1000, .05); lastT = now;
  P.vx = P.x - P.px; P.vy = P.y - P.py; P.px = P.x; P.py = P.y;
  updateCursor(); updateMagnets(); updatePile(now / 1000);
  if ($('box').hidden) liquidTick(dt, now / 1000);
  P.moved = false; requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
start();
