/* Food Log app screens. Data math lives in core.js (window.FL). */
(function () {
  'use strict';
  const C = window.FL;
  const { NUTS, NK, NUT, fmtQty, parseQty, round, plural } = C;
  const VERSION = '1.0';
  const LSKEY = 'foodlog.v1';
  const FORCEKEY = 'foodlog.forceApp';
  const QRKEY = 'foodlog.hideQR';
  const IDB_NAME = 'foodlog-db';

  const ua = navigator.userAgent || '';
  const ENV = {
    ios: /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1),
    android: /Android/.test(ua),
    standalone: window.navigator.standalone === true || !!(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches),
    web: /^https?:$/.test(location.protocol)
  };

  let MODE = 'app';
  let S = null;
  const HEALTH = { ls: null, idb: null, persisted: null, sw: 'checking' };
  const UI = {
    tab: 'today', date: null, datePicked: false,
    stacks: { today: [], foods: [], body: [], trends: [], more: [] },
    sheet: null, q: '', filter: 'all',
    wDate: null, wRange: 30, kRange: 30, siteRange: 'all', pt: {}, toast: null, swUpdate: false
  };

  Object.defineProperty(UI, 'draft', {
    get() { const st = UI.stacks[UI.tab]; const t = st[st.length - 1]; return t && t.draft ? t.draft : null; },
    set(v) { const st = UI.stacks[UI.tab]; const t = st[st.length - 1]; if (t) t.draft = v; }
  });

  /* ------------------------------------------------------------------ helpers */
  const h = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const today = () => C.ymd(new Date());
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  function prettyDate(d, withWd) {
    const x = C.parseYmd(d);
    const yr = x.getFullYear() !== new Date().getFullYear() ? ', ' + x.getFullYear() : '';
    return (withWd === false ? '' : WD[x.getDay()] + ', ') + MONTHS[x.getMonth()] + ' ' + x.getDate() + yr;
  }
  function shortDate(d) { const x = C.parseYmd(d); return (x.getMonth() + 1) + '/' + x.getDate(); }
  function dayLabel(d) {
    const t = today();
    if (d === t) return 'Today';
    if (d === C.addDays(t, -1)) return 'Yesterday';
    if (d === C.addDays(t, 1)) return 'Tomorrow';
    return prettyDate(d);
  }
  function fmtN(k, v) {
    if (v == null || !isFinite(v)) return '–';
    const n = NUT[k];
    let s;
    if (n.dp === 0) s = Math.round(v).toLocaleString('en-US');
    else s = Math.abs(v) < 10 ? String(round(v, 1)) : Math.round(v).toLocaleString('en-US');
    return s + (n.u ? ' ' + n.u : '');
  }
  function fmtKcal(v) { return Math.round(v || 0).toLocaleString('en-US'); }
  function amountText(q, u) { return fmtQty(q) + ' ' + plural(u, q); }
  function timeText(t) {
    if (!t) return '';
    const d = new Date(t);
    let hr = d.getHours();
    const m = d.getMinutes();
    const ap = hr >= 12 ? 'PM' : 'AM';
    hr = hr % 12 || 12;
    return hr + ':' + (m < 10 ? '0' : '') + m + ' ' + ap;
  }
  function numOrNull(v) { if (v == null || String(v).trim() === '') return null; const n = parseQty(v); return isFinite(n) ? n : null; }
  function wUnit() { return 'lb'; }
  function mUnit() { return 'in'; }
  function fmtW(v) { return v == null ? '–' : round(v, 1).toFixed(1); }
  function signed(v, dp) { if (v == null || !isFinite(v)) return '–'; const r = round(v, dp == null ? 1 : dp); return (r > 0 ? '+' : r < 0 ? '−' : '±') + Math.abs(r).toFixed(dp == null ? 1 : dp); }
  let CACHE = {};
  function ps(id) { return C.perServing(id, S.foods, null, CACHE); }
  function invalidate() { CACHE = {}; }

  const IC = {
    today: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M3.5 10h17M8 3v4M16 3v4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    foods: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11h16a8 8 0 0 1-16 0z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M9 7c0-1.5 1-2 1-3.5M13 7c0-1.5 1-2 1-3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    body: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="4" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M8 10a4 4 0 0 1 8 0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M12 10l1.8-2.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    trends: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19V5M4 19h16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M7 15l4-4 3 3 5-6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    more: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5.5" cy="12" r="1.8" fill="currentColor"/><circle cx="12" cy="12" r="1.8" fill="currentColor"/><circle cx="18.5" cy="12" r="1.8" fill="currentColor"/></svg>',
    back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    go: '<svg class="go" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    left: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    right: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    pin: '<svg class="pin" viewBox="0 0 24 24" aria-label="Quick button"><path d="M12 3l2.6 5.6 6 .6-4.5 4 1.3 6-5.4-3.1-5.4 3.1 1.3-6-4.5-4 6-.6z" fill="currentColor"/></svg>',
    x: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
    mark: '<svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="14" fill="currentColor"/><path d="M14 30h36a18 18 0 0 1-36 0z" fill="none" stroke="var(--bg)" stroke-width="4" stroke-linejoin="round"/><path d="M26 22c0-3 2-4 2-7M36 22c0-3 2-4 2-7" fill="none" stroke="var(--bg)" stroke-width="4" stroke-linecap="round"/></svg>'
  };

  /* ------------------------------------------------------------------ storage */
  function idbOpen() {
    return new Promise((res, rej) => {
      try {
        const r = indexedDB.open(IDB_NAME, 1);
        r.onupgradeneeded = () => { r.result.createObjectStore('kv'); };
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      } catch (e) { rej(e); }
    });
  }
  let IDB = null;
  function idbGet() {
    return new Promise((res) => {
      if (!IDB) { res(null); return; }
      try {
        const tx = IDB.transaction('kv', 'readonly');
        const g = tx.objectStore('kv').get('state');
        g.onsuccess = () => res(g.result || null);
        g.onerror = () => res(null);
      } catch (e) { res(null); }
    });
  }
  function idbPut(text) {
    if (!IDB) return;
    try {
      const tx = IDB.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(text, 'state');
      tx.oncomplete = () => { HEALTH.idb = true; };
      tx.onerror = () => { HEALTH.idb = false; };
    } catch (e) { HEALTH.idb = false; }
  }
  function parseSaved(text) { try { return C.cleanState(JSON.parse(text)); } catch (e) { return null; } }
  function save() {
    invalidate();
    if (MODE !== 'app') return;
    S.meta.saved = Date.now();
    const text = JSON.stringify(S);
    try { localStorage.setItem(LSKEY, text); HEALTH.ls = true; } catch (e) { HEALTH.ls = false; toast('Could not save on this phone. Make a backup now.'); }
    idbPut(text);
  }
  async function loadState() {
    let ls = null, db = null;
    try { const t = localStorage.getItem(LSKEY); if (t) ls = parseSaved(t); HEALTH.ls = true; } catch (e) { HEALTH.ls = false; }
    try { IDB = await idbOpen(); const t = await idbGet(); if (t) db = parseSaved(t); HEALTH.idb = true; } catch (e) { HEALTH.idb = false; }
    if (ls && db) return (db.meta.saved || 0) > (ls.meta.saved || 0) ? db : ls;
    return ls || db || null;
  }

  /* ------------------------------------------------------------------ toast */
  let toastTimer = null;
  function toast(msg, undo) {
    UI.toast = { msg, undo: undo || null };
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { UI.toast = null; const el = document.getElementById('toast'); if (el) el.remove(); }, undo ? 6000 : 3200);
    const old = document.getElementById('toast');
    if (old) old.remove();
    document.body.insertAdjacentHTML('beforeend', toastHtml());
  }
  function toastHtml() {
    if (!UI.toast) return '';
    return `<div id="toast" class="toast" role="status"><span>${h(UI.toast.msg)}</span>${UI.toast.undo ? '<button class="toast-btn" data-act="undo">Undo</button>' : ''}</div>`;
  }

  /* ------------------------------------------------------------------ shared pieces */
  function nutGrid(n, miss, opts) {
    opts = opts || {};
    const keys = opts.keys || NK;
    return `<div class="ngrid${opts.cls ? ' ' + opts.cls : ''}">${keys.map((k) => `<div class="ncell"><span class="nlab">${NUT[k].nm}</span><span class="nval">${fmtN(k, n[k])}${miss && miss[k] ? '<sup>*</sup>' : ''}</span></div>`).join('')}</div>${miss && keys.some((k) => miss[k]) && !opts.noNote ? '<p class="foot-note">* At least one item has no number for this, so the real total may be higher.</p>' : ''}`;
  }
  function headline(n, miss) {
    return `<div class="headline"><div><b>${fmtKcal(n.kcal)}</b><span>cal</span></div><div><b>${fmtN('p', n.p).replace(' g', '')}</b><span>g protein</span></div><div><b>${fmtN('na', n.na).replace(' mg', '')}</b><span>mg sodium</span></div></div>`;
  }
  function unitSelect(f, cur, attrs) {
    const units = C.unitsFor(f);
    if (cur && units.indexOf(cur) < 0) units.unshift(cur);
    return `<select ${attrs}>${units.map((u) => `<option value="${h(u)}"${u === cur ? ' selected' : ''}>${h(u === 'batch' ? 'whole batch' : u)}</option>`).join('')}</select>`;
  }
  function unitChoiceSelect(cur, attrs) {
    const list = C.UNIT_CHOICES.slice();
    if (cur && list.indexOf(cur) < 0) list.push(cur);
    return `<select ${attrs}>${list.map((u) => `<option value="${h(u)}"${u === cur ? ' selected' : ''}>${h(u)}</option>`).join('')}<option value="__other">Type my own…</option></select>`;
  }
  function amountWidget(q, u, prefix) {
    const step = u === 'g' || u === 'ml' ? 10 : 1;
    const fracs = [[0, '0'], [1 / 8, '⅛'], [1 / 4, '¼'], [1 / 3, '⅓'], [1 / 2, '½'], [2 / 3, '⅔'], [3 / 4, '¾']];
    const fr = q - Math.floor(q + 1e-9);
    return `<div class="amt">
      <div class="amt-row">
        <button class="stepbtn" data-act="${prefix}-step" data-d="${-step}" aria-label="Less">−</button>
        <input class="amt-in" id="${prefix}-q" inputmode="decimal" autocomplete="off" value="${h(fmtQtyPlain(q))}" data-ch="${prefix}-q" aria-label="Amount">
        <button class="stepbtn" data-act="${prefix}-step" data-d="${step}" aria-label="More">+</button>
      </div>
      <div class="amt-show">${h(amountText(q, u))}</div>
      <div class="chips fr">${fracs.map((x) => `<button class="chip${Math.abs(fr - x[0]) < 0.01 ? ' on' : ''}" data-act="${prefix}-frac" data-v="${x[0]}">${x[0] ? '+' + x[1] : 'Whole'}</button>`).join('')}</div>
    </div>`;
  }
  function applyStep(q, d) { const nq = round((+q || 0) + d, 4); return nq < 0 ? 0 : nq; }
  function applyFrac(q, v) { return round(Math.floor((+q || 0) + 1e-9) + v, 4); }

  /* ------------------------------------------------------------------ charts */
  function lineChart(id, series, opts) {
    // series: [{pts:[{x,y,l}], dots:true|false, dash:bool}]
    opts = opts || {};
    const W = 340, H = opts.h || 170, L = 40, R = 10, T = 12, B = 24;
    const all = [];
    series.forEach((s) => s.pts.forEach((p) => all.push(p)));
    if (!all.length) return `<div class="chart-empty">No data yet</div>`;
    let x0 = opts.x0 != null ? opts.x0 : Math.min.apply(null, all.map((p) => p.x));
    let x1 = opts.x1 != null ? opts.x1 : Math.max.apply(null, all.map((p) => p.x));
    if (x1 === x0) { x0 -= 1; x1 += 1; }
    let ys = all.map((p) => p.y);
    if (opts.goal != null) ys = ys.concat([opts.goal]);
    let y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
    if (opts.zero) y0 = 0;
    const padY = (y1 - y0) * 0.12 || 1;
    if (!opts.zero) y0 -= padY;
    y1 += padY;
    const X = (x) => L + ((x - x0) / (x1 - x0)) * (W - L - R);
    const Y = (y) => T + (1 - (y - y0) / (y1 - y0)) * (H - T - B);
    let g = '';
    const ticks = 3;
    for (let i = 0; i <= ticks; i++) {
      const v = y0 + ((y1 - y0) * i) / ticks;
      const yy = Y(v);
      g += `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}" class="grid"/><text x="${L - 6}" y="${yy + 4}" class="axis" text-anchor="end">${opts.fmtY ? opts.fmtY(v) : round(v, 1)}</text>`;
    }
    if (opts.xl) {
      g += `<text x="${L}" y="${H - 6}" class="axis">${h(opts.xl(x0))}</text><text x="${W - R}" y="${H - 6}" class="axis" text-anchor="end">${h(opts.xl(x1))}</text>`;
    }
    if (opts.goal != null) g += `<line x1="${L}" x2="${W - R}" y1="${Y(opts.goal)}" y2="${Y(opts.goal)}" class="goal"/>`;
    series.forEach((s) => {
      if (s.bars) {
        const bw = Math.max(2, ((W - L - R) / Math.max(1, x1 - x0 + 1)) * 0.7);
        s.pts.forEach((p) => {
          const yy = Y(p.y), yb = Y(Math.max(y0, 0));
          g += `<rect x="${X(p.x) - bw / 2}" y="${Math.min(yy, yb)}" width="${bw}" height="${Math.abs(yb - yy)}" class="bar${p.dim ? ' dim' : ''}" data-act="pt" data-c="${id}" data-l="${h(p.l || '')}"/>`;
        });
        return;
      }
      const pts = s.pts.slice().sort((a, b) => a.x - b.x);
      if (s.line !== false && pts.length > 1) {
        let d = '';
        pts.forEach((p, i) => { d += (i ? 'L' : 'M') + X(p.x).toFixed(1) + ',' + Y(p.y).toFixed(1); });
        g += `<path d="${d}" class="${s.dash ? 'ln dash' : 'ln'}"/>`;
      }
      if (s.dots) pts.forEach((p) => { g += `<circle cx="${X(p.x)}" cy="${Y(p.y)}" r="${s.r || 2.6}" class="dot"/><circle cx="${X(p.x)}" cy="${Y(p.y)}" r="9" class="hit" data-act="pt" data-c="${id}" data-l="${h(p.l || '')}"/>`; });
    });
    const cap = UI.pt[id] || opts.cap || 'Tap a point to see it.';
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${h(opts.label || 'Chart')}">${g}</svg><p class="chart-cap" id="cap-${id}">${h(cap)}</p>`;
  }

  /* ------------------------------------------------------------------ views: Today */
  function quickButtons() {
    const pins = Object.values(S.foods).filter((f) => f.pin).sort((a, b) => a.nm.localeCompare(b.nm));
    if (!pins.length) return `<p class="muted">No quick buttons yet. Open a food on the Foods tab and switch on "Quick button".</p>`;
    return `<div class="qgrid">${pins.map((f) => {
      const sv = C.toServings(f, f.dq || 1, f.du || 'serving');
      const p = ps(f.id);
      const kcal = p && sv != null ? p.n.kcal * sv : null;
      return `<button class="qbtn" data-act="quick" data-id="${h(f.id)}"><span class="qname">${h(f.nm)}</span><span class="qsub">${h(amountText(f.dq || 1, f.du || 'serving'))}${kcal != null ? ' · ' + fmtKcal(kcal) + ' cal' : ''}</span></button>`;
    }).join('')}</div>`;
  }
  function goalBars(n, skip) {
    const g = S.goals || {};
    const keys = NK.filter((k) => g[k] > 0 && k !== skip);
    if (!keys.length) return '';
    return `<div class="bars">${keys.map((k) => {
      const v = n[k] || 0, goal = g[k];
      const pct = Math.min(100, (v / goal) * 100);
      const left = goal - v;
      const lbl = left >= 0 ? `${fmtN(k, left)} left` : `${fmtN(k, -left)} over`;
      return `<div class="barrow"><div class="barhead"><span>${NUT[k].nm}</span><span>${fmtN(k, v)} / ${fmtN(k, goal)}</span></div><div class="track"><div class="fill${v > goal ? ' over' : ''}" style="width:${pct}%"></div></div><div class="barfoot">${lbl}</div></div>`;
    }).join('')}</div>`;
  }
  function rootToday() {
    const d = UI.date, t = today();
    const entries = (S.log[d] || []).slice().sort((a, b) => (a.t || 0) - (b.t || 0));
    const tot = C.dayTotals(entries);
    const excluded = !!S.ex[d];
    let b = notices();
    b += `<div class="datebar">
      <button class="iconbtn" data-act="day" data-d="-1" aria-label="Previous day">${IC.left}</button>
      <label class="datepick"><span>${h(prettyDate(d))}</span><input type="date" value="${d}" data-ch="pickdate" aria-label="Pick a date"></label>
      <button class="iconbtn" data-act="day" data-d="1" aria-label="Next day">${IC.right}</button>
    </div>${d !== t ? `<div class="center"><button class="link" data-act="go-today">Back to today</button></div>` : ''}`;
    const kg = S.goals.kcal;
    const kLeft = kg ? kg - tot.n.kcal : null;
    b += `<section class="card"><div class="big"><b>${fmtKcal(tot.n.kcal)}</b> <span>calories${kg ? ' of ' + fmtKcal(kg) : ''}</span></div>
      ${kg ? `<div class="track"><div class="fill${tot.n.kcal > kg ? ' over' : ''}" style="width:${Math.min(100, (tot.n.kcal / kg) * 100)}%"></div></div><div class="barfoot">${kLeft >= 0 ? fmtKcal(kLeft) + ' left' : fmtKcal(-kLeft) + ' over'}</div>` : ''}
      ${goalBars(tot.n, 'kcal')}
      <details class="more-n"${UI.allN ? ' open' : ''}><summary data-act="alln-toggle">All nutrients</summary>${nutGrid(tot.n, tot.miss)}</details></section>`;
    b += `<section class="card"><div class="sec-head"><h2>Quick add</h2><button class="link" data-act="edit-quick">Change</button></div>${quickButtons()}
      <div class="btnrow"><button class="btn" data-act="add-food">Search foods</button><button class="btn ghost" data-act="one-off">One-off food</button></div></section>`;
    const w = S.wt[d];
    b += `<section class="card"><div class="sec-head"><h2>Morning weight</h2>${w ? `<span class="muted">${fmtW(w)} ${wUnit()}</span>` : ''}</div>
      <div class="inline-form"><input id="today-w" inputmode="decimal" placeholder="${w ? fmtW(w) : 'Weight in ' + wUnit()}" value="" aria-label="Weight"><button class="btn sm" data-act="save-today-w">${w ? 'Change' : 'Save'}</button></div></section>`;
    b += `<section class="card"><div class="sec-head"><h2>${entries.length ? 'Eaten' : 'Nothing logged'}</h2>${entries.length ? `<span class="muted">${entries.length} item${entries.length === 1 ? '' : 's'}</span>` : ''}</div>`;
    if (entries.length) {
      b += `<div class="list">${entries.map((e) => {
        const x = C.entryN(e).n;
        return `<button class="row" data-act="edit-entry" data-id="${h(e.id)}"><span class="row-main"><span class="row-title">${h(e.nm)}${e.adj ? ' <span class="tag">changed</span>' : ''}${e.one ? ' <span class="tag">one-off</span>' : ''}</span><span class="row-sub">${e.one ? '' : h(amountText(e.q, e.u)) + ' · '}${fmtKcal(x.kcal)} cal · ${fmtN('p', x.p)} protein${e.t && d === C.ymd(new Date(e.t)) ? ' · ' + timeText(e.t) : ''}</span></span>${IC.go}</button>`;
      }).join('')}</div>`;
    } else b += `<p class="muted">Use Quick add or Search foods.</p>`;
    b += `</section>`;
    b += `<section class="card"><h2>This day</h2><div class="list">
      <button class="row" data-act="copy-day"><span class="row-main"><span class="row-title">Copy foods from another day</span></span>${IC.go}</button>
      <label class="row toggle"><span class="row-main"><span class="row-title">Leave this day out of the maintenance math</span><span class="row-sub">For a day you didn't log everything you ate.</span></span><input type="checkbox" data-ch="exclude"${excluded ? ' checked' : ''}><span class="sw"></span></label>
    </div></section>`;
    return { title: dayLabel(d), body: b };
  }

  function notices() {
    let b = '';
    if (MODE === 'preview') return '';
    if (UI.swUpdate) b += `<div class="notice"><p><b>An update is ready.</b> Close the app fully and open it again to use it.</p></div>`;
    const sm = C.summary(S);
    const last = S.meta.lastBackup || 0;
    const days = last ? Math.floor((Date.now() - last) / 86400000) : null;
    if (sm.entries + sm.weights >= 20 && (!last || days >= 7) && !(S.meta.snooze > Date.now())) {
      b += `<div class="notice"><p><b>${last ? 'Last backup was ' + days + ' days ago.' : 'No backup yet.'}</b> A backup is the only copy outside this phone.</p><div class="btnrow"><button class="btn sm" data-act="export">Back up now</button><button class="btn sm ghost" data-act="snooze">Later</button></div></div>`;
    }
    if (MODE === 'app' && !ENV.ios && !ENV.android && ENV.web && !lsGet(QRKEY)) {
      const url = location.origin + location.pathname;
      const qr = qrSVG(url);
      if (qr) b += `<div class="notice qrcard">${qr}<div><p><b>Open this on your iPhone.</b> Point the iPhone camera at the code, tap the link, then follow the steps on screen.</p><p class="muted">Logs made on this computer stay on this computer.</p><button class="btn sm ghost" data-act="hide-qr">Hide this</button></div></div>`;
    }
    return b;
  }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } }
  function qrSVG(text) {
    try {
      if (typeof window.qrcode !== 'function') return '';
      const qr = window.qrcode(0, 'M');
      qr.addData(text);
      qr.make();
      const n = qr.getModuleCount();
      let d = '';
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + 2},${r + 2}h1v1h-1z`;
      return `<svg class="qr" viewBox="0 0 ${n + 4} ${n + 4}" role="img" aria-label="QR code with this app's address"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
    } catch (e) { return ''; }
  }

  /* ------------------------------------------------------------------ views: Foods */
  function usage() {
    const u = {};
    const t = today();
    for (let i = 0; i < 60; i++) {
      const d = C.addDays(t, -i);
      (S.log[d] || []).forEach((e) => { if (e.fid) u[e.fid] = (u[e.fid] || 0) + 1; });
    }
    return u;
  }
  function foodMatches(q, filter) {
    const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
    const use = usage();
    return Object.values(S.foods).filter((f) => {
      if (filter === 'foods' && C.isRecipe(f)) return false;
      if (filter === 'recipes' && !C.isRecipe(f)) return false;
      if (filter === 'quick' && !f.pin) return false;
      const nm = f.nm.toLowerCase();
      return words.every((w) => nm.indexOf(w) >= 0);
    }).sort((a, b) => (use[b.id] || 0) - (use[a.id] || 0) || a.nm.localeCompare(b.nm));
  }
  function foodRow(f, act) {
    const p = ps(f.id);
    const err = p && p.err.length;
    return `<button class="row" data-act="${act}" data-id="${h(f.id)}"><span class="row-main"><span class="row-title">${h(f.nm)} ${f.pin ? IC.pin : ''}${C.isRecipe(f) ? ' <span class="tag">recipe</span>' : ''}${err ? ' <span class="tag">needs a fix</span>' : ''}</span><span class="row-sub">${h(C.servingText(f))} · ${p ? fmtKcal(p.n.kcal) : '–'} cal · ${p ? fmtN('p', p.n.p) : '–'} protein</span></span>${IC.go}</button>`;
  }
  function foodListHtml() {
    const list = foodMatches(UI.q, UI.filter);
    if (!list.length) return `<p class="muted">No matches.</p>`;
    return `<div class="list">${list.map((f) => foodRow(f, 'open-food')).join('')}</div>`;
  }
  function rootFoods() {
    const chip = (k, l) => `<button class="chip${UI.filter === k ? ' on' : ''}" data-act="filter" data-v="${k}">${l}</button>`;
    const b = `<div class="search"><input type="search" id="food-q" placeholder="Search your foods" value="${h(UI.q)}" data-in="food-q" autocomplete="off" aria-label="Search your foods"></div>
      <div class="chips">${chip('all', 'All')}${chip('foods', 'Foods')}${chip('recipes', 'Recipes and meals')}${chip('quick', 'Quick buttons')}</div>
      <div class="btnrow"><button class="btn" data-act="new-food">New food</button><button class="btn ghost" data-act="new-recipe">New recipe or meal</button></div>
      <div id="food-list">${foodListHtml()}</div>`;
    return { title: 'Foods', body: b };
  }

  function draftFromFood(f) {
    const d = JSON.parse(JSON.stringify(f));
    if (d.type === 'r') { d.ing = d.ing || []; }
    else { d.n = d.n || {}; d.xu = d.xu || []; }
    return d;
  }
  function blankFood() { return { id: null, type: 'f', nm: '', sq: 1, su: 'serving', g: null, n: {}, xu: [], note: '' }; }
  function blankRecipe() { return { id: null, type: 'r', nm: '', ing: [], yq: 1, yu: 'serving', note: '' }; }

  function viewFood() {
    const d = UI.draft;
    if (!d) return { title: 'Food', body: '' };
    const isNew = !d.id;
    const nutRows = NUTS.map((n) => `<label class="field half"><span>${n.nm}${n.u ? ' (' + n.u + ')' : ''}</span><input inputmode="decimal" data-in="fn" data-k="${n.k}" value="${d.n[n.k] != null ? h(d.n[n.k]) : ''}" placeholder="blank = unknown"></label>`).join('');
    const xu = (d.xu || []).map((x, i) => `<div class="xu-row"><span>1</span><input value="${h(x.u)}" data-in="xu-u" data-i="${i}" aria-label="Size name" placeholder="can"><span>=</span><input inputmode="decimal" value="${x.s != null ? h(x.s) : ''}" data-in="xu-s" data-i="${i}" aria-label="Servings" placeholder="3.5"><span>servings</span><button class="iconbtn sm" data-act="xu-del" data-i="${i}" aria-label="Remove">${IC.x}</button></div>`).join('');
    const otherUnit = d.su && C.UNIT_CHOICES.indexOf(d.su) < 0;
    let b = `<section class="card">
      <label class="field"><span>Name</span><input id="f-nm" value="${h(d.nm)}" data-in="f-nm" placeholder="Name on the package" autocomplete="off"></label>
      <div class="field"><span>One serving is</span><div class="pair">
        ${d.su === 'serving' ? '' : `<input class="q" inputmode="decimal" value="${h(fmtQtyPlain(d.sq))}" data-in="f-sq" aria-label="Serving amount">`}
        ${unitChoiceSelect(d.su, 'data-ch="f-su" aria-label="Serving unit"')}
      </div>${otherUnit || UI.otherUnit === 'f-su' ? `<input class="mt" value="${h(d.su)}" data-in="f-su-text" placeholder="Unit name, like patty" aria-label="Your unit name">` : ''}
      <p class="hint">${d.su === 'serving' ? 'Pick a unit (like cup or g) to enter the size from the label.' : 'Type fractions like 1/2 or decimals like 0.5.'}</p></div>
      ${C.fam(d.su) === 'w' ? '' : `<label class="field"><span>Weight of one serving in grams (optional)</span><input inputmode="decimal" value="${d.g != null ? h(d.g) : ''}" data-in="f-g" placeholder="Lets you log it in g, oz or lb"></label>`}
      <div class="field"><span>Other sizes (optional)</span>${xu}<button class="link" data-act="xu-add">Add a size, like 1 can = 3.5 servings</button></div>
    </section>
    <section class="card"><h2>Nutrition for one serving</h2><p class="hint">Leave a box blank if the label doesn't list it.</p><div class="fields">${nutRows}</div></section>`;
    b += quickSection(d);
    b += `<section class="card"><label class="field"><span>Notes</span><textarea data-in="f-note" rows="3">${h(d.note || '')}</textarea></label></section>`;
    b += `<div class="btnstack"><button class="btn" data-act="save-food">Save</button>${!isNew ? `<button class="btn ghost" data-act="log-this">Log this</button><button class="btn ghost" data-act="dup-food">Make a copy</button><button class="btn danger" data-act="del-food">Delete</button>` : ''}</div>`;
    return { title: isNew ? 'New food' : 'Edit food', body: b };
  }
  function fmtQtyPlain(q) {
    if (q == null || !isFinite(q)) return '';
    const w = Math.floor(q + 1e-9), fr = q - w;
    if (fr < 0.005) return String(w);
    const m = C.FR.find((x) => Math.abs(x[0] - fr) < 0.006);
    if (m) { const t = { '⅛': '1/8', '¼': '1/4', '⅓': '1/3', '⅜': '3/8', '½': '1/2', '⅝': '5/8', '⅔': '2/3', '¾': '3/4', '⅞': '7/8' }[m[1]]; return (w ? w + ' ' : '') + t; }
    return String(round(q, 3));
  }
  function quickSection(d) {
    const tmp = d.type === 'r' ? Object.assign({}, d) : d;
    const units = C.unitsFor(tmp);
    const du = d.du && units.indexOf(d.du) >= 0 ? d.du : units[0];
    return `<section class="card"><label class="row toggle bare"><span class="row-main"><span class="row-title">Quick button on Today</span><span class="row-sub">One tap logs it.</span></span><input type="checkbox" data-ch="f-pin"${d.pin ? ' checked' : ''}><span class="sw"></span></label>
      ${d.pin ? `<div class="field"><span>One tap logs</span><div class="pair"><input class="q" inputmode="decimal" value="${h(fmtQtyPlain(d.dq || 1))}" data-in="f-dq" aria-label="Quick amount">${`<select data-ch="f-du" aria-label="Quick unit">${units.map((u) => `<option value="${h(u)}"${u === du ? ' selected' : ''}>${h(u === 'batch' ? 'whole batch' : u)}</option>`).join('')}</select>`}</div></div>` : ''}</section>`;
  }

  function recipeLines(d) {
    return d.ing.map((it, i) => {
      const f = S.foods[it.id];
      if (!f) return `<div class="ing missing"><div class="ing-top"><span class="ing-nm">Missing food (deleted)</span><button class="iconbtn sm" data-act="ing-del" data-i="${i}" aria-label="Remove">${IC.x}</button></div><p class="hint">Remove it or add the right food.</p></div>`;
      const sv = C.toServings(f, it.q, it.u);
      const p = ps(f.id);
      const kcal = sv != null && p ? p.n.kcal * sv : null;
      return `<div class="ing"><div class="ing-top"><span class="ing-nm">${h(f.nm)}</span><button class="iconbtn sm" data-act="ing-del" data-i="${i}" aria-label="Remove ${h(f.nm)}">${IC.x}</button></div>
        <div class="pair"><input class="q" inputmode="decimal" value="${h(fmtQtyPlain(it.q))}" data-in="ing-q" data-i="${i}" aria-label="Amount of ${h(f.nm)}">${unitSelect(f, it.u, `data-ch="ing-u" data-i="${i}" aria-label="Unit"`)}<span class="ing-kcal" id="ingk-${i}">${kcal != null ? fmtKcal(kcal) + ' cal' : 'can\'t convert'}</span></div></div>`;
    }).join('');
  }
  function recipeLive(d) {
    const tmp = Object.assign({}, d, { id: d.id || '__draft' });
    const foods = Object.assign({}, S.foods, { [tmp.id]: tmp });
    const t = C.recipeTotal(tmp, foods);
    const yq = d.yq > 0 ? d.yq : 1;
    const per = {};
    NK.forEach((k) => { per[k] = t.n[k] / yq; });
    const errs = t.err.filter((e) => e.t !== 'loop');
    return `<h2>Whole batch</h2>${headline(t.n)}${nutGrid(t.n, t.miss, { noNote: true })}
      <h2 class="mt">Per 1 ${h(d.yu || 'serving')}</h2>${headline(per)}${nutGrid(per, t.miss)}
      ${errs.length ? `<p class="warn">${errs.length} ingredient${errs.length === 1 ? '' : 's'} could not be counted. Check the units.</p>` : ''}`;
  }
  function viewRecipe() {
    const d = UI.draft;
    if (!d) return { title: 'Recipe', body: '' };
    const isNew = !d.id;
    const otherUnit = d.yu && C.UNIT_CHOICES.indexOf(d.yu) < 0;
    let b = `<section class="card"><label class="field"><span>Name</span><input id="r-nm" value="${h(d.nm)}" data-in="r-nm" placeholder="Like Turkey chili or Protein shake" autocomplete="off"></label></section>
      <section class="card"><div class="sec-head"><h2>Ingredients</h2><span class="muted">${d.ing.length}</span></div><div id="ing-list">${recipeLines(d)}</div>
      <button class="btn ghost" data-act="ing-add">Add ingredient</button></section>
      <section class="card"><h2>What it makes</h2><p class="hint">A pot of chili: measure how many cups it made. One meal, like a shake: 1 shake.</p>
        <div class="pair"><input class="q" inputmode="decimal" value="${h(fmtQtyPlain(d.yq))}" data-in="r-yq" aria-label="How much it makes">${unitChoiceSelect(d.yu, 'data-ch="r-yu" aria-label="Unit"')}</div>
        ${otherUnit || UI.otherUnit === 'r-yu' ? `<input class="mt" value="${h(d.yu)}" data-in="r-yu-text" placeholder="Unit name, like bowl" aria-label="Your unit name">` : ''}
        <label class="field mt"><span>Total weight in grams (optional)</span><input inputmode="decimal" value="${d.yg != null ? h(d.yg) : ''}" data-in="r-yg" placeholder="Lets you log it by weight"></label>
      </section>
      <section class="card" id="r-live">${recipeLive(d)}</section>`;
    b += quickSection(d);
    b += `<section class="card"><label class="field"><span>Notes</span><textarea data-in="f-note" rows="3">${h(d.note || '')}</textarea></label></section>`;
    b += `<div class="btnstack"><button class="btn" data-act="save-recipe">Save</button>${!isNew ? `<button class="btn ghost" data-act="log-this">Log this</button><button class="btn ghost" data-act="dup-food">Make a copy</button><button class="btn danger" data-act="del-food">Delete</button>` : ''}</div>`;
    return { title: isNew ? 'New recipe or meal' : 'Edit recipe', body: b };
  }

  /* ------------------------------------------------------------------ views: Body */
  function weightPoints(range) {
    const t = today();
    const ds = Object.keys(S.wt).sort();
    const from = range === 'all' ? (ds[0] || t) : C.addDays(t, -(range - 1));
    const pts = [], avg = [];
    ds.forEach((d) => {
      if (d < from || d > t) return;
      const x = C.diffDays(from, d);
      pts.push({ x, y: S.wt[d], l: prettyDate(d) + ': ' + fmtW(S.wt[d]) + ' ' + wUnit() });
      const a = C.weightAvg7(S, d);
      if (a != null) avg.push({ x, y: a, l: '7-day average ' + fmtW(a) });
    });
    return { pts, avg, from, x1: C.diffDays(from, t) };
  }
  function rangeChips(cur, act, list) {
    return `<div class="chips small">${list.map((x) => `<button class="chip${String(cur) === String(x[0]) ? ' on' : ''}" data-act="${act}" data-v="${x[0]}">${x[1]}</button>`).join('')}</div>`;
  }
  function rootBody() {
    const t = today();
    const wd = UI.wDate || t;
    const ds = Object.keys(S.wt).sort();
    const latest = ds.length ? ds[ds.length - 1] : null;
    const a7 = C.weightAvg7(S, t);
    const a7prev = C.weightAvg7(S, C.addDays(t, -7));
    const wp = weightPoints(UI.wRange);
    let b = `<section class="card"><div class="sec-head"><h2>Weight</h2>${latest ? `<span class="muted">Last: ${fmtW(S.wt[latest])} ${wUnit()}, ${h(dayLabel(latest))}</span>` : ''}</div>
      <div class="inline-form"><input type="date" value="${wd}" data-ch="w-date" aria-label="Date"><input id="w-val" inputmode="decimal" placeholder="${S.wt[wd] ? fmtW(S.wt[wd]) : wUnit()}" aria-label="Weight"><button class="btn sm" data-act="save-w">Save</button></div>
      <div class="stats"><div><span>7-day average</span><b>${a7 != null ? fmtW(a7) : '–'}</b></div><div><span>Change vs last week</span><b>${a7 != null && a7prev != null ? signed(a7 - a7prev) : '–'}</b></div><div><span>Weigh-ins</span><b>${ds.length}</b></div></div>
      ${rangeChips(UI.wRange, 'w-range', [[30, '30 days'], [90, '90 days'], ['all', 'All']])}
      ${lineChart('w', [{ pts: wp.pts, dots: true, line: false }, { pts: wp.avg, dash: false }], { x0: 0, x1: wp.x1, xl: (x) => shortDate(C.addDays(wp.from, x)), label: 'Weight chart', cap: 'Dots: weigh-ins. Line: 7-day average.' })}
      <button class="row" data-act="open-weights"><span class="row-main"><span class="row-title">All weigh-ins</span><span class="row-sub">Edit or delete one</span></span>${IC.go}</button>
    </section>`;
    const mDates = Object.keys(S.ms).sort();
    b += `<section class="card"><div class="sec-head"><h2>Measurements</h2><span class="muted">${mDates.length ? 'Last: ' + h(dayLabel(mDates[mDates.length - 1])) : 'None yet'}</span></div>
      <button class="btn" data-act="log-measure">Log measurements</button>
      <div class="list mt">${S.sites.map((s) => {
        const hist = mDates.filter((d) => S.ms[d][s.id] != null);
        if (!hist.length) return `<button class="row" data-act="open-site" data-id="${h(s.id)}"><span class="row-main"><span class="row-title">${h(s.nm)}</span><span class="row-sub">No entries yet</span></span>${IC.go}</button>`;
        const last = S.ms[hist[hist.length - 1]][s.id], first = S.ms[hist[0]][s.id];
        return `<button class="row" data-act="open-site" data-id="${h(s.id)}"><span class="row-main"><span class="row-title">${h(s.nm)}</span><span class="row-sub">${round(last, 2)} ${mUnit()}${hist.length > 1 ? ' · ' + signed(last - first, 2) + ' since ' + shortDate(hist[0]) : ''}</span></span>${IC.go}</button>`;
      }).join('')}</div>
      <button class="link" data-act="open-sites">Change the measurement list</button></section>`;
    return { title: 'Body', body: b };
  }
  function viewWeights() {
    const ds = Object.keys(S.wt).sort().reverse();
    const b = ds.length ? `<div class="list">${ds.map((d) => `<button class="row" data-act="edit-w" data-d="${d}"><span class="row-main"><span class="row-title">${fmtW(S.wt[d])} ${wUnit()}</span><span class="row-sub">${h(prettyDate(d))}</span></span>${IC.go}</button>`).join('')}</div>` : '<p class="muted">No weigh-ins yet.</p>';
    return { title: 'All weigh-ins', body: b };
  }
  function viewMeasure(top) {
    const d = top.d || today();
    const row = S.ms[d] || {};
    let b = `<section class="card"><label class="field"><span>Date</span><input type="date" value="${d}" data-ch="m-date"></label>
      <p class="hint">Fill in only what you measured. Blank boxes are skipped. Inches.</p>
      <div class="fields">${S.sites.map((s) => `<label class="field half"><span>${h(s.nm)}</span><input inputmode="decimal" data-msite="${h(s.id)}" value="${row[s.id] != null ? h(row[s.id]) : ''}" placeholder="${mUnit()}"></label>`).join('')}</div></section>
      <div class="btnstack"><button class="btn" data-act="save-measure" data-d="${d}">Save</button>${S.ms[d] ? `<button class="btn danger" data-act="del-measure" data-d="${d}">Delete this day's measurements</button>` : ''}</div>`;
    return { title: 'Measurements', body: b };
  }
  function viewSite(top) {
    const s = S.sites.find((x) => x.id === top.id);
    if (!s) return { title: 'Measurement', body: '<p class="muted">This measurement was removed.</p>' };
    const ds = Object.keys(S.ms).sort().filter((d) => S.ms[d][s.id] != null);
    const t = today();
    let from = ds[0] || t;
    if (UI.siteRange !== 'all') from = C.addDays(t, -(UI.siteRange - 1));
    const pts = ds.filter((d) => d >= from).map((d) => ({ x: C.diffDays(from, d), y: S.ms[d][s.id], l: prettyDate(d) + ': ' + round(S.ms[d][s.id], 2) + ' ' + mUnit() }));
    let stats = '';
    if (ds.length) {
      const last = S.ms[ds[ds.length - 1]][s.id], first = S.ms[ds[0]][s.id];
      const ago = ds.filter((d) => d <= C.addDays(t, -30));
      const base30 = ago.length ? S.ms[ago[ago.length - 1]][s.id] : null;
      stats = `<div class="stats"><div><span>Latest</span><b>${round(last, 2)}</b></div><div><span>Since first</span><b>${ds.length > 1 ? signed(last - first, 2) : '–'}</b></div><div><span>Last 30 days</span><b>${base30 != null ? signed(last - base30, 2) : '–'}</b></div></div>`;
    }
    const b = `<section class="card">${stats}${rangeChips(UI.siteRange, 'site-range', [[30, '30 days'], [90, '90 days'], ['all', 'All']])}
      ${lineChart('site', [{ pts, dots: true }], { x0: 0, x1: C.diffDays(from, t), xl: (x) => shortDate(C.addDays(from, x)), fmtY: (v) => round(v, 1), label: s.nm + ' chart' })}</section>
      <section class="card"><h2>History</h2>${ds.length ? `<div class="list">${ds.slice().reverse().map((d) => `<button class="row" data-act="open-measure" data-d="${d}"><span class="row-main"><span class="row-title">${round(S.ms[d][s.id], 2)} ${mUnit()}</span><span class="row-sub">${h(prettyDate(d))}</span></span>${IC.go}</button>`).join('')}</div>` : '<p class="muted">No entries yet.</p>'}</section>`;
    return { title: s.nm, body: b };
  }
  function viewSites() {
    const b = `<section class="card"><p class="hint">Rename, reorder or remove. Removing one also removes its history.</p><div class="sites">${S.sites.map((s, i) => `<div class="site-row"><input value="${h(s.nm)}" data-in="site-nm" data-i="${i}" aria-label="Name"><button class="iconbtn sm" data-act="site-up" data-i="${i}" aria-label="Move up"${i ? '' : ' disabled'}>↑</button><button class="iconbtn sm" data-act="site-del" data-i="${i}" aria-label="Remove">${IC.x}</button></div>`).join('')}</div>
      <div class="inline-form mt"><input id="site-new" placeholder="New measurement, like Forearm"><button class="btn sm" data-act="site-add">Add</button></div></section>`;
    return { title: 'Measurement list', body: b };
  }

  /* ------------------------------------------------------------------ views: Trends */
  function maintCard() {
    const r = C.maintenance(S, today(), S.set.win, S.set.kpl);
    let b = `<section class="card"><div class="sec-head"><h2>Maintenance estimate</h2><span class="muted">last ${r.win} days</span></div>`;
    if (r.ok) {
      const bal = r.balance;
      b += `<div class="big"><b>${fmtKcal(round(r.maint, -1))}</b> <span>calories a day</span></div>
        <p class="muted">${r.conf === 'good' ? 'Fairly solid estimate.' : 'Rough estimate. It firms up with more days.'}</p>
        <div class="stats"><div><span>You ate (average)</span><b>${fmtKcal(r.avgIntake)}</b></div><div><span>Weight trend</span><b>${signed(r.slopeWk, 2)} lb/wk</b></div><div><span>${bal >= 0 ? 'Surplus' : 'Deficit'}</span><b>${fmtKcal(Math.abs(bal))}/day</b></div></div>
        <p class="hint">From ${r.nDays} logged days and ${r.nW} weigh-ins over ${r.span} days. Formula: average calories − (weight change per day × ${fmtKcal(r.kpl)}).</p>`;
    } else {
      const need = [];
      if (r.need.days) need.push(`${r.need.days} more logged day${r.need.days === 1 ? '' : 's'}`);
      if (r.need.w) need.push(`${r.need.w} more weigh-in${r.need.w === 1 ? '' : 's'}`);
      if (r.need.span) need.push(`weigh-ins spread over ${r.need.span} more day${r.need.span === 1 ? '' : 's'}`);
      b += `<p><b>Not enough data yet.</b> Needs ${need.join(', ')} in the last ${r.win} days.</p>
        <p class="hint">So far: ${r.nDays} logged days, ${r.nW} weigh-ins${r.avgIntake != null ? `, average ${fmtKcal(r.avgIntake)} cal` : ''}${r.slopeWk != null ? `, weight trend ${signed(r.slopeWk, 2)} lb/wk` : ''}.</p>`;
    }
    b += `<p class="hint">Today isn't counted until it's over. Days you mark "leave out" on the Today tab are skipped. After a big change in food or salt, give it a week: water weight shifts first.</p></section>`;
    return b;
  }
  function weeklyCard() {
    const rows = C.weekly(S, today(), 8);
    return `<section class="card"><h2>Weekly averages</h2><div class="tablewrap"><table class="tbl"><thead><tr><th>Week of</th><th>Weight</th><th>Change</th><th>Calories</th><th>Protein</th><th>Sodium</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${shortDate(r.s)}${r.cur ? '<br><span class="muted">so far</span>' : ''}</td><td>${r.avgW != null ? fmtW(r.avgW) + `<br><span class="muted">${r.nW} days</span>` : '–'}</td><td>${r.dW != null ? signed(r.dW) : '–'}</td><td>${r.avgK != null ? fmtKcal(r.avgK) + `<br><span class="muted">${r.nK} days</span>` : '–'}</td><td>${r.avgP != null ? Math.round(r.avgP) + ' g' : '–'}</td><td>${r.avgNa != null ? fmtKcal(r.avgNa) : '–'}</td></tr>`).join('')}</tbody></table></div>
      <p class="hint">Averages use only the days with data. Weeks start Monday.</p></section>`;
  }
  function kcalChart() {
    const t = today();
    const from = C.addDays(t, -(UI.kRange - 1));
    const bars = [];
    for (let d = from; d <= t; d = C.addDays(d, 1)) {
      const e = S.log[d];
      if (e && e.length) { const k = C.dayTotals(e).n.kcal; bars.push({ x: C.diffDays(from, d), y: k, dim: !!S.ex[d] || d === t, l: prettyDate(d) + ': ' + fmtKcal(k) + ' cal' + (S.ex[d] ? ' (left out)' : d === t ? ' (so far)' : '') }); }
    }
    return `<section class="card"><h2>Calories by day</h2>${rangeChips(UI.kRange, 'k-range', [[30, '30 days'], [60, '60 days'], [90, '90 days']])}
      ${lineChart('k', [{ bars: true, pts: bars }], { x0: 0, x1: C.diffDays(from, t), zero: true, goal: S.goals.kcal || null, xl: (x) => shortDate(C.addDays(from, x)), fmtY: (v) => fmtKcal(v), label: 'Calories chart', cap: 'Dashed line: your calorie goal. Light bars: today so far or days left out.' })}</section>`;
  }
  function avgCard() {
    const a7 = C.avgOver(S, today(), 7), a30 = C.avgOver(S, today(), 30);
    return `<section class="card"><h2>Daily averages</h2><div class="tablewrap"><table class="tbl"><thead><tr><th></th><th>Last 7 days</th><th>Last 30 days</th></tr></thead><tbody>${NUTS.map((n) => `<tr><td>${n.nm}</td><td>${a7.cnt ? fmtN(n.k, a7.n[n.k]) : '–'}</td><td>${a30.cnt ? fmtN(n.k, a30.n[n.k]) : '–'}</td></tr>`).join('')}</tbody></table></div>
      <p class="hint">Uses ${a7.cnt} and ${a30.cnt} logged days. Today is left out.</p></section>`;
  }
  function rootTrends() {
    const b = maintCard() + weeklyCard() + kcalChart() + avgCard() +
      `<section class="card"><button class="row" data-act="open-history"><span class="row-main"><span class="row-title">Every day you've logged</span></span>${IC.go}</button></section>`;
    return { title: 'Trends', body: b };
  }
  function viewHistory() {
    const ds = Object.keys(S.log).sort().reverse();
    const b = ds.length ? `<div class="list">${ds.map((d) => { const t = C.dayTotals(S.log[d]).n; return `<button class="row" data-act="open-day" data-d="${d}"><span class="row-main"><span class="row-title">${h(prettyDate(d))}${S.ex[d] ? ' <span class="tag">left out</span>' : ''}</span><span class="row-sub">${fmtKcal(t.kcal)} cal · ${fmtN('p', t.p)} protein · ${fmtN('na', t.na)} sodium${S.wt[d] ? ' · ' + fmtW(S.wt[d]) + ' ' + wUnit() : ''}</span></span>${IC.go}</button>`; }).join('')}</div>` : '<p class="muted">Nothing logged yet.</p>';
    return { title: 'Every day', body: b };
  }

  /* ------------------------------------------------------------------ views: More */
  function rootMore() {
    const sm = C.summary(S);
    const last = S.meta.lastBackup;
    let b = `<section class="card"><h2>Backup</h2>
      <p>${last ? 'Last backup: ' + h(prettyDate(C.ymd(new Date(last)))) + '.' : 'No backup yet.'} Your logs live only on this phone until you back them up.</p>
      <p class="muted">${sm.days} days of food, ${sm.weights} weigh-ins, ${sm.measures} measurement days, ${sm.foods} foods, ${sm.recipes} recipes.</p>
      <div class="btnstack"><button class="btn" data-act="export">Back up now</button><button class="btn ghost" data-act="import">Restore from a backup file</button><button class="btn ghost" data-act="paste">Restore from pasted backup text</button></div>
      <p class="muted small">Works with no signal: ${HEALTH.sw === 'ready' ? 'Ready' : HEALTH.sw === 'off' ? 'Not available here' : 'Getting ready… open the app once more while online'}</p></section>`;
    b += `<section class="card"><h2>Daily goals</h2><p class="hint">Leave blank for no goal. Goals show as bars on Today.</p><div class="fields">${NUTS.map((n) => `<label class="field half"><span>${n.nm}${n.u ? ' (' + n.u + ')' : ''}</span><input inputmode="decimal" data-goal="${n.k}" value="${S.goals[n.k] != null ? h(S.goals[n.k]) : ''}"></label>`).join('')}</div><button class="btn" data-act="save-goals">Save goals</button></section>`;
    b += `<section class="card"><h2>Maintenance math</h2><div class="field"><span>Days to look back</span>${rangeChips(S.set.win, 'set-win', [[14, '14'], [21, '21'], [28, '28'], [42, '42']])}</div>
      <label class="field"><span>Calories per pound of body weight</span><input inputmode="decimal" id="set-kpl" value="${S.set.kpl}"></label><button class="btn ghost" data-act="save-kpl">Save</button>
      <p class="hint">3,500 is the usual rule of thumb. Longer look-backs are steadier; shorter ones react faster.</p></section>`;
    b += `<section class="card"><div class="list"><button class="row" data-act="open-sites"><span class="row-main"><span class="row-title">Measurement list</span></span>${IC.go}</button><button class="row" data-act="open-setup"><span class="row-main"><span class="row-title">Home Screen and moving phones</span></span>${IC.go}</button></div></section>`;
    b += `<section class="card"><h2>Start over</h2><p class="hint">Erases every log, weigh-in, measurement and food on this phone. Make a backup first.</p><button class="btn danger" data-act="erase">Erase everything</button></section>`;
    b += `<p class="muted small center">Food Log ${VERSION}${ENV.web ? '<br>' + h(location.origin + location.pathname) : ''}<br>Storage: main copy ${HEALTH.ls ? 'ok' : 'problem'}, second copy ${HEALTH.idb ? 'ok' : 'off'}${HEALTH.persisted ? ', protected' : ''}</p>`;
    return { title: 'More', body: b };
  }
  const INSTALL_STEPS = [
    'Open the app\'s address in <b>Safari</b> on the iPhone.',
    'Tap the <b>•••</b> button beside the address bar (or the Share button), then <b>Share</b>.',
    'Scroll down and tap <b>Add to Home Screen</b>.',
    'Leave <b>Open as Web App</b> switched on, then tap <b>Add</b>.',
    'Open Food Log from the new Home Screen icon. Always use that icon.'
  ];
  function viewSetup() {
    const b = `<section class="card"><h2>Put it on the Home Screen</h2><ol class="steps">${INSTALL_STEPS.map((s) => `<li>${s}</li>`).join('')}</ol></section>
      <section class="card"><h2>Move to a new iPhone</h2><ol class="steps"><li>On the old phone: More, <b>Back up now</b>, Save to Files, iCloud Drive.</li><li>On the new phone: add the app to the Home Screen as above.</li><li>Open it from the icon, then More, <b>Restore from a backup file</b>.</li></ol></section>
      <section class="card"><h2>What erases your logs</h2><ul class="plain"><li>Deleting the Food Log icon from the Home Screen.</li><li>Erasing the iPhone.</li><li>Erase everything, on the More tab.</li></ul><p class="muted">Closing the app, restarting the phone and iOS updates don't erase them. Gym Log's logs are kept separately and aren't touched.</p></section>`;
    return { title: 'Setup and moving', body: b };
  }
  function viewGate() {
    const url = location.origin + location.pathname;
    const desktop = !ENV.ios && !ENV.android;
    const qr = desktop ? qrSVG(url) : '';
    return `<div class="gate">
      <div class="gate-mark">${IC.mark}</div>
      <h1>${desktop ? 'Open Food Log on your iPhone' : 'Add Food Log to your Home Screen'}</h1>
      ${desktop && qr ? `<div class="gate-qr">${qr}</div><p>Point the iPhone camera at this code and tap the link. Then follow the steps that appear.</p>` : `<p>Your logs are saved only in the Home Screen app, so do this once before you start.</p><ol class="steps">${INSTALL_STEPS.slice(1).map((s) => `<li>${s}</li>`).join('')}</ol><p class="muted">No Add to Home Screen in the list? This page has to be open in Safari.</p>`}
      <button class="btn ghost" data-act="look">Look around first (made-up logs, nothing saved)</button>
      <button class="link quiet" data-act="force-app">${desktop ? 'Use it on this computer instead' : 'Opened it from the Home Screen icon and still see this page? Tap here.'}</button>
    </div>`;
  }

  /* ------------------------------------------------------------------ sheets */
  const SHEETS = {};
  SHEETS.add = (sh) => {
    const list = foodMatches(sh.q || '', 'all');
    return `<div class="sheet-head"><h2>Add to ${h(dayLabel(UI.date).toLowerCase() === 'today' ? 'today' : prettyDate(UI.date))}</h2><button class="iconbtn" data-act="close" aria-label="Close">${IC.x}</button></div>
      <div class="search"><input type="search" id="add-q" placeholder="Search your foods" value="${h(sh.q || '')}" data-in="add-q" autocomplete="off" aria-label="Search your foods"></div>
      <div id="add-list">${list.length ? `<div class="list">${list.map((f) => foodRow(f, 'pick-log')).join('')}</div>` : '<p class="muted">No matches.</p>'}</div>
      <div class="btnstack"><button class="btn ghost" data-act="one-off">One-off food instead</button><button class="btn ghost" data-act="new-food-log">Make a new food</button></div>`;
  };
  function amtCalc(sh) {
    const f = S.foods[sh.fid];
    const e = sh.eid ? findEntry(sh.eid) : null;
    let sv = null, per = null, miss = {};
    if (e && !(sh.adj && f)) {
      // Keep the logged numbers: scale the saved servings by how much the amount changed.
      if (sh.u === e.u && e.q > 0) sv = e.sv * (sh.q / e.q);
      else if (f) { const a = C.toServings(f, sh.q, sh.u), b = C.toServings(f, e.q, e.u); if (a != null && b) sv = e.sv * (a / b); }
    } else if (f) sv = C.toServings(f, sh.q, sh.u);
    if (sh.adj && f && C.isRecipe(f)) {
      const t = C.recipeTotal(f, S.foods, null, null, sh.adj);
      const yq = f.yq > 0 ? f.yq : 1;
      per = {};
      NK.forEach((k) => { per[k] = t.n[k] / yq; });
      miss = t.miss;
    } else if (e) {
      per = {};
      NK.forEach((k) => { if (e.ps[k] == null) { per[k] = 0; miss[k] = 1; } else per[k] = e.ps[k]; });
    } else if (f) { const p = ps(f.id); per = p.n; miss = p.miss; }
    const n = {};
    NK.forEach((k) => { n[k] = per && sv != null ? per[k] * sv : 0; });
    return { f, e, sv, n, miss, ok: sv != null && sv > 0 };
  }
  function amtLive(sh) {
    const c = amtCalc(sh);
    return `${c.ok ? headline(c.n) + nutGrid(c.n, c.miss) : `<p class="warn">${sh.q > 0 ? 'That unit doesn\'t work for this food.' : 'Pick an amount.'}</p>`}`;
  }
  SHEETS.amt = (sh) => {
    const c = amtCalc(sh);
    const f = c.f;
    const e = c.e;
    const name = f ? f.nm : e ? e.nm : 'Food';
    let b = `<div class="sheet-head"><h2>${h(name)}</h2><button class="iconbtn" data-act="close" aria-label="Close">${IC.x}</button></div>
      ${f ? `<p class="muted">1 serving = ${h(C.servingText(f))}</p>` : '<p class="muted">This food was deleted. You can still change the amount.</p>'}
      ${amountWidget(sh.q, sh.u, 'amt')}
      <div class="field"><span>Unit</span>${f ? unitSelect(f, sh.u, 'data-ch="amt-u" aria-label="Unit"') : `<select disabled><option>${h(sh.u)}</option></select>`}</div>
      <div id="amt-live">${amtLive(sh)}</div>`;
    if (f && C.isRecipe(f)) {
      const adj = sh.adj || f.ing;
      b += `<details class="adj"${sh.adjOpen ? ' open' : ''}><summary data-act="adj-toggle">Change ingredients for this one</summary>
        <p class="hint">Like 3 scoops instead of 2. This changes only this log${sh.eid ? ' entry' : ''}.</p>
        ${adj.map((it, i) => { const g = S.foods[it.id]; return g ? `<div class="pair adj-row"><span class="adj-nm">${h(g.nm)}</span><input class="q" inputmode="decimal" value="${h(fmtQtyPlain(it.q))}" data-in="adj-q" data-i="${i}" aria-label="Amount of ${h(g.nm)}"><span class="adj-u">${h(it.u)}</span></div>` : ''; }).join('')}
        <label class="row toggle bare"><span class="row-main"><span class="row-title">Also save these amounts to the recipe</span></span><input type="checkbox" data-ch="adj-save"${sh.adjSave ? ' checked' : ''}><span class="sw"></span></label>
        ${sh.adj ? '<button class="link" data-act="adj-reset">Go back to the recipe amounts</button>' : ''}
      </details>`;
    }
    b += `<div class="btnstack"><button class="btn" data-act="amt-save"${c.ok ? '' : ' disabled'}>${sh.eid ? 'Save changes' : 'Log it'}</button>${sh.eid ? '<button class="btn danger" data-act="entry-del">Delete this entry</button>' : ''}</div>`;
    return b;
  };
  SHEETS.oneoff = (sh) => {
    const v = sh.v || {};
    return `<div class="sheet-head"><h2>${sh.eid ? 'One-off food' : 'One-off food'}</h2><button class="iconbtn" data-act="close" aria-label="Close">${IC.x}</button></div>
      <p class="hint">For a restaurant meal or a plate at someone's house. Put in your best guess for the whole amount you ate. It's logged for ${h(dayLabel(UI.date))} only${sh.eid ? '' : ' unless you save it to your foods'}.</p>
      <label class="field"><span>What was it?</span><input id="oo-nm" value="${h(sh.nm || '')}" data-in="oo-nm" placeholder="Like Chicken and dumplings" autocomplete="off"></label>
      <div class="fields">${NUTS.map((n) => `<label class="field half"><span>${n.nm}${n.u ? ' (' + n.u + ')' : ''}</span><input inputmode="decimal" data-in="oo-v" data-k="${n.k}" value="${v[n.k] != null ? h(v[n.k]) : ''}" placeholder="unknown"></label>`).join('')}</div>
      ${sh.eid ? '' : `<label class="row toggle bare"><span class="row-main"><span class="row-title">Also save it to my foods</span></span><input type="checkbox" data-ch="oo-save"${sh.save ? ' checked' : ''}><span class="sw"></span></label>`}
      <div class="btnstack"><button class="btn" data-act="oo-done">${sh.eid ? 'Save changes' : 'Log it'}</button>${sh.eid ? '<button class="btn danger" data-act="entry-del">Delete this entry</button>' : ''}</div>`;
  };
  SHEETS.copy = (sh) => {
    const src = S.log[sh.from] || [];
    return `<div class="sheet-head"><h2>Copy foods</h2><button class="iconbtn" data-act="close" aria-label="Close">${IC.x}</button></div>
      <label class="field"><span>Copy from</span><input type="date" value="${sh.from}" data-ch="copy-from"></label>
      ${src.length ? `<div class="list">${src.map((e) => `<label class="row toggle"><span class="row-main"><span class="row-title">${h(e.nm)}</span><span class="row-sub">${e.one ? 'one-off · ' : h(amountText(e.q, e.u)) + ' · '}${fmtKcal(C.entryN(e).n.kcal)} cal</span></span><input type="checkbox" data-copy="${h(e.id)}"${sh.off && sh.off[e.id] ? '' : ' checked'}><span class="sw"></span></label>`).join('')}</div>
        <button class="btn" data-act="copy-do">Copy to ${h(dayLabel(UI.date))}</button>` : '<p class="muted">Nothing logged that day.</p>'}`;
  };
  SHEETS.pick = (sh) => {
    const exclude = {};
    if (UI.draft && UI.draft.id) { exclude[UI.draft.id] = 1; C.usedIn(UI.draft.id, S.foods).forEach((id) => { exclude[id] = 1; }); }
    const list = foodMatches(sh.q || '', 'all').filter((f) => !exclude[f.id]);
    return `<div class="sheet-head"><h2>Add ingredient</h2><button class="iconbtn" data-act="close" aria-label="Close">${IC.x}</button></div>
      <div class="search"><input type="search" id="pick-q" placeholder="Search your foods" value="${h(sh.q || '')}" data-in="pick-q" autocomplete="off" aria-label="Search your foods"></div>
      <div id="pick-list">${list.length ? `<div class="list">${list.map((f) => foodRow(f, 'pick-ing')).join('')}</div>` : '<p class="muted">No matches. Make the food on the Foods tab first.</p>'}</div>`;
  };
  SHEETS.wedit = (sh) => `<div class="sheet-head"><h2>${h(prettyDate(sh.d))}</h2><button class="iconbtn" data-act="close" aria-label="Close">${IC.x}</button></div>
      <label class="field"><span>Weight (${wUnit()})</span><input id="we-val" inputmode="decimal" value="${fmtW(S.wt[sh.d])}"></label>
      <div class="btnstack"><button class="btn" data-act="we-save">Save</button><button class="btn danger" data-act="we-del">Delete this weigh-in</button></div>`;
  SHEETS.confirm = (sh) => `<div class="sheet-head"><h2>${h(sh.title)}</h2><button class="iconbtn" data-act="close" aria-label="Close">${IC.x}</button></div>
      <p>${sh.msg}</p><div class="btnstack"><button class="btn ${sh.danger ? 'danger' : ''}" data-act="confirm-yes">${h(sh.yes || 'Yes')}</button><button class="btn ghost" data-act="close">Cancel</button></div>`;
  SHEETS.btext = (sh) => `<div class="sheet-head"><h2>Backup text</h2><button class="iconbtn" data-act="close" aria-label="Close">${IC.x}</button></div>
      <p class="hint">Saving a file didn't work here. Copy this text and paste it into a note or email to yourself. To restore, use "Restore from pasted backup text".</p>
      <textarea class="bt" rows="8" readonly id="bt-text">${h(sh.text)}</textarea><button class="btn" data-act="bt-copy">Copy text</button>`;
  SHEETS.paste = () => `<div class="sheet-head"><h2>Restore from text</h2><button class="iconbtn" data-act="close" aria-label="Close">${IC.x}</button></div>
      <p class="hint">Paste the backup text below.</p><textarea class="bt" rows="8" id="paste-text"></textarea><button class="btn" data-act="paste-do">Restore</button>`;
  SHEETS.restore = (sh) => {
    const sm = C.summary(sh.state);
    return `<div class="sheet-head"><h2>Restore this backup?</h2><button class="iconbtn" data-act="close" aria-label="Close">${IC.x}</button></div>
      <p>It has ${sm.days} days of food${sm.first ? ` (${h(prettyDate(sm.first, false))} to ${h(prettyDate(sm.last, false))})` : ''}, ${sm.weights} weigh-ins, ${sm.measures} measurement days, ${sm.foods} foods and ${sm.recipes} recipes.</p>
      <p><b>Everything on this phone will be replaced by the backup.</b></p>
      <div class="btnstack"><button class="btn" data-act="restore-do">Replace with the backup</button><button class="btn ghost" data-act="close">Cancel</button></div>`;
  };

  /* ------------------------------------------------------------------ render */
  const ROOTS = { today: rootToday, foods: rootFoods, body: rootBody, trends: rootTrends, more: rootMore };
  const VIEWS = { food: viewFood, recipe: viewRecipe, weights: viewWeights, measure: viewMeasure, site: viewSite, sites: viewSites, history: viewHistory, setup: viewSetup };
  const TABS = [['today', 'Today'], ['foods', 'Foods'], ['body', 'Body'], ['trends', 'Trends'], ['more', 'More']];
  function tabBar() {
    return `<nav class="tabs">${TABS.map((t) => `<button class="tab${UI.tab === t[0] ? ' on' : ''}" data-act="tab" data-t="${t[0]}" aria-label="${t[1]}">${IC[t[0]]}<span>${t[1]}</span></button>`).join('')}</nav>`;
  }
  function topView() { const st = UI.stacks[UI.tab]; return st[st.length - 1] || null; }
  function render(keepScroll) {
    const app = document.getElementById('app');
    if (MODE === 'gate') { app.innerHTML = viewGate(); return; }
    if (!UI.datePicked) UI.date = today();
    const y = window.scrollY;
    const oldSheet = document.querySelector('.sheet');
    const sy = oldSheet ? oldSheet.scrollTop : 0;
    const top = topView();
    const v = top ? VIEWS[top.v](top) : ROOTS[UI.tab]();
    app.innerHTML = `${MODE === 'preview' ? `<div class="previewbar">Preview with made-up logs. Nothing is saved.${window.FOODLOG_PREVIEW ? '' : ' <button class="link" data-act="exit-preview">Leave preview</button>'}</div>` : ''}
      <header class="top">${top ? `<button class="iconbtn back" data-act="back" aria-label="Back">${IC.back}</button>` : ''}<h1>${h(v.title)}</h1></header>
      <main>${v.body}</main>${tabBar()}
      ${UI.sheet ? `<div class="sheet-bg" data-act="sheet-bg"><div class="sheet" role="dialog" aria-modal="true">${SHEETS[UI.sheet.name](UI.sheet)}</div></div>` : ''}`;
    document.documentElement.classList.toggle('locked', !!UI.sheet);
    if (keepScroll === 'top') window.scrollTo(0, 0);
    else window.scrollTo(0, y);
    const ns = document.querySelector('.sheet');
    if (ns && oldSheet) ns.scrollTop = sy;
  }
  function go(view) { UI.stacks[UI.tab].push(view); UI.sheet = null; UI.otherUnit = null; render('top'); }
  function back() {
    const st = UI.stacks[UI.tab];
    st.pop();
    UI.otherUnit = null;
    render('top');
  }
  function openSheet(sh) { UI.sheet = sh; render(); }
  function closeSheet() { UI.sheet = null; render(); }
  function live() {
    const top = topView();
    if (top && top.v === 'recipe' && UI.draft) {
      const el = document.getElementById('r-live');
      if (el) el.innerHTML = recipeLive(UI.draft);
      UI.draft.ing.forEach((it, i) => {
        const f = S.foods[it.id];
        const k = document.getElementById('ingk-' + i);
        if (!f || !k) return;
        const sv = C.toServings(f, it.q, it.u);
        const p = ps(f.id);
        k.textContent = sv != null && p ? fmtKcal(p.n.kcal * sv) + ' cal' : 'can\'t convert';
      });
    }
    if (UI.sheet && UI.sheet.name === 'amt') {
      const el = document.getElementById('amt-live');
      if (el) el.innerHTML = amtLive(UI.sheet);
      const sb = document.querySelector('[data-act="amt-save"]');
      if (sb) sb.disabled = !amtCalc(UI.sheet).ok;
    }
  }

  /* ------------------------------------------------------------------ data actions */
  function findEntry(id) {
    for (const d of Object.keys(S.log)) { const e = S.log[d].find((x) => x.id === id); if (e) return e; }
    return null;
  }
  function entryDate(id) { return Object.keys(S.log).find((d) => S.log[d].some((x) => x.id === id)) || null; }
  function entryTime(d) {
    if (d === today()) return Date.now();
    const arr = S.log[d] || [];
    const base = C.parseYmd(d).getTime();
    const last = arr.reduce((m, e) => Math.max(m, e.t || 0), 0);
    return last && C.ymd(new Date(last)) === d ? last + 60000 : base;
  }
  function addEntry(e, d) {
    e.t = entryTime(d);
    (S.log[d] = S.log[d] || []).push(e);
    save();
  }
  function removeEntry(id) {
    const d = entryDate(id);
    if (!d) return null;
    const i = S.log[d].findIndex((x) => x.id === id);
    const e = S.log[d].splice(i, 1)[0];
    if (!S.log[d].length) delete S.log[d];
    save();
    return { d, e, i };
  }
  function setWeight(d, v) {
    if (!(v > 0 && v < 1500)) { toast('Type a weight, like 182.4'); return false; }
    S.wt[d] = round(v, 2);
    save();
    return true;
  }
  function saveFoodDraft(d) {
    const f = C.cleanFood(Object.assign({}, d, { id: d.id || C.newId(d.type === 'r' ? 'r' : 'f'), m: Date.now() }));
    if (!f) return null;
    S.foods[f.id] = f;
    save();
    return f;
  }
  function exportText() {
    return JSON.stringify(Object.assign({}, S, { exportedAt: new Date().toISOString(), meta: Object.assign({}, S.meta) }));
  }
  async function gzip(text) {
    if (typeof CompressionStream === 'undefined') return null;
    try {
      const cs = new CompressionStream('gzip');
      const stream = new Blob([text]).stream().pipeThrough(cs);
      return await new Response(stream).blob();
    } catch (e) { return null; }
  }
  async function gunzip(buf) {
    const ds = new DecompressionStream('gzip');
    const stream = new Blob([buf]).stream().pipeThrough(ds);
    return await new Response(stream).text();
  }
  function stamp() { return today(); }
  function backedUp(msg) {
    S.meta.lastBackup = Date.now();
    S.meta.snooze = 0;
    save();
    render();
    toast(msg);
  }
  function download(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 2000);
  }
  async function exportBackup() {
    if (MODE !== 'app') { toast('Backups work in the real app, not in this preview'); return; }
    const text = exportText();
    const gz = await gzip(text);
    const base = 'food-log-backup-' + stamp();
    const files = [];
    try { if (gz) files.push(new File([gz], base + '.json.gz', { type: 'application/gzip' })); } catch (e) { /* skip */ }
    try { files.push(new File([text], base + '.json', { type: 'application/json' })); } catch (e) { /* skip */ }
    const canShare = (f) => { try { return !!(navigator.share && navigator.canShare && navigator.canShare({ files: [f] })); } catch (e) { return false; } };
    const phone = ENV.ios || ENV.android;
    const file = phone ? files.find(canShare) : null;
    if (file) {
      try {
        await navigator.share({ files: [file] });
        backedUp('Backup made (' + Math.max(1, Math.round(file.size / 1024)) + ' KB). Keep it in Files or iCloud Drive.');
      } catch (err) {
        if (err && err.name === 'AbortError') toast('Backup cancelled. No file was saved.');
        else openSheet({ name: 'btext', text });
      }
      return;
    }
    if (!ENV.ios) {
      try { const f = files[0]; download(f, f.name); backedUp('Backup saved to your Downloads folder'); return; } catch (e) { /* fall through */ }
    }
    openSheet({ name: 'btext', text });
  }
  async function readBackupFile(file) {
    const buf = await file.arrayBuffer();
    const b = new Uint8Array(buf);
    let text;
    if (b[0] === 0x1f && b[1] === 0x8b) text = await gunzip(buf);
    else text = new TextDecoder().decode(b);
    return text;
  }
  function tryRestoreText(text) {
    let st = null;
    try { st = C.cleanState(JSON.parse(String(text).trim())); } catch (e) { st = null; }
    if (!st) { toast('That is not a Food Log backup'); return; }
    openSheet({ name: 'restore', state: st });
  }
  function fileInput() {
    let el = document.getElementById('file-in');
    if (el) return el;
    el = document.createElement('input');
    el.type = 'file';
    el.id = 'file-in';
    el.className = 'vh';
    el.tabIndex = -1;
    el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(el);
    el.addEventListener('change', async () => {
      const f = el.files && el.files[0];
      if (!f) return;
      try { tryRestoreText(await readBackupFile(f)); } catch (e) { toast('Could not read that file'); }
      el.value = '';
    });
    return el;
  }

  /* ------------------------------------------------------------------ click actions */
  const ACT = {};
  ACT.tab = (el) => {
    const t = el.dataset.t;
    if (UI.tab === t) UI.stacks[t] = [];
    UI.tab = t;
    UI.sheet = null;
    render('top');
  };
  ACT.back = back;
  ACT.close = closeSheet;
  ACT['sheet-bg'] = (el, ev) => { if (ev.target === el) closeSheet(); };
  ACT.undo = () => { const t = UI.toast; UI.toast = null; const el = document.getElementById('toast'); if (el) el.remove(); if (t && t.undo) t.undo(); };
  ACT.day = (el) => { UI.date = C.addDays(UI.date, +el.dataset.d); UI.datePicked = UI.date !== today(); render(); };
  ACT['go-today'] = () => { UI.date = today(); UI.datePicked = false; render(); };
  ACT.quick = (el) => {
    const f = S.foods[el.dataset.id];
    if (!f) return;
    const e = C.makeEntry(S.foods, f.id, f.dq || 1, f.du || 'serving');
    if (!e) { toast('That quick button has a unit that doesn\'t work. Edit the food.'); return; }
    const d = UI.date;
    addEntry(e, d);
    render();
    toast('Logged ' + f.nm, () => { removeEntry(e.id); render(); });
  };
  ACT['edit-quick'] = () => { UI.tab = 'foods'; UI.stacks.foods = []; UI.filter = 'quick'; UI.q = ''; render('top'); };
  ACT['add-food'] = () => openSheet({ name: 'add', q: '' });
  ACT['one-off'] = () => openSheet({ name: 'oneoff', nm: '', v: {}, save: false });
  ACT['pick-log'] = (el) => {
    const f = S.foods[el.dataset.id];
    if (!f) return;
    const d = C.servingDef(f);
    const unit = d.u;
    openSheet({ name: 'amt', fid: f.id, q: C.isRecipe(f) ? 1 : d.q, u: unit, adj: null });
  };
  ACT['amt-step'] = (el) => { UI.sheet.q = applyStep(UI.sheet.q, +el.dataset.d); render(); };
  ACT['amt-frac'] = (el) => { UI.sheet.q = applyFrac(UI.sheet.q, +el.dataset.v); render(); };
  ACT['adj-toggle'] = () => { UI.sheet.adjOpen = !UI.sheet.adjOpen; render(); };
  ACT['alln-toggle'] = () => { UI.allN = !UI.allN; render(); };
  ACT['adj-reset'] = () => { UI.sheet.adj = null; UI.sheet.adjSave = false; render(); };
  ACT['amt-save'] = () => {
    const sh = UI.sheet;
    const c = amtCalc(sh);
    if (!c.ok) return;
    if (sh.adj && sh.adjSave && c.f && C.isRecipe(c.f)) {
      c.f.ing = sh.adj.map((it) => ({ id: it.id, q: it.q, u: it.u }));
      c.f.m = Date.now();
      invalidate();
    }
    if (sh.eid) {
      const e = c.e;
      if (!e) { closeSheet(); return; }
      const before = JSON.parse(JSON.stringify(e));
      e.q = round(sh.q, 4);
      e.u = sh.u;
      e.sv = round(c.sv, 5);
      if (sh.adj && c.f) {
        const fresh = C.makeEntry(S.foods, c.f.id, sh.q, sh.u, sh.adj);
        e.ps = fresh.ps;
        e.adj = fresh.adj;
      }
      e.m = Date.now();
      save();
      UI.sheet = null;
      render();
      toast('Saved', () => { Object.assign(e, before); if (!before.adj) delete e.adj; save(); render(); });
      return;
    }
    const e = C.makeEntry(S.foods, sh.fid, sh.q, sh.u, sh.adj && !sh.adjSave ? sh.adj : null);
    if (!e) return;
    addEntry(e, UI.date);
    UI.sheet = null;
    render();
    toast('Logged ' + e.nm, () => { removeEntry(e.id); render(); });
  };
  ACT['edit-entry'] = (el) => {
    const e = findEntry(el.dataset.id);
    if (!e) return;
    if (e.one) { const v = {}; NK.forEach((k) => { if (e.ps[k] != null) v[k] = round(e.ps[k] * e.sv, 2); }); openSheet({ name: 'oneoff', eid: e.id, nm: e.nm, v }); return; }
    openSheet({ name: 'amt', eid: e.id, fid: e.fid, q: e.q, u: e.u, adj: e.adj ? e.adj.map((x) => Object.assign({}, x)) : null, adjOpen: !!e.adj });
  };
  ACT['entry-del'] = () => {
    const r = removeEntry(UI.sheet.eid);
    UI.sheet = null;
    render();
    if (r) toast('Deleted ' + r.e.nm, () => { (S.log[r.d] = S.log[r.d] || []).splice(r.i, 0, r.e); save(); render(); });
  };
  ACT['oo-done'] = () => {
    const sh = UI.sheet;
    const nm = (sh.nm || '').trim() || 'One-off food';
    const vals = {};
    NK.forEach((k) => { const v = numOrNull(sh.v[k]); if (v != null) vals[k] = v; });
    if (vals.kcal == null) { toast('Put in at least the calories'); return; }
    if (sh.eid) {
      const e = findEntry(sh.eid);
      if (e) { const fresh = C.oneOffEntry(nm, vals); e.nm = fresh.nm; e.ps = fresh.ps; e.sv = 1; e.q = 1; e.u = 'serving'; e.m = Date.now(); save(); }
      UI.sheet = null;
      render();
      toast('Saved');
      return;
    }
    let e;
    if (sh.save) {
      const f = saveFoodDraft({ type: 'f', nm, sq: 1, su: 'serving', n: vals, note: 'Saved from a one-off entry.' });
      e = C.makeEntry(S.foods, f.id, 1, 'serving');
    } else e = C.oneOffEntry(nm, vals);
    addEntry(e, UI.date);
    UI.sheet = null;
    render();
    toast('Logged ' + nm, () => { removeEntry(e.id); render(); });
  };
  ACT['copy-day'] = () => openSheet({ name: 'copy', from: C.addDays(UI.date, -1), off: {} });
  ACT['copy-do'] = () => {
    const sh = UI.sheet;
    const src = (S.log[sh.from] || []).filter((e) => !(sh.off && sh.off[e.id]));
    if (!src.length) { toast('Nothing picked'); return; }
    const added = [];
    src.forEach((e) => { const c = JSON.parse(JSON.stringify(e)); c.id = C.newId('e'); c.m = Date.now(); addEntry(c, UI.date); added.push(c.id); });
    UI.sheet = null;
    render();
    toast('Copied ' + added.length + ' item' + (added.length === 1 ? '' : 's'), () => { added.forEach(removeEntry); render(); });
  };
  ACT['save-today-w'] = () => {
    const v = numOrNull(document.getElementById('today-w').value);
    if (v == null) { toast('Type a weight, like 182.4'); return; }
    if (setWeight(UI.date, v)) { render(); toast('Weight saved'); }
  };

  ACT.filter = (el) => { UI.filter = el.dataset.v; render(); };
  ACT['open-food'] = (el) => {
    const f = S.foods[el.dataset.id];
    if (!f) return;
    go({ v: C.isRecipe(f) ? 'recipe' : 'food', id: f.id, draft: draftFromFood(f) });
  };
  ACT['new-food'] = () => { UI.afterSave = null; go({ v: 'food', draft: blankFood() }); };
  ACT['new-food-log'] = () => { UI.sheet = null; UI.tab = 'foods'; UI.stacks.foods = []; UI.afterSave = { log: true }; go({ v: 'food', draft: blankFood() }); };
  ACT['new-recipe'] = () => { UI.afterSave = null; go({ v: 'recipe', draft: blankRecipe() }); };
  ACT['xu-add'] = () => { UI.draft.xu.push({ u: '', s: null }); render(); };
  ACT['xu-del'] = (el) => { UI.draft.xu.splice(+el.dataset.i, 1); render(); };
  function validateFood(d) {
    if (!String(d.nm || '').trim()) return 'Give it a name';
    if (d.type === 'r') { if (!(d.yq > 0)) return 'Fill in how much it makes'; return null; }
    if (!(d.sq > 0)) return 'Fill in the serving size';
    return null;
  }
  function afterFoodSaved(f) {
    if (UI.afterSave && UI.afterSave.log) {
      UI.afterSave = null;
      UI.stacks.foods = [];
      UI.tab = 'today';
      const d = C.servingDef(f);
      openSheet({ name: 'amt', fid: f.id, q: C.isRecipe(f) ? 1 : d.q, u: d.u, adj: null });
      return;
    }
    UI.stacks[UI.tab].pop();
    render('top');
    toast('Saved ' + f.nm);
  }
  ACT['save-food'] = () => {
    const d = UI.draft;
    d.nm = String(d.nm || '').trim();
    d.xu = (d.xu || []).filter((x) => x.u && x.s > 0);
    const err = validateFood(d);
    if (err) { toast(err); return; }
    const f = saveFoodDraft(d);
    afterFoodSaved(f);
  };
  ACT['save-recipe'] = () => {
    const d = UI.draft;
    d.nm = String(d.nm || '').trim();
    const err = validateFood(d);
    if (err) { toast(err); return; }
    const f = saveFoodDraft(d);
    afterFoodSaved(f);
  };
  ACT['dup-food'] = () => {
    const d = JSON.parse(JSON.stringify(UI.draft));
    d.id = null;
    d.nm = d.nm + ' (copy)';
    delete d.pin;
    UI.stacks[UI.tab][UI.stacks[UI.tab].length - 1] = { v: d.type === 'r' ? 'recipe' : 'food', draft: d };
    render('top');
    toast('This is the copy. Change it and tap Save.');
  };
  ACT['del-food'] = () => {
    const d = UI.draft;
    const used = C.usedIn(d.id, S.foods).map((id) => S.foods[id].nm);
    openSheet({ name: 'confirm', title: 'Delete ' + d.nm + '?', danger: true, yes: 'Delete', act: 'del-food', id: d.id,
      msg: (used.length ? `It's an ingredient in <b>${used.map(h).join(', ')}</b>. Those will show a missing ingredient until you fix them. ` : '') + 'Days you already logged keep their numbers.' });
  };
  ACT['log-this'] = () => {
    const d = UI.draft;
    if (!d || !d.id) return;
    const f = S.foods[d.id];
    UI.stacks[UI.tab] = [];
    UI.tab = 'today';
    const sd = C.servingDef(f);
    openSheet({ name: 'amt', fid: f.id, q: C.isRecipe(f) ? 1 : sd.q, u: sd.u, adj: null });
  };
  ACT['ing-add'] = () => openSheet({ name: 'pick', q: '' });
  ACT['pick-ing'] = (el) => {
    const f = S.foods[el.dataset.id];
    if (!f) return;
    const sd = C.servingDef(f);
    UI.draft.ing.push({ id: f.id, q: C.isRecipe(f) ? 1 : sd.q, u: sd.u });
    UI.sheet = null;
    invalidate();
    render();
  };
  ACT['ing-del'] = (el) => { UI.draft.ing.splice(+el.dataset.i, 1); render(); };

  ACT['save-w'] = () => {
    const v = numOrNull(document.getElementById('w-val').value);
    if (v == null) { toast('Type a weight, like 182.4'); return; }
    const d = UI.wDate || today();
    if (setWeight(d, v)) { render(); toast('Weight saved for ' + dayLabel(d)); }
  };
  ACT['w-range'] = (el) => { UI.wRange = el.dataset.v === 'all' ? 'all' : +el.dataset.v; UI.pt.w = null; render(); };
  ACT['k-range'] = (el) => { UI.kRange = +el.dataset.v; UI.pt.k = null; render(); };
  ACT['site-range'] = (el) => { UI.siteRange = el.dataset.v === 'all' ? 'all' : +el.dataset.v; UI.pt.site = null; render(); };
  ACT.pt = (el) => { UI.pt[el.dataset.c] = el.dataset.l; const cap = document.getElementById('cap-' + el.dataset.c); if (cap) cap.textContent = el.dataset.l; };
  ACT['open-weights'] = () => go({ v: 'weights' });
  ACT['edit-w'] = (el) => openSheet({ name: 'wedit', d: el.dataset.d });
  ACT['we-save'] = () => {
    const v = numOrNull(document.getElementById('we-val').value);
    if (v == null) { toast('Type a weight'); return; }
    if (setWeight(UI.sheet.d, v)) { UI.sheet = null; render(); toast('Saved'); }
  };
  ACT['we-del'] = () => {
    const d = UI.sheet.d, old = S.wt[d];
    delete S.wt[d];
    save();
    UI.sheet = null;
    render();
    toast('Weigh-in deleted', () => { S.wt[d] = old; save(); render(); });
  };
  ACT['log-measure'] = () => go({ v: 'measure', d: today() });
  ACT['open-measure'] = (el) => go({ v: 'measure', d: el.dataset.d });
  ACT['save-measure'] = (el) => {
    const d = el.dataset.d;
    const row = {};
    let bad = false;
    document.querySelectorAll('[data-msite]').forEach((inp) => {
      const raw = inp.value.trim();
      if (!raw) return;
      const v = parseQty(raw);
      if (!(v > 0 && v < 200)) { bad = true; return; }
      row[inp.dataset.msite] = round(v, 2);
    });
    if (bad) { toast('One of the numbers doesn\'t look right'); return; }
    if (!Object.keys(row).length) { toast('Fill in at least one measurement'); return; }
    S.ms[d] = row;
    save();
    back();
    toast('Measurements saved for ' + dayLabel(d));
  };
  ACT['del-measure'] = (el) => {
    const d = el.dataset.d, old = S.ms[d];
    delete S.ms[d];
    save();
    back();
    toast('Deleted', () => { S.ms[d] = old; save(); render(); });
  };
  ACT['open-site'] = (el) => go({ v: 'site', id: el.dataset.id });
  ACT['open-sites'] = () => go({ v: 'sites' });
  ACT['site-up'] = (el) => { const i = +el.dataset.i; if (i < 1) return; const s = S.sites.splice(i, 1)[0]; S.sites.splice(i - 1, 0, s); save(); render(); };
  ACT['site-del'] = (el) => {
    const s = S.sites[+el.dataset.i];
    openSheet({ name: 'confirm', title: 'Remove ' + s.nm + '?', danger: true, yes: 'Remove', act: 'site-del', id: s.id, msg: 'Its history is removed too. Other measurements stay.' });
  };
  ACT['site-add'] = () => {
    const el = document.getElementById('site-new');
    const nm = el.value.trim();
    if (!nm) { toast('Type a name'); return; }
    S.sites.push({ id: C.newId('s'), nm: nm.slice(0, 60) });
    save();
    render();
  };
  ACT['open-history'] = () => go({ v: 'history' });
  ACT['open-day'] = (el) => { UI.date = el.dataset.d; UI.datePicked = UI.date !== today(); UI.tab = 'today'; UI.stacks.today = []; render('top'); };
  ACT['open-setup'] = () => go({ v: 'setup' });

  ACT.export = () => { exportBackup(); };
  ACT.snooze = () => { S.meta.snooze = Date.now() + 3 * 86400000; save(); render(); };
  ACT.import = () => { if (MODE !== 'app') { toast('Restore works in the real app, not in this preview'); return; } fileInput().click(); };
  ACT.paste = () => { if (MODE !== 'app') { toast('Restore works in the real app, not in this preview'); return; } openSheet({ name: 'paste' }); };
  ACT['paste-do'] = () => tryRestoreText(document.getElementById('paste-text').value);
  ACT['restore-do'] = () => {
    const st = UI.sheet.state;
    st.meta.lastBackup = Date.now();
    S = st;
    save();
    UI.sheet = null;
    UI.stacks = { today: [], foods: [], body: [], trends: [], more: [] };
    render('top');
    toast('Restored');
  };
  ACT['bt-copy'] = () => {
    const ta = document.getElementById('bt-text');
    const txt = ta.value;
    const done = () => { UI.sheet = null; backedUp('Copied. Paste it somewhere safe.'); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(done, () => { ta.select(); document.execCommand('copy'); done(); });
    else { ta.select(); document.execCommand('copy'); done(); }
  };
  ACT['save-goals'] = () => {
    const g = {};
    let bad = false;
    document.querySelectorAll('[data-goal]').forEach((inp) => {
      const raw = inp.value.trim();
      if (!raw) return;
      const v = parseQty(raw);
      if (!(v > 0)) { bad = true; return; }
      g[inp.dataset.goal] = v;
    });
    if (bad) { toast('One of the goals doesn\'t look right'); return; }
    S.goals = g;
    save();
    render();
    toast('Goals saved');
  };
  ACT['set-win'] = (el) => { S.set.win = +el.dataset.v; save(); render(); toast('Looking back ' + S.set.win + ' days'); };
  ACT['save-kpl'] = () => {
    const v = parseQty(document.getElementById('set-kpl').value);
    if (!(v >= 2000 && v <= 5000)) { toast('Use a number between 2,000 and 5,000'); return; }
    S.set.kpl = v;
    save();
    render();
    toast('Saved');
  };
  ACT.erase = () => openSheet({ name: 'confirm', title: 'Erase everything?', danger: true, yes: 'Erase everything', act: 'erase', msg: 'Every log, weigh-in, measurement and food on this phone will be erased. This can\'t be undone without a backup.' });
  ACT['confirm-yes'] = () => {
    const sh = UI.sheet;
    if (sh.act === 'del-food') {
      const f = S.foods[sh.id];
      delete S.foods[sh.id];
      save();
      UI.sheet = null;
      UI.stacks[UI.tab].pop();
      render('top');
      toast('Deleted ' + (f ? f.nm : 'food'), () => { if (f) { S.foods[f.id] = f; save(); render(); } });
    } else if (sh.act === 'site-del') {
      S.sites = S.sites.filter((s) => s.id !== sh.id);
      Object.keys(S.ms).forEach((d) => { delete S.ms[d][sh.id]; if (!Object.keys(S.ms[d]).length) delete S.ms[d]; });
      save();
      UI.sheet = null;
      render();
    } else if (sh.act === 'erase') {
      if (!sh.second) { UI.sheet = Object.assign({}, sh, { second: true, title: 'Are you sure?', msg: 'Last check. Everything will be gone.', yes: 'Yes, erase it all' }); render(); return; }
      S = C.freshState(true);
      save();
      UI.sheet = null;
      UI.stacks = { today: [], foods: [], body: [], trends: [], more: [] };
      UI.tab = 'today';
      render('top');
      toast('Erased. Starting foods are back.');
    }
  };
  ACT['hide-qr'] = () => { lsSet(QRKEY, '1'); render(); };
  ACT.look = () => { MODE = 'preview'; S = C.sampleState(today()); render('top'); };
  ACT['exit-preview'] = () => { location.reload(); };
  ACT['force-app'] = () => { lsSet(FORCEKEY, '1'); location.reload(); };

  /* ------------------------------------------------------------------ input actions */
  const IN = {};
  const CH = {};
  IN['food-q'] = (el) => { UI.q = el.value; const box = document.getElementById('food-list'); if (box) box.innerHTML = foodListHtml(); };
  IN['add-q'] = (el) => {
    UI.sheet.q = el.value;
    const list = foodMatches(el.value, 'all');
    document.getElementById('add-list').innerHTML = list.length ? `<div class="list">${list.map((f) => foodRow(f, 'pick-log')).join('')}</div>` : '<p class="muted">No matches.</p>';
  };
  IN['pick-q'] = (el) => {
    UI.sheet.q = el.value;
    const exclude = {};
    if (UI.draft && UI.draft.id) { exclude[UI.draft.id] = 1; C.usedIn(UI.draft.id, S.foods).forEach((id) => { exclude[id] = 1; }); }
    const list = foodMatches(el.value, 'all').filter((f) => !exclude[f.id]);
    document.getElementById('pick-list').innerHTML = list.length ? `<div class="list">${list.map((f) => foodRow(f, 'pick-ing')).join('')}</div>` : '<p class="muted">No matches.</p>';
  };
  IN['f-nm'] = (el) => { UI.draft.nm = el.value; };
  IN['r-nm'] = (el) => { UI.draft.nm = el.value; };
  IN['f-sq'] = (el) => { const v = parseQty(el.value); UI.draft.sq = v > 0 ? v : null; };
  IN['f-g'] = (el) => { const v = parseQty(el.value); UI.draft.g = v > 0 ? v : null; };
  IN['f-su-text'] = (el) => { UI.draft.su = el.value.trim() || 'serving'; };
  IN['r-yu-text'] = (el) => { UI.draft.yu = el.value.trim() || 'serving'; live(); };
  IN.fn = (el) => { const v = numOrNull(el.value); if (v == null) delete UI.draft.n[el.dataset.k]; else UI.draft.n[el.dataset.k] = v; };
  IN['xu-u'] = (el) => { UI.draft.xu[+el.dataset.i].u = el.value.trim(); };
  IN['xu-s'] = (el) => { const v = parseQty(el.value); UI.draft.xu[+el.dataset.i].s = v > 0 ? v : null; };
  IN['f-note'] = (el) => { UI.draft.note = el.value; };
  IN['f-dq'] = (el) => { const v = parseQty(el.value); UI.draft.dq = v > 0 ? v : 1; };
  IN['ing-q'] = (el) => { const v = parseQty(el.value); UI.draft.ing[+el.dataset.i].q = isFinite(v) && v >= 0 ? v : 0; live(); };
  IN['r-yq'] = (el) => { const v = parseQty(el.value); UI.draft.yq = v > 0 ? v : null; live(); };
  IN['r-yg'] = (el) => { const v = parseQty(el.value); UI.draft.yg = v > 0 ? v : null; };
  IN['oo-nm'] = (el) => { UI.sheet.nm = el.value; };
  IN['oo-v'] = (el) => { UI.sheet.v[el.dataset.k] = el.value; };
  IN['adj-q'] = (el) => {
    const sh = UI.sheet;
    const f = S.foods[sh.fid];
    if (!sh.adj) sh.adj = f.ing.map((x) => Object.assign({}, x));
    const v = parseQty(el.value);
    sh.adj[+el.dataset.i].q = isFinite(v) && v >= 0 ? v : 0;
    live();
  };
  IN['site-nm'] = (el) => { const s = S.sites[+el.dataset.i]; if (s && el.value.trim()) { s.nm = el.value.trim().slice(0, 60); save(); } };
  CH['amt-q'] = (el) => { const v = parseQty(el.value); if (isFinite(v) && v >= 0) UI.sheet.q = round(v, 4); render(); };
  CH['amt-u'] = (el) => {
    const sh = UI.sheet;
    const f = S.foods[sh.fid];
    const newU = el.value;
    // keep the same real amount when switching units
    if (f) {
      const sv = C.toServings(f, sh.q, sh.u);
      const one = C.toServings(f, 1, newU);
      if (sv != null && one) { let q = sv / one; q = q >= 10 ? Math.round(q) : Math.round(q * 4) / 4 || round(q, 3); sh.q = q; }
    }
    sh.u = newU;
    render();
  };
  CH['adj-save'] = (el) => { UI.sheet.adjSave = el.checked; if (el.checked && !UI.sheet.adj) { const f = S.foods[UI.sheet.fid]; UI.sheet.adj = f.ing.map((x) => Object.assign({}, x)); } };
  CH.pickdate = (el) => { if (C.isYmd(el.value)) { UI.date = el.value; UI.datePicked = UI.date !== today(); render(); } };
  CH.exclude = (el) => { if (el.checked) S.ex[UI.date] = 1; else delete S.ex[UI.date]; save(); render(); };
  CH['f-su'] = (el) => {
    if (el.value === '__other') { UI.otherUnit = 'f-su'; UI.draft.su = UI.draft.su || 'serving'; render(); return; }
    UI.otherUnit = null;
    UI.draft.su = el.value;
    if (el.value === 'serving') UI.draft.sq = 1;
    render();
  };
  CH['r-yu'] = (el) => {
    if (el.value === '__other') { UI.otherUnit = 'r-yu'; render(); return; }
    UI.otherUnit = null;
    UI.draft.yu = el.value;
    render();
  };
  CH['f-pin'] = (el) => {
    const d = UI.draft;
    d.pin = el.checked ? 1 : 0;
    if (d.pin) { const sd = C.servingDef(d.type === 'r' ? Object.assign({}, d) : d); d.dq = d.dq || (d.type === 'r' ? 1 : sd.q); d.du = d.du || sd.u; }
    render();
  };
  CH['f-du'] = (el) => { UI.draft.du = el.value; };
  CH['ing-u'] = (el) => {
    const it = UI.draft.ing[+el.dataset.i];
    const f = S.foods[it.id];
    const sv = C.toServings(f, it.q, it.u);
    const one = C.toServings(f, 1, el.value);
    if (sv != null && one) { let q = sv / one; q = q >= 10 ? round(q, 1) : Math.round(q * 8) / 8 || round(q, 3); it.q = q; }
    it.u = el.value;
    render();
  };
  CH['w-date'] = (el) => { if (C.isYmd(el.value)) { UI.wDate = el.value; render(); } };
  CH['m-date'] = (el) => {
    if (!C.isYmd(el.value)) return;
    const top = topView();
    top.d = el.value;
    render();
  };
  CH['copy-from'] = (el) => { if (C.isYmd(el.value)) { UI.sheet.from = el.value; UI.sheet.off = {}; render(); } };
  CH['oo-save'] = (el) => { UI.sheet.save = el.checked; };

  document.addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act;
    if (act === 'sheet-bg' && ev.target !== el) return;
    if (el.disabled) return;
    const fn = ACT[act];
    if (fn) { ev.preventDefault(); fn(el, ev); }
  });
  document.addEventListener('input', (ev) => { const el = ev.target; const fn = el.dataset && IN[el.dataset.in]; if (fn) fn(el, ev); });
  document.addEventListener('change', (ev) => {
    const el = ev.target;
    if (el.dataset && el.dataset.copy != null) {
      if (UI.sheet && UI.sheet.name === 'copy') { UI.sheet.off = UI.sheet.off || {}; if (el.checked) delete UI.sheet.off[el.dataset.copy]; else UI.sheet.off[el.dataset.copy] = 1; }
      return;
    }
    const fn = el.dataset && CH[el.dataset.ch];
    if (fn) fn(el, ev);
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter') return;
    const el = ev.target;
    if (el.id === 'today-w') { ev.preventDefault(); ACT['save-today-w'](); }
    else if (el.id === 'w-val') { ev.preventDefault(); ACT['save-w'](); }
    else if (el.id === 'amt-q') { el.blur(); }
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && S && MODE !== 'gate') { if (!UI.datePicked) render(); } });

  /* ------------------------------------------------------------------ start */
  async function start() {
    if (window.FOODLOG_PREVIEW) { MODE = 'preview'; S = C.sampleState(today()); UI.date = today(); render('top'); return; }
    const forced = lsGet(FORCEKEY) === '1';
    if (ENV.web && !ENV.standalone && !forced) MODE = 'gate';
    if (MODE === 'gate') { render(); return; }
    S = await loadState();
    if (!S) { S = C.freshState(true); save(); }
    UI.date = today();
    render('top');
    if (navigator.storage && navigator.storage.persist) {
      try { HEALTH.persisted = await navigator.storage.persist(); } catch (e) { /* ignore */ }
    }
    if ('serviceWorker' in navigator && ENV.web) {
      try {
        const hadController = !!navigator.serviceWorker.controller;
        const reg = await navigator.serviceWorker.register('sw.js');
        navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) { UI.swUpdate = true; if (UI.tab === 'today') render(); } });
        await navigator.serviceWorker.ready;
        const keys = await caches.keys();
        HEALTH.sw = keys.some((k) => k.indexOf('foodlog-') === 0) ? 'ready' : 'checking';
        if (reg && reg.update) reg.update().catch(() => {});
      } catch (e) { HEALTH.sw = 'off'; }
    } else HEALTH.sw = 'off';
    if (UI.tab === 'more') render();
  }
  window.__FOODLOG = { get S() { return S; }, UI, C, render, save, ACT };
  start();
})();
