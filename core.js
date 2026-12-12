/* Food Log core: units, nutrition math, maintenance math, data shape.
   No screen code here, so it can be tested on its own. */
(function (root) {
  'use strict';

  const NUTS = [
    { k: 'kcal', nm: 'Calories', u: '', dp: 0 },
    { k: 'p', nm: 'Protein', u: 'g', dp: 1 },
    { k: 'c', nm: 'Carbs', u: 'g', dp: 1 },
    { k: 'fib', nm: 'Fiber', u: 'g', dp: 1 },
    { k: 'sug', nm: 'Sugar', u: 'g', dp: 1 },
    { k: 'asg', nm: 'Added sugar', u: 'g', dp: 1 },
    { k: 'f', nm: 'Fat', u: 'g', dp: 1 },
    { k: 'sf', nm: 'Saturated fat', u: 'g', dp: 1 },
    { k: 'na', nm: 'Sodium', u: 'mg', dp: 0 },
    { k: 'chol', nm: 'Cholesterol', u: 'mg', dp: 0 }
  ];
  const NK = NUTS.map((n) => n.k);
  const NUT = {};
  NUTS.forEach((n) => { NUT[n.k] = n; });

  /* ---------------------------------------------------------------- units */
  const VOL = { tsp: 4.92892, tbsp: 14.7868, 'fl oz': 29.5735, cup: 236.588, ml: 1 };
  const WT = { g: 1, oz: 28.3495, lb: 453.592, kg: 1000 };
  const UNIT_CHOICES = ['serving', 'cup', 'tbsp', 'tsp', 'fl oz', 'ml', 'g', 'oz', 'lb', 'each', 'scoop', 'slice', 'packet', 'can', 'bag', 'bowl', 'piece', 'egg', 'tortilla', 'burrito', 'shake', 'bar', 'pinch'];
  const NOPLURAL = { tsp: 1, tbsp: 1, 'fl oz': 1, ml: 1, g: 1, oz: 1, lb: 1, kg: 1, each: 1 };

  function fam(u) { return VOL[u] ? 'v' : WT[u] ? 'w' : null; }
  function plural(u, q) {
    if (!(q > 1) || NOPLURAL[u]) return u;
    if (/(s|x|ch|sh)$/.test(u)) return u + 'es';
    if (/[^aeiou]y$/.test(u)) return u.slice(0, -1) + 'ies';
    return u + 's';
  }

  const FR = [[1 / 8, '⅛'], [1 / 4, '¼'], [1 / 3, '⅓'], [3 / 8, '⅜'], [1 / 2, '½'], [5 / 8, '⅝'], [2 / 3, '⅔'], [3 / 4, '¾'], [7 / 8, '⅞']];
  const FRTXT = { '⅛': '1/8', '¼': '1/4', '⅓': '1/3', '⅜': '3/8', '½': '1/2', '⅝': '5/8', '⅔': '2/3', '¾': '3/4', '⅞': '7/8' };

  function round(v, dp) { const m = Math.pow(10, dp || 0); return Math.round((+v || 0) * m) / m; }

  function fmtQty(q) {
    if (q == null || !isFinite(q)) return '';
    const neg = q < 0;
    q = Math.abs(q);
    const w = Math.floor(q + 1e-9);
    const fr = q - w;
    let s;
    if (fr < 0.005) s = String(w);
    else if (fr > 0.995) s = String(w + 1);
    else {
      const m = FR.find((x) => Math.abs(x[0] - fr) < 0.006);
      s = m ? (w ? w + ' ' : '') + m[1] : String(round(q, 2));
    }
    return (neg ? '-' : '') + s;
  }

  function parseQty(str) {
    if (typeof str === 'number') return isFinite(str) ? str : NaN;
    let s = String(str == null ? '' : str).trim().replace(/,/g, '.');
    if (!s) return NaN;
    Object.keys(FRTXT).forEach((ch) => { s = s.split(ch).join(' ' + FRTXT[ch]); });
    s = s.replace(/\s+/g, ' ').trim();
    let m;
    if ((m = s.match(/^-?\d*\.?\d+$/))) return parseFloat(s);
    if ((m = s.match(/^(\d+)\s*[ -]\s*(\d+)\s*\/\s*(\d+)$/))) return +m[3] ? +m[1] + m[2] / m[3] : NaN;
    if ((m = s.match(/^(\d*\.?\d+)\s*\/\s*(\d*\.?\d+)$/))) return +m[2] ? m[1] / m[2] : NaN;
    return NaN;
  }

  function fmtNum(v, dp) {
    if (v == null || !isFinite(v)) return '–';
    const r = round(v, dp);
    const abs = Math.abs(r);
    if (dp === 0 || abs >= 100) return Math.round(r).toLocaleString('en-US');
    return String(r);
  }

  /* ---------------------------------------------------------------- foods */
  function isRecipe(f) { return !!f && f.type === 'r'; }

  // The unit and size that "1 serving" means for this food.
  function servingDef(f) {
    if (isRecipe(f)) {
      const yq = f.yq > 0 ? f.yq : 1;
      return { q: 1, u: f.yu || 'serving', g: f.yg > 0 ? f.yg / yq : null };
    }
    return { q: f.sq > 0 ? f.sq : 1, u: f.su || 'serving', g: f.g > 0 ? f.g : null };
  }

  function unitsFor(f) {
    const d = servingDef(f);
    const out = [];
    const add = (u) => { if (u && out.indexOf(u) < 0) out.push(u); };
    add(d.u);
    const fd = fam(d.u);
    if (fd === 'v') Object.keys(VOL).forEach(add);
    if (fd === 'w' || d.g) Object.keys(WT).forEach(add);
    (f.xu || []).forEach((x) => add(x.u));
    if (isRecipe(f) && f.yq > 1) add('batch');
    if (!isRecipe(f) || d.u === 'serving') add('serving');
    return out;
  }

  // How many servings an amount is. null when the unit can't be converted.
  function toServings(f, q, u) {
    q = +q;
    if (!f || !isFinite(q)) return null;
    const d = servingDef(f);
    if (u === 'serving') return q;
    if (u === d.u) return q / d.q;
    const x = (f.xu || []).find((y) => y.u === u && y.s > 0);
    if (x) return q * x.s;
    if (u === 'batch' && isRecipe(f)) return q * (f.yq > 0 ? f.yq : 1);
    const fu = fam(u), fd = fam(d.u);
    if (fu === 'v' && fd === 'v') return (q * VOL[u]) / (d.q * VOL[d.u]);
    if (fu === 'w') {
      if (fd === 'w') return (q * WT[u]) / (d.q * WT[d.u]);
      if (d.g) return (q * WT[u]) / d.g;
    }
    return null;
  }

  function servingText(f) {
    const d = servingDef(f);
    if (isRecipe(f)) return '1 ' + d.u;
    let s = d.u === 'serving' ? '1 serving' : fmtQty(d.q) + ' ' + plural(d.u, d.q);
    if (d.g && fam(d.u) !== 'w') s += ' (' + round(d.g, 1) + ' g)';
    return s;
  }

  function zeroN() { const n = {}; NK.forEach((k) => { n[k] = 0; }); return n; }

  // Nutrition for 1 serving. miss[k] = some value was blank somewhere.
  function perServing(id, foods, seen, cache) {
    const f = foods[id];
    if (!f) return null;
    if (cache && cache[id] && !seen) return cache[id];
    let out;
    if (!isRecipe(f)) {
      const n = {}, miss = {};
      NK.forEach((k) => {
        const v = f.n ? f.n[k] : null;
        if (v == null || v === '' || !isFinite(v)) { n[k] = 0; miss[k] = 1; } else n[k] = +v;
      });
      out = { n, miss, err: [] };
    } else {
      const t = recipeTotal(f, foods, seen, cache);
      const yq = f.yq > 0 ? f.yq : 1;
      const n = {};
      NK.forEach((k) => { n[k] = t.n[k] / yq; });
      out = { n, miss: t.miss, err: t.err };
    }
    if (cache && !seen) cache[id] = out;
    return out;
  }

  function recipeTotal(r, foods, seen, cache, ingOverride) {
    const n = zeroN(), miss = {}, err = [];
    seen = seen || {};
    if (r.id && seen[r.id]) { err.push({ t: 'loop' }); return { n, miss, err }; }
    const s2 = Object.assign({}, seen);
    if (r.id) s2[r.id] = 1;
    (ingOverride || r.ing || []).forEach((it) => {
      const f = foods[it.id];
      if (!f) { err.push({ t: 'missing', it }); return; }
      const sv = toServings(f, it.q, it.u);
      if (sv == null) { err.push({ t: 'unit', it, nm: f.nm }); return; }
      const ps = perServing(it.id, foods, s2, null);
      if (!ps) return;
      NK.forEach((k) => { n[k] += ps.n[k] * sv; if (ps.miss[k]) miss[k] = 1; });
      ps.err.forEach((e) => err.push(e));
    });
    return { n, miss, err };
  }

  // Ids of recipes that use this food or recipe, directly or through another recipe.
  function usedIn(id, foods) {
    const out = [];
    Object.keys(foods).forEach((rid) => {
      const r = foods[rid];
      if (!isRecipe(r) || rid === id) return;
      if (dependsOn(rid, id, foods, {})) out.push(rid);
    });
    return out;
  }
  function dependsOn(rid, id, foods, seen) {
    const r = foods[rid];
    if (!isRecipe(r) || seen[rid]) return false;
    seen[rid] = 1;
    return (r.ing || []).some((it) => it.id === id || dependsOn(it.id, id, foods, seen));
  }

  /* ---------------------------------------------------------------- log */
  function newId(p) { return (p || 'x') + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

  function packN(n, miss) {
    const ps = {};
    NK.forEach((k) => { if (!(miss && miss[k])) ps[k] = round(n[k], 3); });
    return ps;
  }

  // A log entry keeps a copy of the numbers at the time it was logged,
  // so editing a food later never changes past days.
  function makeEntry(foods, id, q, u, ingOverride) {
    const f = foods[id];
    if (!f) return null;
    const sv = toServings(f, q, u);
    if (sv == null) return null;
    let ps;
    if (isRecipe(f) && ingOverride) {
      const t = recipeTotal(f, foods, null, null, ingOverride);
      const yq = f.yq > 0 ? f.yq : 1;
      const n = {};
      NK.forEach((k) => { n[k] = t.n[k] / yq; });
      ps = { n, miss: t.miss };
    } else ps = perServing(id, foods);
    const e = { id: newId('e'), fid: id, nm: f.nm, q: round(q, 4), u, sv: round(sv, 5), ps: packN(ps.n, ps.miss), m: Date.now(), t: Date.now() };
    if (ingOverride) e.adj = ingOverride.map((it) => ({ id: it.id, q: round(it.q, 4), u: it.u }));
    return e;
  }

  function oneOffEntry(nm, vals) {
    const ps = {};
    NK.forEach((k) => { const v = vals[k]; if (v != null && v !== '' && isFinite(v)) ps[k] = round(+v, 3); });
    return { id: newId('e'), fid: null, one: 1, nm: nm || 'One-off', q: 1, u: 'serving', sv: 1, ps, m: Date.now(), t: Date.now() };
  }

  function entryN(e) {
    const n = {}, miss = {};
    NK.forEach((k) => {
      const v = e.ps ? e.ps[k] : null;
      if (v == null || !isFinite(v)) { n[k] = 0; miss[k] = 1; } else n[k] = v * (e.sv || 0);
    });
    return { n, miss };
  }

  function dayTotals(entries) {
    const n = zeroN(), miss = {};
    (entries || []).forEach((e) => {
      const x = entryN(e);
      NK.forEach((k) => { n[k] += x.n[k]; if (x.miss[k]) miss[k] = 1; });
    });
    return { n, miss };
  }

  /* ---------------------------------------------------------------- dates */
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parseYmd(s) { const p = String(s).split('-'); return new Date(+p[0], +p[1] - 1, +p[2], 12, 0, 0); }
  function addDays(s, n) { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); }
  function diffDays(a, b) { return Math.round((parseYmd(b) - parseYmd(a)) / 86400000); }
  function weekStart(s) { const d = parseYmd(s); const wd = (d.getDay() + 6) % 7; d.setDate(d.getDate() - wd); return ymd(d); }
  function isYmd(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s); }

  /* ---------------------------------------------------------------- weight + maintenance */
  function linFit(pts) {
    const n = pts.length;
    if (n < 2) return null;
    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    pts.forEach((p) => { sx += p[0]; sy += p[1]; sxx += p[0] * p[0]; sxy += p[0] * p[1]; });
    const den = n * sxx - sx * sx;
    if (!den) return null;
    const slope = (n * sxy - sx * sy) / den;
    return { slope, icpt: (sy - slope * sx) / n };
  }

  function loggedDay(S, d) { const e = S.log[d]; return !!(e && e.length) && !S.ex[d]; }

  // Maintenance = average daily calories minus (weight trend in lb/day x calories per lb).
  // Uses the last `win` finished days (today is left out of the calories because it isn't over),
  // and every weigh-in from the start of that window through this morning.
  function maintenance(S, today, win, kpl) {
    win = win || 21;
    kpl = kpl || 3500;
    const end = addDays(today, -1);
    const start = addDays(end, -(win - 1));
    const days = [];
    for (let d = start; d <= end; d = addDays(d, 1)) if (loggedDay(S, d)) days.push(dayTotals(S.log[d]).n.kcal);
    const pts = [];
    Object.keys(S.wt).forEach((d) => {
      const v = S.wt[d];
      if (d >= start && d <= today && isFinite(v) && v > 0) pts.push([diffDays(start, d), +v]);
    });
    pts.sort((a, b) => a[0] - b[0]);
    const r = { start, end, win, kpl, nDays: days.length, nW: pts.length, span: pts.length ? pts[pts.length - 1][0] - pts[0][0] : 0 };
    r.avgIntake = days.length ? days.reduce((a, b) => a + b, 0) / days.length : null;
    const fit = pts.length >= 2 && r.span > 0 ? linFit(pts) : null;
    r.slopeDay = fit ? fit.slope : null;
    r.slopeWk = fit ? fit.slope * 7 : null;
    r.ok = days.length >= 7 && pts.length >= 5 && r.span >= 10;
    r.need = { days: Math.max(0, 7 - days.length), w: Math.max(0, 5 - pts.length), span: Math.max(0, 10 - r.span) };
    if (r.ok) {
      r.maint = r.avgIntake - fit.slope * kpl;
      r.balance = r.avgIntake - r.maint;
      r.conf = days.length >= 14 && pts.length >= 10 && r.span >= 18 ? 'good' : 'rough';
    } else r.conf = 'none';
    return r;
  }

  function weightAvg7(S, d) {
    let s = 0, n = 0;
    for (let i = 0; i < 7; i++) { const v = S.wt[addDays(d, -i)]; if (isFinite(v) && v > 0) { s += +v; n++; } }
    return n ? s / n : null;
  }

  // Calendar weeks (Monday start), newest first. Today's calories are left out because the day isn't over.
  function weekly(S, today, nWeeks) {
    const rows = [];
    let ws = weekStart(today);
    for (let i = 0; i < nWeeks; i++) {
      const s = addDays(ws, -7 * i), e = addDays(s, 6);
      let wS = 0, wN = 0, kS = 0, kN = 0, pS = 0, naS = 0;
      for (let d = s; d <= e; d = addDays(d, 1)) {
        const v = S.wt[d];
        if (isFinite(v) && v > 0) { wS += +v; wN++; }
        if (d < today && loggedDay(S, d)) { const t = dayTotals(S.log[d]).n; kS += t.kcal; pS += t.p; naS += t.na; kN++; }
      }
      rows.push({ s, e, cur: today >= s && today <= e, nW: wN, avgW: wN ? wS / wN : null, nK: kN, avgK: kN ? kS / kN : null, avgP: kN ? pS / kN : null, avgNa: kN ? naS / kN : null });
    }
    for (let i = 0; i < rows.length - 1; i++) {
      const a = rows[i], b = rows[i + 1];
      a.dW = a.avgW != null && b.avgW != null ? a.avgW - b.avgW : null;
    }
    return rows;
  }

  function avgOver(S, today, nDays) {
    const n = zeroN();
    let cnt = 0;
    for (let i = 1; i <= nDays; i++) {
      const d = addDays(today, -i);
      if (loggedDay(S, d)) { const t = dayTotals(S.log[d]).n; NK.forEach((k) => { n[k] += t[k]; }); cnt++; }
    }
    if (cnt) NK.forEach((k) => { n[k] /= cnt; });
    return { n, cnt };
  }

  /* ---------------------------------------------------------------- state */
  function defaultSites() {
    return [
      ['s_neck', 'Neck'], ['s_shoulders', 'Shoulders'], ['s_chest', 'Chest'], ['s_waist', 'Waist (at navel)'], ['s_hips', 'Hips'],
      ['s_arm_l', 'Left arm (flexed)'], ['s_arm_r', 'Right arm (flexed)'], ['s_thigh_l', 'Left thigh'], ['s_thigh_r', 'Right thigh'],
      ['s_calf_l', 'Left calf'], ['s_calf_r', 'Right calf']
    ].map((x) => ({ id: x[0], nm: x[1] }));
  }

  function freshState(seed) {
    return {
      app: 'food-log', v: 1,
      foods: seed ? seedFoods() : {},
      log: {}, ex: {}, wt: {}, ms: {},
      sites: defaultSites(),
      goals: { kcal: 2000, p: 180, na: 2300 },
      set: { win: 21, kpl: 3500 },
      meta: { created: Date.now(), lastBackup: 0, saved: 0 }
    };
  }

  function num(v) { v = +v; return isFinite(v) ? v : null; }

  function cleanFood(f) {
    if (!f || typeof f !== 'object' || !f.id || !f.nm) return null;
    const o = { id: String(f.id), nm: String(f.nm).slice(0, 120), type: f.type === 'r' ? 'r' : 'f', m: num(f.m) || 0 };
    if (o.type === 'r') {
      o.ing = Array.isArray(f.ing) ? f.ing.filter((it) => it && it.id).map((it) => ({ id: String(it.id), q: num(it.q) || 0, u: String(it.u || 'serving') })) : [];
      o.yq = num(f.yq) > 0 ? num(f.yq) : 1;
      o.yu = String(f.yu || 'serving');
      if (num(f.yg) > 0) o.yg = num(f.yg);
    } else {
      o.sq = num(f.sq) > 0 ? num(f.sq) : 1;
      o.su = String(f.su || 'serving');
      if (num(f.g) > 0) o.g = num(f.g);
      o.n = {};
      NK.forEach((k) => { if (f.n && f.n[k] != null && f.n[k] !== '' && isFinite(f.n[k])) o.n[k] = +f.n[k]; });
      if (Array.isArray(f.xu)) o.xu = f.xu.filter((x) => x && x.u && num(x.s) > 0).map((x) => ({ u: String(x.u), s: num(x.s) }));
    }
    if (f.note) o.note = String(f.note).slice(0, 600);
    if (f.pin) { o.pin = 1; o.dq = num(f.dq) > 0 ? num(f.dq) : 1; o.du = String(f.du || 'serving'); }
    return o;
  }

  function cleanEntry(e) {
    if (!e || typeof e !== 'object') return null;
    const o = { id: String(e.id || newId('e')), fid: e.fid ? String(e.fid) : null, nm: String(e.nm || 'Food').slice(0, 120), q: num(e.q) || 0, u: String(e.u || 'serving'), sv: num(e.sv) || 0, ps: {}, m: num(e.m) || 0, t: num(e.t) || 0 };
    NK.forEach((k) => { if (e.ps && e.ps[k] != null && isFinite(e.ps[k])) o.ps[k] = +e.ps[k]; });
    if (e.one) o.one = 1;
    if (Array.isArray(e.adj)) o.adj = e.adj.filter((it) => it && it.id).map((it) => ({ id: String(it.id), q: num(it.q) || 0, u: String(it.u || 'serving') }));
    return o;
  }

  function cleanState(o) {
    if (!o || typeof o !== 'object' || o.app !== 'food-log') throw new Error('not a Food Log file');
    const S = freshState(false);
    if (o.foods && typeof o.foods === 'object') Object.keys(o.foods).forEach((id) => { const f = cleanFood(o.foods[id]); if (f) S.foods[f.id] = f; });
    if (o.log && typeof o.log === 'object') Object.keys(o.log).forEach((d) => {
      if (!isYmd(d) || !Array.isArray(o.log[d])) return;
      const arr = o.log[d].map(cleanEntry).filter(Boolean);
      if (arr.length) S.log[d] = arr;
    });
    if (o.ex && typeof o.ex === 'object') Object.keys(o.ex).forEach((d) => { if (isYmd(d) && o.ex[d]) S.ex[d] = 1; });
    if (o.wt && typeof o.wt === 'object') Object.keys(o.wt).forEach((d) => { const v = num(o.wt[d]); if (isYmd(d) && v > 0) S.wt[d] = v; });
    if (Array.isArray(o.sites) && o.sites.length) S.sites = o.sites.filter((s) => s && s.id && s.nm).map((s) => ({ id: String(s.id), nm: String(s.nm).slice(0, 60) }));
    if (o.ms && typeof o.ms === 'object') Object.keys(o.ms).forEach((d) => {
      if (!isYmd(d) || !o.ms[d] || typeof o.ms[d] !== 'object') return;
      const row = {};
      Object.keys(o.ms[d]).forEach((sid) => { const v = num(o.ms[d][sid]); if (v > 0) row[sid] = v; });
      if (Object.keys(row).length) S.ms[d] = row;
    });
    if (o.goals && typeof o.goals === 'object') { S.goals = {}; NK.forEach((k) => { const v = num(o.goals[k]); if (v > 0) S.goals[k] = v; }); }
    if (o.set && typeof o.set === 'object') {
      const w = num(o.set.win), k = num(o.set.kpl);
      if ([14, 21, 28, 42].indexOf(w) >= 0) S.set.win = w;
      if (k >= 2000 && k <= 5000) S.set.kpl = k;
    }
    if (o.meta && typeof o.meta === 'object') {
      S.meta.created = num(o.meta.created) || S.meta.created;
      S.meta.lastBackup = num(o.meta.lastBackup) || 0;
      S.meta.saved = num(o.meta.saved) || 0;
      if (num(o.meta.snooze) > 0) S.meta.snooze = num(o.meta.snooze);
    }
    return S;
  }

  function summary(S) {
    const days = Object.keys(S.log).sort();
    const wts = Object.keys(S.wt).sort();
    let entries = 0;
    days.forEach((d) => { entries += S.log[d].length; });
    return {
      foods: Object.values(S.foods).filter((f) => !isRecipe(f)).length,
      recipes: Object.values(S.foods).filter(isRecipe).length,
      days: days.length, entries, first: days[0] || null, last: days[days.length - 1] || null,
      weights: wts.length, measures: Object.keys(S.ms).length
    };
  }

  /* ---------------------------------------------------------------- starting foods */
  function seedFoods() {
    const F = {};
    const food = (id, nm, sq, su, g, n, extra) => { F[id] = Object.assign({ id, nm, type: 'f', sq, su, g, n, m: 0 }, extra || {}); };
    const rec = (id, nm, ing, yq, yu, extra) => { F[id] = Object.assign({ id, nm, type: 'r', ing: ing.map((x) => ({ id: x[0], q: x[1], u: x[2] })), yq, yu, m: 0 }, extra || {}); };
    const can = { xu: [{ u: 'can', s: 3.5 }] };

    food('f_milk', 'Skim milk (fat free)', 1, 'cup', 245, { kcal: 90, p: 8, c: 12, fib: 0, sug: 12, asg: 0, f: 0, sf: 0, na: 130, chol: 5 },
      { note: 'Calories and sodium from what you gave me Dec 7. Sugar and cholesterol are typical skim milk values (my estimate).' });
    food('f_soy', 'Nutricost soy protein isolate (unflavored)', 1, 'scoop', 11, { kcal: 40, p: 10, c: 0, fib: 0, sug: 0, asg: 0, f: 0, sf: 0, na: 110, chol: 0 },
      { note: 'Nutricost label: 40 calories, 10 g protein, 110 mg sodium per 11 g scoop.' });
    food('f_collagen', 'Collagen peptides', 1, 'scoop', null, { kcal: 40, p: 11 }, { note: 'The numbers you gave me Dec 7. Other values unknown.' });
    food('f_kid_l', 'GV no-salt-added light red kidney beans', 0.5, 'cup', 130, { kcal: 120, p: 7, c: 21, fib: 5, sug: 2, asg: 1, f: 0, sf: 0, na: 10, chol: 0 },
      Object.assign({ note: 'From your label photo, Dec 11. About 3.5 servings per can.' }, can));
    food('f_kid_d', 'GV no-salt-added dark red kidney beans', 0.5, 'cup', 130, { kcal: 120, p: 7, c: 21, fib: 5, sug: 2, asg: 1, f: 0, sf: 0, na: 10, chol: 0 },
      Object.assign({ note: 'Assumed the same as the light red can. Check your can and edit if it differs.' }, can));
    food('f_black', 'GV no-salt-added black beans', 0.5, 'cup', 130, { kcal: 120, p: 7, c: 22, fib: 7, sug: 1, asg: 0, f: 0.5, sf: 0, na: 10, chol: 0 },
      Object.assign({ note: 'From online listings (fatsecret, nutritionvalue.org). Check your can.' }, can));
    food('f_lentil', 'GV organic lentils (canned)', 0.5, 'cup', 130, { kcal: 110, p: 7, c: 21, fib: 3, sug: 1, asg: 0, f: 0, sf: 0, na: 115, chol: 0 },
      Object.assign({ note: 'From a fatsecret listing. Check your can.' }, can));
    food('f_tom', 'GV no-salt-added diced tomatoes', 0.5, 'cup', 121, { kcal: 25, p: 1, c: 5, fib: 1, sug: 3, asg: 0, f: 0, sf: 0, na: 15, chol: 0 },
      Object.assign({ note: 'From a fatsecret listing. About 3.5 servings per 14.5 oz can.' }, can));
    food('f_chiliseas', 'McCormick mild chili mix, 30% less sodium', 1, 'tbsp', 9, { kcal: 30, p: 1, c: 6, fib: 1, sug: 1, asg: 1, f: 0, sf: 0, na: 270, chol: 0 },
      { xu: [{ u: 'packet', s: 4 }], note: 'McCormick label: 270 mg sodium per tablespoon, 4 servings per packet.' });
    food('f_turkey', 'Ground turkey 93/7 (Jennie-O), raw', 112, 'g', null, { kcal: 170, p: 22, c: 0, fib: 0, sug: 0, asg: 0, f: 8, sf: 2.5, na: 90, chol: 90 },
      { note: 'Label values used in our Dec 7 chat.' });
    food('f_turkey_d', 'Ground turkey 93/7, browned and drained', 112, 'g', null, { kcal: 159, p: 22, c: 0, fib: 0, sug: 0, asg: 0, f: 6.75, sf: 2.1, na: 90, chol: 90 },
      { note: 'Raw label minus my estimate of the fat you pour off. Log it by its raw weight (3 lb package = 3 lb).' });
    food('f_sourcream', 'Daisy Light sour cream', 2, 'tbsp', 30, { kcal: 35, p: 2, c: 1, fib: 0, sug: 1, asg: 0, f: 2.5, sf: 1.5, na: 15, chol: 10 },
      { note: 'Label values from our Dec 7 chat.' });
    food('f_cheddar', 'Kraft sharp cheddar, shredded', 0.25, 'cup', 28, { kcal: 110, p: 6, c: 1, fib: 0, sug: 0, asg: 0, f: 9, sf: 6, na: 170, chol: 25 },
      { note: 'Label values from our Dec 7 chat.' });
    food('f_tortilla', 'Mission Carb Balance whole wheat tortilla', 1, 'tortilla', null, { kcal: 110, p: 8, c: 33, fib: 30, f: 6, sf: 2, na: 550 },
      { note: 'From your label photo, Dec 7. Worth double-checking the fat and fiber against the package.' });
    food('f_salsa', 'Mild salsa', 1, 'tbsp', null, { kcal: 5, p: 0, c: 1, f: 0, sf: 0, na: 115 }, { note: 'From your label photo, Dec 7.' });
    food('f_egg', 'Egg, large, hard-boiled', 1, 'egg', 50, { kcal: 78, p: 6.3, c: 0.6, fib: 0, sug: 0.6, asg: 0, f: 5.3, sf: 1.6, na: 62, chol: 186 },
      { note: 'USDA values for one large hard-boiled egg.' });
    food('f_soymar', 'Soy sauce marinade soaked in (per egg)', 1, 'egg', null, { kcal: 8, p: 0, c: 2, fib: 0, sug: 2, asg: 2, f: 0, sf: 0, na: 225, chol: 0 },
      { note: 'My rough estimate: about 150 to 300 mg sodium per egg depending on soak time, so 225 here, plus a little sugar.' });
    food('f_pasta_t', 'Veggie protein pasta, tomato rotini', 1, 'bag', null, { kcal: 330, p: 20, c: 53, fib: 5, f: 4, sf: 0.5, na: 660 },
      { note: 'From your label photo, Dec 7.' });
    food('f_pasta_c', 'Veggie protein pasta, cheddar penne', 1, 'bag', null, { kcal: 400, p: 20, c: 47, fib: 3, f: 15, sf: 5, na: 970 },
      { note: 'From your label photo, Dec 7.' });
    food('f_oats', 'Old-fashioned oats, dry', 0.5, 'cup', 40, { kcal: 150, p: 5, c: 27, fib: 4, sug: 1, asg: 0, f: 3, sf: 0.5, na: 0, chol: 0 },
      { note: 'Typical oats label (my knowledge). Check yours.' });
    food('f_salt', 'Table salt', 1, 'tsp', 6, { kcal: 0, p: 0, c: 0, f: 0, sf: 0, sug: 0, asg: 0, fib: 0, na: 2325, chol: 0 }, { note: 'USDA: about 2,325 mg sodium per teaspoon.' });
    food('f_sugar', 'Sugar, white', 1, 'tsp', 4.2, { kcal: 16, p: 0, c: 4.2, fib: 0, sug: 4.2, asg: 4.2, f: 0, sf: 0, na: 0, chol: 0 }, { note: 'USDA values.' });

    rec('r_chili', 'Turkey bean chili (Dec 11 batch)', [
      ['f_kid_l', 2, 'can'], ['f_kid_d', 2, 'can'], ['f_black', 2, 'can'], ['f_lentil', 1, 'can'], ['f_tom', 1, 'can'],
      ['f_chiliseas', 2, 'packet'], ['f_turkey_d', 3, 'lb']
    ], 19.25, 'cup', { note: 'Yield is my estimate (about 19 cups). Measure your next batch and change the yield to what you actually get.' });
    rec('r_bowl', 'Chili bowl', [['r_chili', 2, 'cup'], ['f_sourcream', 1, 'tbsp'], ['f_cheddar', 0.25, 'cup']], 1, 'bowl',
      { pin: 1, dq: 1, du: 'bowl', note: '2 cups chili, 1 tbsp sour cream, 1/4 cup cheddar.' });
    rec('r_burrito', 'Chili burrito', [['f_tortilla', 1, 'tortilla'], ['r_chili', 1, 'cup'], ['f_sourcream', 1, 'tbsp'], ['f_cheddar', 0.25, 'cup'], ['f_salsa', 1, 'tbsp']], 1, 'burrito',
      { pin: 1, dq: 1, du: 'burrito' });
    rec('r_shake', 'Protein shake', [['f_milk', 2, 'cup'], ['f_soy', 2, 'scoop']], 1, 'shake',
      { pin: 1, dq: 1, du: 'shake', note: '16 oz skim milk and 2 scoops. Change the scoops for one shake when you log it.' });
    rec('r_soyegg', 'Soy sauce egg', [['f_egg', 1, 'egg'], ['f_soymar', 1, 'egg']], 1, 'egg', { pin: 1, dq: 3, du: 'egg' });
    F.f_pasta_t.pin = 1; F.f_pasta_t.dq = 1; F.f_pasta_t.du = 'bag';
    return F;
  }

  /* ---------------------------------------------------------------- sample data for the preview */
  function sampleState(today) {
    const S = freshState(true);
    let w = 180.5;
    let seed = 7;
    const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
    for (let i = 34; i >= 0; i--) {
      const d = addDays(today, -i);
      if (i > 0 || true) {
        const arr = [];
        const add = (id, q, u) => { const e = makeEntry(S.foods, id, q, u); if (e) arr.push(e); };
        add('r_shake', 1, 'shake');
        add('r_soyegg', 3, 'egg');
        if (rnd() > 0.5) add('r_burrito', 1, 'burrito'); else add('f_pasta_t', 1, 'bag');
        add('r_bowl', 1, 'bowl');
        if (i > 0) add('r_shake', 1, 'shake');
        if (rnd() > 0.85) arr.push(oneOffEntry('Chicken and dumplings at Grandma\'s', { kcal: 520, p: 28, c: 48, f: 22, na: 1400 }));
        if (i !== 6 && i !== 13) S.log[d] = arr;
      }
      w += (rnd() - 0.48) * 0.9 - 0.02;
      if (rnd() > 0.15) S.wt[d] = round(w, 1);
      if (i % 4 === 0) S.ms[d] = { s_waist: round(33.4 - (34 - i) * 0.02 + rnd() * 0.2, 2), s_chest: round(38.5 + (34 - i) * 0.02, 2), s_arm_l: round(13.1 + (34 - i) * 0.01, 2), s_arm_r: round(13.2 + (34 - i) * 0.01, 2) };
    }
    return S;
  }

  const API = {
    NUTS, NK, NUT, VOL, WT, UNIT_CHOICES, fam, plural, round, fmtQty, parseQty, fmtNum, FR,
    isRecipe, servingDef, unitsFor, toServings, servingText, perServing, recipeTotal, usedIn, dependsOn, zeroN,
    newId, makeEntry, oneOffEntry, entryN, dayTotals, packN,
    ymd, parseYmd, addDays, diffDays, weekStart, isYmd,
    linFit, maintenance, weightAvg7, weekly, avgOver, loggedDay,
    defaultSites, freshState, cleanState, cleanFood, cleanEntry, summary, seedFoods, sampleState
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.FL = API;
})(typeof window !== 'undefined' ? window : this);
