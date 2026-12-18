/* Tiradadi — dice roller e scheda personaggio per D&D 5e (PWA, funziona offline) */
(() => {
  'use strict';

  /* =====================================================================
     Utilità
     ===================================================================== */
  const $ = (id) => document.getElementById(id);

  // Crea elementi DOM in modo sicuro (niente innerHTML con dati dell'utente).
  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === null || v === undefined || v === false) continue;
        if (k === 'class') e.className = v;
        else if (k === 'text') e.textContent = v;
        else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
        else if (v === true) e.setAttribute(k, '');
        else e.setAttribute(k, String(v));
      }
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid === null || kid === undefined || kid === false) continue;
      e.appendChild(typeof kid === 'string' || typeof kid === 'number' ? document.createTextNode(String(kid)) : kid);
    }
    return e;
  }
  const el = (tag, cls, text) => h(tag, { class: cls || null }, text === undefined ? null : text);

  const els = {
    result: $('result'), resLabel: $('resLabel'), resTotal: $('resTotal'), resCaption: $('resCaption'),
    resBanner: $('resBanner'), resBreak: $('resBreak'), copyBtn: $('copyBtn'),
    form: $('rollForm'), expr: $('expr'), err: $('err'), dice: $('dice'),
    modMinus: $('modMinus'), modPlus: $('modPlus'), modVal: $('modVal'),
    crit: $('crit'), saveFav: $('saveFav'), favs: $('favs'), hist: $('hist'), clearHist: $('clearHist'),
    toast: $('toast'), tLabel: $('tLabel'), tTotal: $('tTotal'), tDetail: $('tDetail'), tNote: $('tNote'),
    tabDice: $('tab-dice'), tabSheet: $('tab-sheet'), panelDice: $('panel-dice'), panelSheet: $('panel-sheet'),
    sheet: $('sheet')
  };
  const reducedMotion = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

  const store = {
    get(key, fallback) {
      try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage non disponibile */ }
    }
  };
  const KEY_HIST = 'tiradadi.history.v1';
  const KEY_FAVS = 'tiradadi.favs.v1';
  const KEY_CHARS = 'tiradadi.chars.v1';
  const KEY_EXAMPLE = 'tiradadi.example.v1';
  const KEY_TAB = 'tiradadi.tab.v1';
  const KEY_APIKEY = 'tiradadi.apikey.v1';
  const KEY_MODEL = 'tiradadi.model.v1';

  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  function toInt(v) {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'number') return Number.isFinite(v) ? Math.trunc(v) : null;
    const n = parseInt(String(v).trim().replace(/[−–—]/g, '-'), 10);
    return Number.isFinite(n) ? n : null;
  }
  const rangeInt = (v, lo, hi) => { const n = toInt(v); return n !== null && n >= lo && n <= hi ? n : null; };
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max || 120) : '');
  const fmtSigned = (n) => (n > 0 ? '+' + n : n < 0 ? '−' + Math.abs(n) : '0');
  const fmtBonus = (n) => (n < 0 ? '−' + Math.abs(n) : '+' + n);
  function haptic() {
    try { if (navigator.vibrate) navigator.vibrate(10); } catch (e) { /* ignore */ }
  }

  /* =====================================================================
     Generatore casuale, notazione dei dadi, tiri
     ===================================================================== */
  function rng(n) {
    try {
      const buf = new Uint32Array(1);
      const range = 4294967296;
      const limit = range - (range % n);
      let x;
      do { crypto.getRandomValues(buf); x = buf[0]; } while (x >= limit);
      return (x % n) + 1;
    } catch (e) {
      return Math.floor(Math.random() * n) + 1;
    }
  }

  class ParseError extends Error {}

  function parse(input) {
    const s = String(input).toLowerCase().replace(/[−–—]/g, '-').replace(/\s+/g, '');
    if (!s) throw new ParseError('Scrivi un tiro, per esempio 1d20+5.');
    const re = /([+-])?(?:(\d*)d(\d+|%)(?:(kh|kl|dh|dl|k)(\d+)?)?|(\d+))/y;
    const terms = [];
    let i = 0;
    while (i < s.length) {
      re.lastIndex = i;
      const m = re.exec(s);
      if (!m && /^[+-]$/.test(s.slice(i))) throw new ParseError('Manca qualcosa dopo il segno finale.');
      if (!m) throw new ParseError('Non riesco a leggere «' + s.slice(i) + '». Usa la forma 2d6+3.');
      if (terms.length && !m[1]) throw new ParseError('Separa i termini con + o −.');
      const sign = m[1] === '-' ? -1 : 1;
      if (m[6] !== undefined) {
        const value = parseInt(m[6], 10);
        if (value > 100000) throw new ParseError('Il modificatore è troppo grande.');
        terms.push({ type: 'flat', sign, value });
      } else {
        const count = m[2] === '' ? 1 : parseInt(m[2], 10);
        const sides = m[3] === '%' ? 100 : parseInt(m[3], 10);
        if (count < 1 || count > 100) throw new ParseError('Puoi tirare da 1 a 100 dadi per gruppo.');
        if (sides < 2 || sides > 1000) throw new ParseError('I dadi vanno da d2 a d1000.');
        let keep = null;
        if (m[4]) {
          const kind = m[4] === 'k' ? 'kh' : m[4];
          const n = m[5] ? parseInt(m[5], 10) : 1;
          if (kind[0] === 'k' && (n < 1 || n > count)) throw new ParseError('Non puoi tenere ' + n + ' dadi su ' + count + '.');
          if (kind[0] === 'd' && (n < 1 || n >= count)) throw new ParseError('Non puoi scartare ' + n + ' dadi su ' + count + '.');
          keep = { kind, n };
        }
        terms.push({ type: 'dice', sign, count, sides, keep });
      }
      i = re.lastIndex;
    }
    return terms;
  }

  function termStr(t) {
    if (t.type === 'flat') return String(t.value);
    return t.count + 'd' + t.sides + (t.keep ? t.keep.kind + t.keep.n : '');
  }
  const serialize = (terms) => terms.map((t, i) => (t.sign < 0 ? '-' : (i ? '+' : '')) + termStr(t)).join('');
  const pretty = (s) => s.replace(/[+-]/g, (c) => (c === '-' ? ' − ' : ' + ')).trim();
  function isValidExpr(s) {
    try { parse(s); return true; } catch (e) { return false; }
  }
  function cleanExpr(s) {
    const t = String(s || '').toLowerCase().replace(/\s+/g, '').replace(/[−–—]/g, '-');
    if (!t) return '';
    try { return serialize(parse(t)); } catch (e) { return t; }
  }
  const checkExpr = (b) => '1d20' + (b === 0 ? '' : (b > 0 ? '+' : '-') + Math.abs(b));

  function applyModes(terms, mode, crit) {
    return terms.map((t) => {
      if (t.type !== 'dice') return Object.assign({}, t);
      const n = Object.assign({}, t);
      if (mode !== 'normal' && n.sides === 20 && n.count === 1 && !n.keep) {
        n.count = 2;
        n.keep = { kind: mode === 'adv' ? 'kh' : 'kl', n: 1 };
        n.mode = mode;
      } else if (crit && !n.keep && n.sides !== 20) {
        n.count *= 2;
        n.crit = true;
      }
      return n;
    });
  }

  function rollTerms(terms) {
    const groups = terms.map((t) => {
      if (t.type === 'flat') return { type: 'flat', sign: t.sign, value: t.value, subtotal: t.sign * t.value };
      const rolls = Array.from({ length: t.count }, () => ({ v: rng(t.sides), kept: true }));
      if (t.keep) {
        const order = rolls.map((_, i) => i).sort((a, b) => rolls[a].v - rolls[b].v || a - b);
        const { kind, n } = t.keep;
        let drop = [];
        if (kind === 'kh') drop = order.slice(0, t.count - n);
        else if (kind === 'kl') drop = order.slice(n);
        else if (kind === 'dh') drop = order.slice(t.count - n);
        else if (kind === 'dl') drop = order.slice(0, n);
        drop.forEach((i) => { rolls[i].kept = false; });
      }
      const sum = rolls.reduce((a, r) => a + (r.kept ? r.v : 0), 0);
      return { type: 'dice', sign: t.sign, sides: t.sides, rolls, subtotal: t.sign * sum };
    });
    return { groups, total: groups.reduce((a, g) => a + g.subtotal, 0) };
  }

  function bounds(terms) {
    let lo = 0, hi = 0;
    for (const t of terms) {
      if (t.type === 'flat') { lo += t.sign * t.value; hi += t.sign * t.value; continue; }
      let k = t.count;
      if (t.keep) k = t.keep.kind[0] === 'k' ? t.keep.n : t.count - t.keep.n;
      const mn = k, mx = k * t.sides;
      if (t.sign > 0) { lo += mn; hi += mx; } else { lo -= mx; hi -= mn; }
    }
    return [lo, hi];
  }

  function natural(groups) {
    const kept = [];
    groups.forEach((g) => {
      if (g.type === 'dice' && g.sides === 20) g.rolls.forEach((r) => { if (r.kept) kept.push(r.v); });
    });
    if (kept.length !== 1) return null;
    return kept[0] === 20 ? 'nat20' : kept[0] === 1 ? 'nat1' : null;
  }

  function currentMode() {
    const m = document.querySelector('input[name="mode"]:checked');
    return m ? m.value : 'normal';
  }

  // opts: { mode, crit, title }
  function makeRoll(exprText, opts) {
    const terms = parse(exprText);
    const mode = opts.mode || 'normal';
    const eff = applyModes(terms, mode, !!opts.crit);
    const out = rollTerms(eff);
    let label = (opts.title ? opts.title + ' · ' : '') + pretty(serialize(terms));
    const advUsed = eff.some((t) => t.mode);
    const critUsed = eff.some((t) => t.crit);
    if (advUsed) label += mode === 'adv' ? ' · vantaggio' : ' · svantaggio';
    if (critUsed) label += ' · critico';
    return {
      res: {
        kind: 'roll', expr: serialize(terms), label, total: out.total,
        groups: out.groups, nat: natural(out.groups), time: Date.now()
      },
      range: bounds(eff),
      critUsed
    };
  }

  function rollStats() {
    const sets = Array.from({ length: 6 }, () => {
      const r = rollTerms([{ type: 'dice', sign: 1, count: 4, sides: 6, keep: { kind: 'kh', n: 3 } }]);
      return { value: r.total, rolls: r.groups[0].rolls };
    });
    sets.sort((a, b) => b.value - a.value);
    return {
      kind: 'stats', expr: '', label: 'Statistiche · 4d6, tieni i 3 più alti, ×6',
      total: sets.reduce((a, s) => a + s.value, 0), sets, nat: null, time: Date.now()
    };
  }

  /* =====================================================================
     Risultato, storico, tiri rapidi
     ===================================================================== */
  let current = null;
  let shuffleTimer = null;
  const abilityMod = (v) => fmtSigned(Math.floor((v - 10) / 2));

  function renderResult(res, opts) {
    opts = opts || {};
    current = res;
    els.resLabel.textContent = (opts.prefix || '') + res.label;
    els.resBreak.textContent = '';
    els.resBanner.hidden = true;
    els.resBanner.className = 'banner';
    els.result.classList.remove('is-nat20', 'is-nat1');
    els.resCaption.textContent = '';

    if (res.kind === 'stats') {
      els.resCaption.textContent = 'somma dei sei punteggi';
      const grid = el('div', 'stats');
      res.sets.forEach((s) => {
        const rolls = el('span', 'rolls');
        s.rolls.forEach((r, i) => {
          if (i) rolls.appendChild(document.createTextNode(' '));
          rolls.appendChild(el(r.kept ? 'span' : 's', '', String(r.v)));
        });
        grid.appendChild(h('div', { class: 'stat' }, h('b', null, String(s.value)), el('span', 'mod', abilityMod(s.value)), rolls));
      });
      els.resBreak.appendChild(grid);
    } else {
      let idx = 0;
      res.groups.forEach((g, gi) => {
        if (g.type === 'flat') {
          els.resBreak.appendChild(el('span', 'flat', (g.sign < 0 ? '−' : (gi ? '+' : '')) + g.value));
          return;
        }
        const wrap = el('div', 'group');
        wrap.appendChild(el('span', 'group-label', (g.sign < 0 ? '−' : '') + 'd' + g.sides));
        g.rolls.forEach((r) => {
          let cls = 'die';
          if (!r.kept) cls += ' dropped';
          else if (r.v === g.sides) cls += ' max';
          else if (r.v === 1) cls += ' min';
          const d = el('span', cls, String(r.v));
          d.style.setProperty('--i', String(Math.min(idx++, 20)));
          if (!r.kept) d.setAttribute('aria-label', r.v + ' scartato');
          wrap.appendChild(d);
        });
        if (g.rolls.length > 1) wrap.appendChild(el('span', 'sub-total', '= ' + Math.abs(g.subtotal)));
        els.resBreak.appendChild(wrap);
      });
    }

    const finish = () => {
      els.resTotal.textContent = String(res.total);
      els.resTotal.classList.remove('rolling');
      if (res.nat) {
        els.result.classList.add('is-' + res.nat);
        els.resBanner.textContent = res.nat === 'nat20' ? '20 naturale' : '1 naturale';
        els.resBanner.classList.add(res.nat);
        els.resBanner.hidden = false;
      }
    };

    clearInterval(shuffleTimer);
    const range = opts.range;
    if (!opts.animate || reducedMotion.matches || !range || range[1] <= range[0]) { finish(); return; }
    const start = performance.now();
    els.resTotal.classList.add('rolling');
    shuffleTimer = setInterval(() => {
      if (performance.now() - start > 380) { clearInterval(shuffleTimer); finish(); return; }
      els.resTotal.textContent = String(range[0] + Math.floor(Math.random() * (range[1] - range[0] + 1)));
    }, 45);
  }

  function plainDetail(res) {
    if (res.kind === 'stats') return res.sets.map((s) => s.value).join(', ');
    return res.groups.map((g, i) => {
      const sign = g.sign < 0 ? '− ' : (i ? '+ ' : '');
      if (g.type === 'flat') return sign + g.value;
      return sign + 'd' + g.sides + ' [' + g.rolls.map((r) => (r.kept ? r.v : '(' + r.v + ')')).join(', ') + ']';
    }).join(' ');
  }

  let history = store.get(KEY_HIST, []);
  if (!Array.isArray(history)) history = [];
  history = history.filter((x) => x && (x.kind === 'roll' || x.kind === 'stats') && typeof x.total === 'number');
  const MAX_HIST = 40;

  function pushHistory(res) {
    history.unshift(res);
    if (history.length > MAX_HIST) history.length = MAX_HIST;
    store.set(KEY_HIST, history);
    renderHistory();
  }

  function renderHistory() {
    els.hist.textContent = '';
    if (!history.length) {
      els.hist.appendChild(el('li', 'empty', 'Nessun tiro ancora. I tuoi tiri compaiono qui.'));
      els.clearHist.hidden = true;
      return;
    }
    els.clearHist.hidden = false;
    history.forEach((item) => {
      const time = new Date(item.time).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
      const b = h('button', {
        class: 'hist-item' + (item.nat ? ' ' + item.nat : ''), type: 'button',
        'aria-label': item.label + ', risultato ' + item.total + '. Tocca per mostrarlo e ricaricarlo.'
      }, el('span', 'hist-label', item.label), el('span', 'hist-detail', time + ' · ' + plainDetail(item)), el('span', 'hist-total', String(item.total)));
      b.addEventListener('click', () => {
        renderResult(item, {});
        if (item.expr) { els.expr.value = item.expr; freshPool = false; updatePoolUI(); }
        window.scrollTo({ top: 0, behavior: reducedMotion.matches ? 'auto' : 'smooth' });
      });
      els.hist.appendChild(h('li', null, b));
    });
  }

  // Registra un tiro: storico, risultato in alto, eventuale riquadro in basso.
  function commitRoll(out, opts) {
    opts = opts || {};
    if (out.critUsed) els.crit.checked = false;
    pushHistory(out.res);
    renderResult(out.res, { animate: true, range: out.range });
    if (opts.toast) showToast(out.res, opts.note);
    haptic();
  }

  const DEFAULT_FAVS = ['1d20', '1d20+5', '2d6', '1d8+3', '8d6', '1d100'];
  let favs = store.get(KEY_FAVS, DEFAULT_FAVS);
  if (!Array.isArray(favs)) favs = DEFAULT_FAVS.slice();

  function renderFavs() {
    els.favs.textContent = '';
    els.favs.appendChild(h('div', { class: 'chip special' },
      h('button', {
        type: 'button', 'aria-label': 'Tira le statistiche: 4d6 tenendo i 3 più alti, sei volte',
        onclick: () => {
          const res = rollStats();
          pushHistory(res);
          renderResult(res, { animate: true, range: [18, 108] });
          haptic();
        }
      }, 'Statistiche 4d6 ×6')));
    favs.forEach((f, i) => {
      els.favs.appendChild(h('div', { class: 'chip' },
        h('button', { type: 'button', 'aria-label': 'Tira ' + pretty(f), onclick: () => { els.expr.value = f; updatePoolUI(); doRoll(); } }, pretty(f)),
        h('button', {
          class: 'chip-x', type: 'button', 'aria-label': 'Rimuovi ' + pretty(f) + ' dai tiri rapidi',
          onclick: () => { favs.splice(i, 1); store.set(KEY_FAVS, favs); renderFavs(); }
        }, '×')));
    });
  }

  function flashButton(btn, text) {
    const orig = btn.dataset.orig || btn.textContent;
    btn.dataset.orig = orig;
    btn.textContent = text;
    clearTimeout(btn._t);
    btn._t = setTimeout(() => { btn.textContent = orig; }, 1300);
  }

  /* =====================================================================
     Pannello Dadi
     ===================================================================== */
  const DICE = [4, 6, 8, 10, 12, 20, 100];
  const SHAPES = {
    4: '<polygon points="20,4 37,34 3,34"/><path class="inner" d="M20 4 L20 25 M3 34 L20 25 L37 34"/>',
    6: '<rect x="6" y="6" width="28" height="28" rx="4"/>',
    8: '<polygon points="20,2 37,20 20,38 3,20"/><path class="inner" d="M3 20 L37 20"/>',
    10: '<polygon points="20,2 37,16 20,38 3,16"/><path class="inner" d="M3 16 L20 22 L37 16 M20 22 L20 38"/>',
    12: '<polygon points="20,2 38,15 31,37 9,37 2,15"/><polygon class="inner" points="20,11 29,18 26,29 14,29 11,18"/>',
    20: '<polygon points="20,2 36,11 36,29 20,38 4,29 4,11"/><polygon class="inner" points="20,10 30,27 10,27"/>',
    100: '<polygon points="20,2 37,16 20,38 3,16"/><path class="inner" d="M3 16 L20 22 L37 16 M20 22 L20 38"/><path class="inner" d="M14 9 L26 9"/>'
  };
  let freshPool = false; // dopo un tiro, il prossimo dado toccato inizia un tiro nuovo

  function safeParse() {
    if (!els.expr.value.trim()) return [];
    try { return parse(els.expr.value); } catch (e) { return null; }
  }

  function updatePoolUI() {
    const terms = safeParse();
    const counts = {};
    let mod = 0;
    if (terms) terms.forEach((t) => {
      if (t.type === 'dice' && t.sign > 0) counts[t.sides] = (counts[t.sides] || 0) + t.count;
      else if (t.type === 'flat') mod += t.sign * t.value;
    });
    els.dice.querySelectorAll('.die-btn[data-sides]').forEach((b) => {
      const c = counts[b.dataset.sides];
      b.querySelector('.count').textContent = c ? '×' + c : '';
    });
    els.modVal.textContent = terms ? fmtSigned(mod) : '—';
  }

  const showError = (msg) => { els.err.textContent = msg; };

  function addDie(sides) {
    const terms = freshPool ? [] : (safeParse() || []);
    freshPool = false;
    const t = terms.find((x) => x.type === 'dice' && x.sides === sides && x.sign > 0 && !x.keep);
    if (t) t.count = Math.min(100, t.count + 1);
    else {
      const nt = { type: 'dice', sign: 1, count: 1, sides, keep: null };
      const idx = terms.findIndex((x) => x.type === 'flat');
      if (idx < 0) terms.push(nt); else terms.splice(idx, 0, nt);
    }
    els.expr.value = serialize(terms);
    showError('');
    updatePoolUI();
    haptic();
  }

  function adjustMod(delta) {
    freshPool = false;
    const parsed = safeParse();
    if (!parsed) { showError('Correggi il tiro prima di cambiare il modificatore.'); return; }
    let sum = 0;
    const terms = parsed.filter((t) => {
      if (t.type === 'flat') { sum += t.sign * t.value; return false; }
      return true;
    });
    const nv = sum + delta;
    if (nv !== 0) terms.push({ type: 'flat', sign: nv < 0 ? -1 : 1, value: Math.abs(nv) });
    els.expr.value = serialize(terms);
    showError('');
    updatePoolUI();
  }

  function doRoll() {
    let out;
    try {
      out = makeRoll(els.expr.value, { mode: currentMode(), crit: els.crit.checked });
    } catch (e) {
      if (e instanceof ParseError) { showError(e.message); return; }
      throw e;
    }
    showError('');
    els.expr.value = out.res.expr;
    updatePoolUI();
    freshPool = true;
    commitRoll(out, {});
  }

  function buildDicePanel() {
    DICE.forEach((s) => {
      const b = h('button', { class: 'die-btn', type: 'button', 'data-sides': s, 'aria-label': 'Aggiungi un d' + s });
      b.innerHTML = '<svg viewBox="0 0 40 40" aria-hidden="true">' + SHAPES[s] + '</svg><span>d' + s + '</span><span class="count"></span>';
      b.addEventListener('click', () => addDie(s));
      els.dice.appendChild(b);
    });
    const clr = h('button', { class: 'die-btn clear', type: 'button', 'aria-label': 'Azzera il tiro' });
    clr.innerHTML = '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M12 12 L28 28 M28 12 L12 28"/></svg><span>Azzera</span>';
    clr.addEventListener('click', () => { els.expr.value = ''; showError(''); updatePoolUI(); });
    els.dice.appendChild(clr);

    els.form.addEventListener('submit', (e) => { e.preventDefault(); els.expr.blur(); doRoll(); });
    els.expr.addEventListener('input', () => { freshPool = false; showError(''); updatePoolUI(); });
    els.modMinus.addEventListener('click', () => adjustMod(-1));
    els.modPlus.addEventListener('click', () => adjustMod(1));

    els.saveFav.addEventListener('click', () => {
      let terms;
      try { terms = parse(els.expr.value); } catch (e) {
        if (e instanceof ParseError) { showError(e.message); return; }
        throw e;
      }
      const s = serialize(terms);
      if (favs.includes(s)) { flashButton(els.saveFav, 'Già salvato'); return; }
      favs.push(s);
      if (favs.length > 16) favs.shift();
      store.set(KEY_FAVS, favs);
      renderFavs();
      flashButton(els.saveFav, 'Salvato');
    });

    els.clearHist.addEventListener('click', () => {
      history = [];
      store.set(KEY_HIST, history);
      renderHistory();
    });

    els.copyBtn.addEventListener('click', () => {
      if (!current) return;
      const text = current.label + ' → ' + current.total + '  ' + plainDetail(current);
      try {
        navigator.clipboard.writeText(text).then(
          () => flashButton(els.copyBtn, 'Copiato'),
          () => flashButton(els.copyBtn, 'Non riuscito')
        );
      } catch (e) {
        flashButton(els.copyBtn, 'Non riuscito');
      }
    });
  }

  /* =====================================================================
     Riquadro esito in basso (quando il risultato in alto non si vede)
     ===================================================================== */
  let toastTimer = null;
  function resultCardVisible() {
    const r = els.result.getBoundingClientRect();
    return r.bottom > 90 && r.top < window.innerHeight - 90;
  }
  function hideToast() {
    els.toast.hidden = true;
    clearTimeout(toastTimer);
  }
  function showToast(res, note) {
    if (!note && resultCardVisible()) { hideToast(); return; }
    els.tLabel.textContent = res.label;
    els.tTotal.textContent = String(res.total);
    els.tDetail.textContent = plainDetail(res);
    els.tNote.textContent = note || '';
    els.toast.className = 'toast' + (res.nat ? ' ' + res.nat : '');
    els.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, note ? 9000 : 6000);
  }
  function showToastText(title, text) {
    els.tLabel.textContent = title;
    els.tTotal.textContent = '';
    els.tDetail.textContent = text;
    els.tNote.textContent = '';
    els.toast.className = 'toast';
    els.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, 6000);
  }
  els.toast.addEventListener('click', hideToast);

  /* =====================================================================
     Scheda personaggio: modello dati e regole 5e
     ===================================================================== */
  const ABILITIES = [
    { k: 'str', short: 'FOR', name: 'Forza', en: 'Strength' },
    { k: 'dex', short: 'DES', name: 'Destrezza', en: 'Dexterity' },
    { k: 'con', short: 'COS', name: 'Costituzione', en: 'Constitution' },
    { k: 'int', short: 'INT', name: 'Intelligenza', en: 'Intelligence' },
    { k: 'wis', short: 'SAG', name: 'Saggezza', en: 'Wisdom' },
    { k: 'cha', short: 'CAR', name: 'Carisma', en: 'Charisma' }
  ];
  const AB = Object.fromEntries(ABILITIES.map((a) => [a.k, a]));
  const SKILLS = [
    { k: 'acrobatics', name: 'Acrobazia', en: 'Acrobatics', ab: 'dex' },
    { k: 'animal_handling', name: 'Addestrare Animali', en: 'Animal Handling', ab: 'wis' },
    { k: 'arcana', name: 'Arcano', en: 'Arcana', ab: 'int' },
    { k: 'athletics', name: 'Atletica', en: 'Athletics', ab: 'str' },
    { k: 'deception', name: 'Inganno', en: 'Deception', ab: 'cha' },
    { k: 'history', name: 'Storia', en: 'History', ab: 'int' },
    { k: 'insight', name: 'Intuizione', en: 'Insight', ab: 'wis' },
    { k: 'intimidation', name: 'Intimidire', en: 'Intimidation', ab: 'cha' },
    { k: 'investigation', name: 'Indagare', en: 'Investigation', ab: 'int' },
    { k: 'medicine', name: 'Medicina', en: 'Medicine', ab: 'wis' },
    { k: 'nature', name: 'Natura', en: 'Nature', ab: 'int' },
    { k: 'perception', name: 'Percezione', en: 'Perception', ab: 'wis' },
    { k: 'performance', name: 'Intrattenere', en: 'Performance', ab: 'cha' },
    { k: 'persuasion', name: 'Persuasione', en: 'Persuasion', ab: 'cha' },
    { k: 'religion', name: 'Religione', en: 'Religion', ab: 'int' },
    { k: 'sleight_of_hand', name: 'Rapidità di Mano', en: 'Sleight of Hand', ab: 'dex' },
    { k: 'stealth', name: 'Furtività', en: 'Stealth', ab: 'dex' },
    { k: 'survival', name: 'Sopravvivenza', en: 'Survival', ab: 'wis' }
  ];
  const SK = Object.fromEntries(SKILLS.map((s) => [s.k, s]));
  const SKILLS_SORTED = SKILLS.slice().sort((a, b) => a.name.localeCompare(b.name, 'it'));
  const MULT = { none: 0, half: 0.5, prof: 1, expert: 2 };
  const PROF_OPTIONS = [['none', 'Nessuna'], ['half', 'Metà (tuttofare)'], ['prof', 'Competente'], ['expert', 'Maestria']];
  const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

  const abMod = (score) => Math.floor((score - 10) / 2);
  const autoPb = (level) => 2 + Math.floor((clamp(level, 1, 20) - 1) / 4);
  const pbOf = (c) => (c.pb !== null ? c.pb : autoPb(c.level));
  const autoSave = (c, k) => abMod(c.scores[k]) + (c.saves[k].prof ? pbOf(c) : 0);
  const saveBonus = (c, k) => (c.saves[k].override !== null ? c.saves[k].override : autoSave(c, k));
  const autoSkill = (c, sk) => abMod(c.scores[sk.ab]) + Math.floor(pbOf(c) * MULT[c.skills[sk.k].prof]);
  const skillBonus = (c, sk) => (c.skills[sk.k].override !== null ? c.skills[sk.k].override : autoSkill(c, sk));
  const autoInit = (c) => abMod(c.scores.dex);
  const initBonus = (c) => (c.initiative !== null ? c.initiative : autoInit(c));
  const spellAttack = (c) => (c.spellAbility ? pbOf(c) + abMod(c.scores[c.spellAbility]) : null);

  function blankChar() {
    const c = {
      id: uid(), name: '', classLevel: '', level: 1, race: '', pb: null,
      scores: {}, saves: {}, skills: {},
      initiative: null, ac: null, hpMax: null, speed: '', spellAbility: null,
      attacks: [], notes: ''
    };
    ABILITIES.forEach((a) => { c.scores[a.k] = 10; c.saves[a.k] = { prof: false, override: null }; });
    SKILLS.forEach((s) => { c.skills[s.k] = { prof: 'none', override: null }; });
    return c;
  }

  // Ripulisce un personaggio arrivato da storage, modulo o JSON incollato.
  function normalizeChar(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const c = blankChar();
    if (typeof raw.id === 'string' && raw.id) c.id = raw.id.slice(0, 40);
    c.name = str(raw.name, 80);
    c.classLevel = str(raw.classLevel, 80);
    c.race = str(raw.race, 60);
    c.level = rangeInt(raw.level, 1, 20) || 1;
    c.pb = rangeInt(raw.pb, 0, 10);
    ABILITIES.forEach((a) => {
      c.scores[a.k] = rangeInt(raw.scores && raw.scores[a.k], 1, 30) || 10;
      const s = (raw.saves && raw.saves[a.k]) || {};
      c.saves[a.k] = { prof: s.prof === true, override: rangeInt(s.override, -20, 40) };
    });
    SKILLS.forEach((sk) => {
      const s = (raw.skills && raw.skills[sk.k]) || {};
      c.skills[sk.k] = { prof: hasOwn(MULT, s.prof) ? s.prof : 'none', override: rangeInt(s.override, -20, 40) };
    });
    c.initiative = rangeInt(raw.initiative, -20, 40);
    c.ac = rangeInt(raw.ac, 1, 40);
    c.hpMax = rangeInt(raw.hpMax, 1, 9999);
    c.speed = str(raw.speed, 30);
    c.spellAbility = ['int', 'wis', 'cha'].includes(raw.spellAbility) ? raw.spellAbility : null;
    c.attacks = (Array.isArray(raw.attacks) ? raw.attacks : []).slice(0, 20).map((a) => (a && typeof a === 'object' ? {
      id: typeof a.id === 'string' && a.id ? a.id.slice(0, 40) : uid(),
      name: str(a.name, 60), toHit: rangeInt(a.toHit, -20, 40), damage: cleanExpr(a.damage), dmgType: str(a.dmgType, 40)
    } : null)).filter(Boolean);
    c.notes = typeof raw.notes === 'string' ? raw.notes.slice(0, 2000) : '';
    return c;
  }

  function exampleChar() {
    const c = blankChar();
    Object.assign(c, {
      name: 'Kael (esempio)', classLevel: 'Ladro 5', level: 5, race: 'Halfling', ac: 15, hpMax: 38, speed: '7,5 m',
      notes: 'Personaggio di esempio: modificalo o eliminalo. Attacco furtivo: tira i 3d6 extra una volta per turno.'
    });
    Object.assign(c.scores, { str: 8, dex: 18, con: 14, int: 12, wis: 13, cha: 10 });
    c.saves.dex.prof = true;
    c.saves.int.prof = true;
    ['acrobatics', 'perception', 'investigation', 'deception'].forEach((k) => { c.skills[k].prof = 'prof'; });
    ['stealth', 'sleight_of_hand'].forEach((k) => { c.skills[k].prof = 'expert'; });
    c.attacks = [
      { id: uid(), name: 'Spada corta', toHit: 7, damage: '1d6+4', dmgType: 'perforanti' },
      { id: uid(), name: 'Arco corto', toHit: 7, damage: '1d6+4', dmgType: 'perforanti, gittata 24/96 m' },
      { id: uid(), name: 'Attacco furtivo', toHit: null, damage: '3d6', dmgType: 'si somma ai danni dell\'arma' }
    ];
    return c;
  }

  let chars = (() => {
    const d = store.get(KEY_CHARS, null);
    if (d && Array.isArray(d.list)) return { active: typeof d.active === 'string' ? d.active : null, list: d.list.map(normalizeChar).filter(Boolean) };
    return { active: null, list: [] };
  })();
  if (!chars.list.length && !store.get(KEY_EXAMPLE, false)) {
    const ex = exampleChar();
    chars = { active: ex.id, list: [ex] };
    store.set(KEY_EXAMPLE, true);
  }
  const saveChars = () => store.set(KEY_CHARS, chars);
  const activeChar = () => chars.list.find((c) => c.id === chars.active) || chars.list[0] || null;

  /* =====================================================================
     Scheda: tiri
     ===================================================================== */
  function sheetRoll(expr, title, kind) {
    const c = activeChar();
    let out;
    try {
      out = makeRoll(expr, {
        mode: currentMode(),
        crit: kind === 'damage' && els.crit.checked,
        title: c && c.name ? title + ' · ' + c.name : title
      });
    } catch (e) {
      if (e instanceof ParseError) { showToastText('Tiro non valido', e.message); return; }
      throw e;
    }
    const note = kind === 'attack' && out.res.nat === 'nat20'
      ? 'Colpo critico! «Danni critici» è attivo per il prossimo tiro di danni.' : '';
    commitRoll(out, { toast: true, note });
    if (note) els.crit.checked = true;
  }

  /* =====================================================================
     Scheda: interfaccia
     ===================================================================== */
  let sheetMode = 'view'; // view | new | edit | import | json
  let editDraft = null;
  let editIsNew = false;
  let editNotes = '';
  let editFromPhoto = false;
  let importFiles = [];
  let importBusy = false;
  let importError = '';
  let jsonMessage = '';

  const field = (label, control, extra) => h('label', { class: 'field' + (extra ? ' ' + extra : '') }, h('span', null, label), control);
  const inp = (name, value, attrs) => h('input', Object.assign({ class: 'inp', name, value: value === null || value === undefined ? '' : String(value) }, attrs || {}));
  const select = (name, value, options, attrs) => h('select', Object.assign({ class: 'select', name }, attrs || {}),
    options.map(([v, label]) => h('option', { value: v, selected: String(v) === String(value) }, label)));

  function scrollToSheet() {
    els.tabSheet.scrollIntoView({ block: 'start', behavior: reducedMotion.matches ? 'auto' : 'smooth' });
  }

  function rlButton(level, name, small, bonus, manual, onclick) {
    return h('button', {
      class: 'rl', type: 'button', onclick,
      'aria-label': name + ' ' + fmtBonus(bonus) + (manual ? ', valore scritto a mano' : '')
    },
    h('span', { class: 'nm' }, h('span', { class: 'pip ' + level, 'aria-hidden': 'true' }), h('span', null, name, small ? ' ' : null, small ? h('small', null, small) : null)),
    h('span', { class: 'bn' + (manual ? ' manual' : '') }, fmtBonus(bonus)));
  }

  function renderCharBar(c) {
    return h('div', { class: 'char-bar' },
      h('select', {
        class: 'select', 'aria-label': 'Personaggio',
        onchange: (e) => { chars.active = e.target.value; saveChars(); renderSheet(); }
      }, chars.list.map((x) => h('option', { value: x.id, selected: x.id === c.id }, x.name || 'Senza nome'))),
      h('button', { class: 'btn small', type: 'button', onclick: () => { sheetMode = 'new'; renderSheet(); } }, 'Nuovo'));
  }

  function renderNewChooser(isEmpty) {
    return h('div', { class: 'card empty-state' },
      h('h2', { class: 'sec-title' }, isEmpty ? 'Nessun personaggio' : 'Nuovo personaggio'),
      h('p', { class: 'muted' }, 'Inserisci una scheda per tirare prove, tiri salvezza e attacchi con i bonus già calcolati.'),
      h('button', { class: 'btn primary', type: 'button', onclick: () => { importError = ''; sheetMode = 'import'; renderSheet(); } }, 'Da foto della scheda'),
      h('button', { class: 'btn', type: 'button', onclick: () => openEdit(blankChar(), '', false) }, 'Compila a mano'),
      h('button', { class: 'btn', type: 'button', onclick: () => { jsonMessage = ''; sheetMode = 'json'; renderSheet(); } }, 'Incolla JSON'),
      isEmpty ? null : h('button', { class: 'btn danger', type: 'button', onclick: () => { sheetMode = 'view'; renderSheet(); } }, 'Annulla'));
  }

  function renderView(c) {
    const frag = document.createDocumentFragment();
    const pb = pbOf(c);
    const facts = [];
    if (c.ac !== null) facts.push(['CA', c.ac]);
    if (c.hpMax !== null) facts.push(['PF', c.hpMax]);
    if (c.speed) facts.push(['Velocità', c.speed]);
    facts.push(['Competenza', fmtBonus(pb)]);
    facts.push(['Percezione passiva', 10 + skillBonus(c, SK.perception)]);
    if (c.spellAbility) facts.push(['CD incantesimi', 8 + spellAttack(c)]);
    const sub = [c.classLevel || 'Livello ' + c.level, c.race].filter(Boolean).join(' · ');
    const ini = initBonus(c);

    frag.appendChild(h('div', { class: 'card' },
      h('h2', { class: 'char-name' }, c.name || 'Senza nome'),
      h('p', { class: 'char-sub' }, sub),
      h('div', { class: 'facts' }, facts.map(([k, v]) => h('span', { class: 'fact' }, k + ' ', h('b', null, String(v))))),
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn primary', type: 'button', onclick: () => sheetRoll(checkExpr(ini), 'Iniziativa', 'check') },
          'Iniziativa ', h('span', { class: 'num' }, fmtBonus(ini))),
        h('button', { class: 'btn', type: 'button', onclick: () => openEdit(c, '', false) }, 'Modifica'))));

    frag.appendChild(h('div', { class: 'card' },
      h('h3', { class: 'sec-title' }, 'Prove di caratteristica'),
      h('div', { class: 'abil-grid' }, ABILITIES.map((a) => {
        const m = abMod(c.scores[a.k]);
        return h('button', {
          class: 'abil', type: 'button', 'aria-label': 'Prova di ' + a.name + ' ' + fmtBonus(m),
          onclick: () => sheetRoll(checkExpr(m), 'Prova di ' + a.name, 'check')
        }, h('span', { class: 'ab-short' }, a.short), h('span', { class: 'ab-mod' }, fmtBonus(m)), h('span', { class: 'ab-score' }, String(c.scores[a.k])));
      }))));

    frag.appendChild(h('div', { class: 'card' },
      h('h3', { class: 'sec-title' }, 'Tiri salvezza'),
      h('div', { class: 'roll-list' }, ABILITIES.map((a) => {
        const b = saveBonus(c, a.k);
        return rlButton(c.saves[a.k].prof ? 'prof' : 'none', a.name, null, b, c.saves[a.k].override !== null,
          () => sheetRoll(checkExpr(b), 'Salvezza su ' + a.name, 'check'));
      }))));

    frag.appendChild(h('div', { class: 'card' },
      h('h3', { class: 'sec-title' }, 'Abilità'),
      h('div', { class: 'roll-list' }, SKILLS_SORTED.map((sk) => {
        const b = skillBonus(c, sk);
        return rlButton(c.skills[sk.k].prof, sk.name, AB[sk.ab].short.charAt(0) + AB[sk.ab].short.slice(1).toLowerCase(), b,
          c.skills[sk.k].override !== null, () => sheetRoll(checkExpr(b), sk.name, 'check'));
      })),
      h('div', { class: 'legend', 'aria-hidden': 'true' },
        h('span', null, h('span', { class: 'pip prof' }), 'competente'),
        h('span', null, h('span', { class: 'pip expert' }), 'maestria'),
        h('span', null, h('span', { class: 'pip half' }), 'metà'),
        h('span', null, 'bonus in oro = scritto a mano'))));

    const atk = h('div', { class: 'card' }, h('h3', { class: 'sec-title' }, 'Attacchi'));
    const rows = c.attacks.map((a) => {
      const nm = a.name || 'Attacco';
      const dmgOk = !!a.damage && isValidExpr(a.damage);
      return h('div', { class: 'atk' },
        h('div', { class: 'nm' }, h('b', null, nm), a.dmgType ? h('small', null, a.dmgType) : null),
        h('button', {
          class: 'hit', type: 'button', disabled: a.toHit === null, 'aria-label': 'Tiro per colpire con ' + nm,
          onclick: () => sheetRoll(checkExpr(a.toHit), nm + ' · colpire', 'attack')
        }, a.toHit === null ? '—' : fmtBonus(a.toHit)),
        h('button', {
          type: 'button', disabled: !dmgOk, 'aria-label': 'Danni di ' + nm,
          onclick: () => sheetRoll(a.damage, nm + ' · danni', 'damage')
        }, dmgOk ? a.damage : '—'));
    });
    if (c.spellAbility) {
      const sa = spellAttack(c);
      rows.push(h('div', { class: 'atk' },
        h('div', { class: 'nm' }, h('b', null, 'Attacco con incantesimo'), h('small', null, 'CD ' + (8 + sa) + ' · ' + AB[c.spellAbility].name)),
        h('button', { class: 'hit', type: 'button', 'aria-label': 'Tiro per colpire con incantesimo', onclick: () => sheetRoll(checkExpr(sa), 'Incantesimo · colpire', 'attack') }, fmtBonus(sa)),
        h('button', { type: 'button', disabled: true, 'aria-label': 'Danni: tirali dal pannello Dadi' }, '—')));
    }
    if (rows.length) rows.forEach((r) => atk.appendChild(r));
    else atk.appendChild(h('p', { class: 'muted' }, 'Nessun attacco. Aggiungili con Modifica.'));
    frag.appendChild(atk);

    if (c.notes) frag.appendChild(h('div', { class: 'card' }, h('h3', { class: 'sec-title' }, 'Note'), h('p', { class: 'muted', style: 'white-space:pre-wrap' }, c.notes)));

    const del = h('button', { class: 'btn danger', type: 'button' }, 'Elimina personaggio');
    del.addEventListener('click', () => {
      if (del.dataset.armed) {
        chars.list = chars.list.filter((x) => x.id !== c.id);
        chars.active = chars.list.length ? chars.list[0].id : null;
        saveChars();
        renderSheet();
        return;
      }
      del.dataset.armed = '1';
      del.textContent = 'Tocca di nuovo per eliminare';
      setTimeout(() => { if (del.isConnected) { delete del.dataset.armed; del.textContent = 'Elimina personaggio'; } }, 4000);
    });
    frag.appendChild(h('div', { class: 'btn-row' },
      h('button', { class: 'btn', type: 'button', onclick: () => { jsonMessage = ''; sheetMode = 'json'; renderSheet(); } }, 'Esporta / importa JSON'),
      del));
    return frag;
  }

  /* ---------- Modifica ---------- */
  function openEdit(c, notes, fromPhoto) {
    editDraft = JSON.parse(JSON.stringify(c));
    editIsNew = !chars.list.some((x) => x.id === c.id);
    editNotes = notes || '';
    editFromPhoto = !!fromPhoto;
    sheetMode = 'edit';
    renderSheet();
    scrollToSheet();
  }

  function atkEditBlock(a) {
    const blk = h('div', { class: 'atk-edit', 'data-id': a.id });
    blk.append(
      field('Nome', h('input', { class: 'inp', 'data-f': 'name', value: a.name, maxlength: 60, placeholder: 'es. Spada lunga' }), 'wide'),
      field('Per colpire', h('input', { class: 'inp', 'data-f': 'toHit', type: 'number', value: a.toHit === null ? '' : a.toHit, placeholder: 'es. 5' })),
      field('Danni', h('input', { class: 'inp', 'data-f': 'damage', value: a.damage, placeholder: '1d8+3', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false' })),
      field('Tipo di danno / note', h('input', { class: 'inp', 'data-f': 'dmgType', value: a.dmgType, maxlength: 40, placeholder: 'es. taglienti' }), 'wide'),
      h('button', { class: 'btn danger small wide', type: 'button', onclick: () => blk.remove() }, 'Rimuovi attacco'));
    return blk;
  }

  function readEditForm(form) {
    const f = (n) => { const e = form.elements.namedItem(n); return e ? e.value : ''; };
    const raw = {
      id: editDraft.id, name: f('name'), classLevel: f('classLevel'), race: f('race'),
      level: f('level'), pb: f('pb'), initiative: f('initiative'), ac: f('ac'), hpMax: f('hpMax'), speed: f('speed'),
      spellAbility: f('spellAbility') || null, notes: f('notes'),
      scores: {}, saves: {}, skills: {}, attacks: []
    };
    ABILITIES.forEach((a) => {
      raw.scores[a.k] = f('score.' + a.k);
      raw.saves[a.k] = { prof: f('saveProf.' + a.k) === 'prof', override: f('saveOv.' + a.k) };
    });
    SKILLS.forEach((s) => { raw.skills[s.k] = { prof: f('skillProf.' + s.k), override: f('skillOv.' + s.k) }; });
    const errors = [];
    form.querySelectorAll('.atk-edit').forEach((blk) => {
      const g = (k) => blk.querySelector('[data-f="' + k + '"]').value;
      const a = { id: blk.getAttribute('data-id'), name: g('name'), toHit: g('toHit'), damage: g('damage'), dmgType: g('dmgType') };
      if (!a.name.trim() && !a.damage.trim() && a.toHit === '') return;
      if (a.damage.trim() && !isValidExpr(a.damage)) errors.push('Danni non validi per «' + (a.name.trim() || 'attacco') + '»: usa la forma 1d8+3.');
      raw.attacks.push(a);
    });
    return { char: normalizeChar(raw), errors };
  }

  // I segnaposto grigi mostrano il valore calcolato: si vede cosa succede lasciando il campo vuoto.
  function updateAutos(form) {
    const c = readEditForm(form).char;
    form.querySelectorAll('[data-auto]').forEach((e) => {
      const key = e.getAttribute('data-auto');
      let v;
      if (key === 'pb') v = autoPb(c.level);
      else if (key === 'init') v = autoInit(c);
      else if (key.startsWith('save.')) v = autoSave(c, key.slice(5));
      else if (key.startsWith('skill.')) v = autoSkill(c, SK[key.slice(6)]);
      e.placeholder = fmtBonus(v);
    });
  }

  function renderEdit() {
    const d = editDraft;
    const errBox = h('p', { class: 'note warn', role: 'alert', hidden: true });
    const form = h('form', { class: 'form', novalidate: true, autocomplete: 'off' });

    form.appendChild(h('h2', { class: 'sec-title' }, editIsNew ? 'Nuovo personaggio' : 'Modifica personaggio'));
    if (editFromPhoto) {
      form.appendChild(h('p', { class: 'note' }, 'Valori letti dalla foto: controllali prima di salvare.', editNotes ? h('br') : null, editNotes ? h('b', null, 'Da verificare: ') : null, editNotes || null));
    }
    form.appendChild(errBox);

    form.appendChild(h('div', { class: 'card' },
      h('h3', { class: 'sec-title' }, 'Generale'),
      field('Nome', inp('name', d.name, { maxlength: 80 })),
      h('div', { class: 'grid2' },
        field('Classe e livello', inp('classLevel', d.classLevel, { maxlength: 80, placeholder: 'es. Ladro 5' })),
        field('Razza', inp('race', d.race, { maxlength: 60 }))),
      h('div', { class: 'grid3' },
        field('Livello', inp('level', d.level, { type: 'number', inputmode: 'numeric', min: 1, max: 20 })),
        field('Competenza', inp('pb', d.pb, { type: 'number', 'data-auto': 'pb' })),
        field('Iniziativa', inp('initiative', d.initiative, { type: 'number', 'data-auto': 'init' }))),
      h('div', { class: 'grid3' },
        field('CA', inp('ac', d.ac, { type: 'number', inputmode: 'numeric' })),
        field('PF max', inp('hpMax', d.hpMax, { type: 'number', inputmode: 'numeric' })),
        field('Velocità', inp('speed', d.speed, { maxlength: 30, placeholder: '9 m' }))),
      field('Caratteristica da incantatore', select('spellAbility', d.spellAbility || '', [['', 'Nessuna'], ['int', 'Intelligenza'], ['wis', 'Saggezza'], ['cha', 'Carisma']])),
      h('p', { class: 'muted' }, 'I numeri in grigio sono calcolati in automatico. Scrivi un valore solo se la tua scheda ha bonus extra, per esempio da oggetti magici o talenti.')));

    form.appendChild(h('div', { class: 'card' },
      h('h3', { class: 'sec-title' }, 'Punteggi di caratteristica'),
      h('div', { class: 'grid3' }, ABILITIES.map((a) => field(a.short + ' · ' + a.name, inp('score.' + a.k, d.scores[a.k], { type: 'number', inputmode: 'numeric', min: 1, max: 30 }))))));

    form.appendChild(h('div', { class: 'card' },
      h('h3', { class: 'sec-title' }, 'Tiri salvezza'),
      h('div', { class: 'edit-head', 'aria-hidden': 'true' }, h('span', null, ''), h('span', null, 'Competenza'), h('span', null, 'Totale')),
      ABILITIES.map((a) => h('div', { class: 'edit-row' },
        h('span', { class: 'nm' }, a.name),
        select('saveProf.' + a.k, d.saves[a.k].prof ? 'prof' : 'none', [['none', '—'], ['prof', 'Competente']], { 'aria-label': 'Competenza nel tiro salvezza su ' + a.name }),
        inp('saveOv.' + a.k, d.saves[a.k].override, { type: 'number', 'data-auto': 'save.' + a.k, 'aria-label': 'Totale del tiro salvezza su ' + a.name + ', vuoto per il calcolo automatico' })))));

    form.appendChild(h('div', { class: 'card' },
      h('h3', { class: 'sec-title' }, 'Abilità'),
      h('div', { class: 'edit-head', 'aria-hidden': 'true' }, h('span', null, ''), h('span', null, 'Competenza'), h('span', null, 'Totale')),
      SKILLS_SORTED.map((sk) => h('div', { class: 'edit-row' },
        h('span', { class: 'nm' }, sk.name, ' ', h('small', null, AB[sk.ab].short)),
        select('skillProf.' + sk.k, d.skills[sk.k].prof, PROF_OPTIONS, { 'aria-label': 'Competenza in ' + sk.name }),
        inp('skillOv.' + sk.k, d.skills[sk.k].override, { type: 'number', 'data-auto': 'skill.' + sk.k, 'aria-label': 'Totale di ' + sk.name + ', vuoto per il calcolo automatico' })))));

    const atkList = h('div', { class: 'form' }, d.attacks.map(atkEditBlock));
    form.appendChild(h('div', { class: 'card' },
      h('h3', { class: 'sec-title' }, 'Attacchi'),
      atkList,
      h('button', {
        class: 'btn', type: 'button',
        onclick: () => {
          const blk = atkEditBlock({ id: uid(), name: '', toHit: null, damage: '', dmgType: '' });
          atkList.appendChild(blk);
          blk.querySelector('input').focus();
        }
      }, 'Aggiungi attacco')));

    form.appendChild(h('div', { class: 'card' },
      field('Note', h('textarea', { class: 'inp prose', name: 'notes', maxlength: 2000, rows: 3, text: d.notes }))));

    form.appendChild(h('div', { class: 'form-actions' },
      h('button', { class: 'btn primary', type: 'submit' }, 'Salva'),
      h('button', { class: 'btn', type: 'button', onclick: () => { editDraft = null; sheetMode = 'view'; renderSheet(); scrollToSheet(); } }, 'Annulla')));

    form.addEventListener('input', (e) => {
      if (e.target.name && /^(level|pb|score\.)/.test(e.target.name)) updateAutos(form);
    });
    form.addEventListener('change', (e) => {
      if (e.target.name && /^(saveProf\.|skillProf\.)/.test(e.target.name)) updateAutos(form);
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const { char, errors } = readEditForm(form);
      if (errors.length) {
        errBox.textContent = errors.join(' ');
        errBox.hidden = false;
        errBox.scrollIntoView({ block: 'center' });
        return;
      }
      const idx = chars.list.findIndex((x) => x.id === char.id);
      if (idx >= 0) chars.list[idx] = char; else chars.list.push(char);
      chars.active = char.id;
      saveChars();
      editDraft = null;
      sheetMode = 'view';
      renderSheet();
      scrollToSheet();
    });
    updateAutos(form);
    return form;
  }

  /* =====================================================================
     Importazione da foto: un modello con visione legge la scheda (serve la rete).
     Servizi: Google Gemini (gratis con limiti) oppure Anthropic Claude (più preciso, a pagamento).
     Le chiavi restano solo su questo dispositivo, mai nel codice.
     ===================================================================== */
  const KEY_PROVIDER = 'tiradadi.provider.v1';
  const KEY_GEMINIKEY = 'tiradadi.geminikey.v1';
  const KEY_GEMINIMODEL = 'tiradadi.geminimodel.v1';

  const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';
  const ANTHROPIC_VERSION = '2026-10-21';
  const ANTHROPIC_MODELS = [
    ['claude-sonnet-5-5', 'Sonnet 5.5 · più preciso (consigliato)'],
    ['claude-haiku-5-5', 'Haiku 5.5 · più economico']
  ];
  const DEFAULT_ANTHROPIC_MODEL = ANTHROPIC_MODELS[0][0];

  const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models/';
  const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash'; // piano gratuito, con visione e output JSON

  const PROVIDERS = {
    gemini: {
      label: 'Google Gemini · gratis con limiti giornalieri',
      keyStore: KEY_GEMINIKEY,
      keyPlaceholder: 'AIza…',
      keyUrl: 'https://aistudio.google.com/app/apikey',
      keyUrlText: 'aistudio.google.com',
      keyNote: ' (Get API key). Il piano gratuito ha limiti giornalieri e Google può usare i dati inviati per migliorare i suoi prodotti.',
      maxPages: 4,
      maxEdge: 2048
    },
    anthropic: {
      label: 'Anthropic Claude · più preciso, a pagamento',
      keyStore: KEY_APIKEY,
      keyPlaceholder: 'sk-ant-…',
      keyUrl: 'https://platform.claude.com/',
      keyUrlText: 'platform.claude.com',
      keyNote: ' (sezione API keys). Costo indicativo: qualche centesimo per scheda.',
      maxPages: 4,
      maxEdge: 2576
    }
  };
  const MAX_PAGES = 4;
  const currentProvider = () => { const p = store.get(KEY_PROVIDER, 'gemini'); return hasOwn(PROVIDERS, p) ? p : 'gemini'; };

  // Schema della risposta. Nessun campo "nullable" (Anthropic ne accetta al massimo 16):
  // i numeri mancanti valgono 0 e i bonus sono testi come "+5". Tutti i campi sono
  // obbligatori e senza proprietà extra: lo schema va bene sia per Anthropic sia per Gemini.
  const intD = (d) => ({ type: 'integer', description: d });
  const strD = (d) => ({ type: 'string', description: d });
  function obj(props, description) {
    const o = { type: 'object', properties: props, required: Object.keys(props), additionalProperties: false };
    if (description) o.description = description;
    return o;
  }
  const SHEET_SCHEMA = obj({
    name: strD('Nome del personaggio; "" se assente'),
    class_level: strD('Classe e livello come scritti, es. "Ladro 5" oppure "Guerriero 3 / Mago 2"; "" se assente'),
    level: intD('Livello totale del personaggio; 0 se non leggibile'),
    race: strD('Razza o specie; "" se assente'),
    proficiency_bonus: intD('Bonus di competenza scritto, es. 3; 0 se assente'),
    scores: obj(Object.fromEntries(ABILITIES.map((a) => [a.k,
      intD('Punteggio di ' + a.name + ' / ' + a.en + ' (' + a.short + '): il numero da 1 a 30, NON il modificatore; 0 se illeggibile')]))),
    saves: obj(Object.fromEntries(ABILITIES.map((a) => [a.k, obj({
      proficient: { type: 'boolean', description: 'true se il tiro salvezza è segnato come competente' },
      written_bonus: strD('Totale scritto accanto, con il segno, es. "+5"; "" se assente')
    }, 'Tiro salvezza su ' + a.name + ' / ' + a.en)]))),
    skills: obj(Object.fromEntries(SKILLS.map((s) => [s.k, obj({
      proficiency: { type: 'string', enum: ['none', 'half', 'proficient', 'expertise'], description: 'Segno di competenza accanto all\'abilità' },
      written_bonus: strD('Totale scritto accanto, con il segno, es. "+7"; "" se assente')
    }, s.name + ' / ' + s.en + ' (' + AB[s.ab].short + ')')]))),
    initiative: strD('Bonus di iniziativa scritto, con il segno; "" se assente'),
    armor_class: intD('Classe Armatura; 0 se assente'),
    hp_max: intD('Punti ferita massimi; 0 se assenti'),
    speed: strD('Velocità come scritta, es. "9 m" o "30 ft"; "" se assente'),
    spellcasting_ability: { type: 'string', enum: ['none', 'int', 'wis', 'cha'], description: 'Caratteristica da incantatore indicata sulla scheda' },
    attacks: {
      type: 'array', description: 'Attacchi con armi o incantesimi elencati sulla scheda',
      items: obj({
        name: strD('Nome dell\'arma o dell\'attacco'),
        to_hit: strD('Bonus per colpire con il segno, es. "+7"; "" se assente'),
        damage: strD('Danni in notazione dadi senza spazi, es. "1d8+3"; "" se assenti'),
        damage_type: strD('Tipo di danno, es. "taglienti"; "" se assente')
      })
    },
    reading_notes: strD('Elenco breve, in italiano, dei valori incerti o poco leggibili; "" se tutto è chiaro')
  });

  const PROMPT = [
    'Le immagini sono foto di UNA scheda personaggio di Dungeons & Dragons 5ª edizione (anche su più pagine), stampata o scritta a mano, in italiano o in inglese.',
    'Trascrivila nello schema JSON richiesto seguendo queste regole:',
    '- Riporta solo ciò che è scritto, senza inventare. Numero mancante o illeggibile: 0. Testo mancante: "".',
    '- scores sono i PUNTEGGI di caratteristica (es. 16), non i modificatori (es. +3).',
    '- Per tiri salvezza e abilità: un pallino pieno, una crocetta o un segno accanto alla voce indica competenza; un doppio segno o la dicitura maestria/expertise indica expertise; metà competenza (es. «Factotum», «Jack of all Trades») indica half. written_bonus è il totale scritto accanto alla voce, con il segno.',
    '- Le abilità possono avere il nome italiano o inglese: abbinale usando la descrizione di ogni campo.',
    '- attacks: armi e attacchi dalla sezione Attacchi. damage in notazione dadi senza spazi (es. "1d8+3"); se il modificatore ai danni è scritto a parte, includilo nell\'espressione.',
    '- reading_notes: elenco breve dei valori incerti; "" se tutto è chiaro.',
    'Rispondi solo con il JSON.'
  ].join('\n');

  async function prepareImage(file, maxEdge) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = () => reject(new Error('Non riesco ad aprire una delle foto. Usa una foto JPG o PNG.'));
        img.src = url;
      });
      let w = img.naturalWidth, hgt = img.naturalHeight;
      if (!w || !hgt) throw new Error('Una delle foto risulta vuota.');
      const s = Math.min(1, maxEdge / Math.max(w, hgt));
      w = Math.round(w * s);
      hgt = Math.round(hgt * s);
      const cv = document.createElement('canvas');
      cv.width = w;
      cv.height = hgt;
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, w, hgt);
      ctx.drawImage(img, 0, 0, w, hgt);
      return cv.toDataURL('image/jpeg', 0.82).split(',')[1];
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  // Invio con XMLHttpRequest: a differenza di fetch dice quanto è stato caricato, così si distingue
  // un blocco nell'invio delle foto (rete del telefono) da un'attesa lunga della risposta (servizio).
  const UPLOAD_STALL_MS = 60000;   // invio fermo, senza progressi, da un minuto
  const RESPONSE_WAIT_MS = 300000; // attesa massima della risposta dopo l'invio completo: 5 minuti
  function postJson(url, headers, body, serviceName, errorText, onPhase) {
    const payload = JSON.stringify(body);
    const mbText = (payload.length / 1048576).toFixed(1).replace('.', ',') + ' MB';
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      const started = Date.now();
      let lastProgress = started;
      let sentAt = 0;
      let pct = 0;
      let gotProgress = false; // alcuni browser non segnalano l'avanzamento: in quel caso niente controllo di "invio fermo"
      let settled = false;
      const report = () => {
        if (!onPhase || settled) return;
        const now = Date.now();
        if (sentAt) onPhase({ phase: 'wait', seconds: Math.round((now - sentAt) / 1000), mb: mbText });
        else if (gotProgress) onPhase({ phase: 'upload', pct, seconds: Math.round((now - started) / 1000), mb: mbText });
        else onPhase({ phase: 'busy', seconds: Math.round((now - started) / 1000), mb: mbText });
      };
      const markSent = () => { if (!sentAt) { sentAt = Date.now(); pct = 100; report(); } };
      let watchdog = null;
      const finish = (fn, arg) => {
        if (settled) return;
        settled = true;
        clearInterval(watchdog);
        fn(arg);
      };
      watchdog = setInterval(() => {
        const now = Date.now();
        report();
        if (!sentAt && !gotProgress && now - started > UPLOAD_STALL_MS + RESPONSE_WAIT_MS) {
          xhr.abort();
          finish(reject, new Error('Nessuna risposta da ' + serviceName + ' dopo ' + Math.round((UPLOAD_STALL_MS + RESPONSE_WAIT_MS) / 60000) +
            ' minuti. Riprova con il Wi-Fi o con una foto sola, tenendo l\'app aperta e lo schermo acceso.'));
        } else if (!sentAt && gotProgress && now - lastProgress > UPLOAD_STALL_MS) {
          xhr.abort();
          finish(reject, new Error('L\'invio delle foto a ' + serviceName + ' si è fermato al ' + pct + '% (' + mbText +
            ' da inviare) e non va avanti da un minuto. È la rete in uscita del telefono: riprova con il Wi-Fi o con una foto sola, tenendo l\'app aperta e lo schermo acceso.'));
        } else if (sentAt && now - sentAt > RESPONSE_WAIT_MS) {
          xhr.abort();
          finish(reject, new Error(serviceName + ' ha ricevuto le foto ma non ha risposto in ' + Math.round(RESPONSE_WAIT_MS / 60000) +
            ' minuti. Riprova più tardi o con una foto sola.'));
        }
      }, 1000);
      xhr.open('POST', url);
      Object.entries(headers).forEach(([k, v]) => xhr.setRequestHeader(k, v));
      xhr.upload.onprogress = (ev) => {
        gotProgress = true;
        lastProgress = Date.now();
        if (ev.lengthComputable && ev.total) {
          pct = Math.min(100, Math.round(ev.loaded / ev.total * 100));
          if (ev.loaded >= ev.total) markSent();
        }
      };
      xhr.upload.onload = markSent;
      xhr.onreadystatechange = () => { if (xhr.readyState >= 2) markSent(); };
      xhr.onload = () => {
        let data = null;
        try { data = JSON.parse(xhr.responseText); } catch (e) { /* risposta non JSON */ }
        if (xhr.status < 200 || xhr.status >= 300) { finish(reject, new Error(errorText(xhr.status, data))); return; }
        if (!data) { finish(reject, new Error('Risposta vuota da ' + serviceName + '. Riprova.')); return; }
        finish(resolve, data);
      };
      xhr.onerror = () => {
        finish(reject, new Error('La connessione con ' + serviceName + ' si è interrotta ' +
          (sentAt ? 'dopo l\'invio delle foto, mentre aspettavo la risposta' : 'durante l\'invio delle foto (' + pct + '% di ' + mbText + ')') +
          '. Riprova tenendo l\'app aperta e lo schermo acceso, meglio con il Wi-Fi.' + (navigator.onLine === false ? ' Ora il telefono risulta offline.' : '')));
      };
      xhr.send(payload);
      report();
    });
  }

  // Estrae il JSON anche se il modello lo circonda di ragionamento (<think>) o di ```.
  function parseJsonLoose(text) {
    const t = String(text || '').replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/```(?:json)?/gi, '');
    const a = t.indexOf('{');
    const b = t.lastIndexOf('}');
    if (a < 0 || b <= a) throw new Error('La risposta non contiene la scheda. Riprova.');
    try { return JSON.parse(t.slice(a, b + 1)); } catch (e) { throw new Error('La risposta non è leggibile. Riprova.'); }
  }

  function anthropicError(status, data) {
    const msg = data && data.error && data.error.message ? data.error.message : '';
    if (status === 401) return 'Chiave API Anthropic non valida. Controllala qui sopra.';
    if (status === 403) return 'La chiave non ha accesso a questo modello. ' + msg;
    if (status === 413) return 'Le foto sono troppo pesanti. Usane meno.';
    if (status === 429) return 'Limite di richieste raggiunto. Riprova tra un minuto. ' + msg;
    if (status === 529 || status >= 500) return 'Il servizio di Anthropic è sovraccarico. Riprova tra un minuto.';
    if (status === 400 && /credit/i.test(msg)) return 'Credito API esaurito: ricaricalo su platform.claude.com.';
    return 'Errore Anthropic ' + status + (msg ? ': ' + msg : '');
  }

  function geminiError(status, data) {
    const err = (data && data.error) || {};
    const msg = err.message || '';
    if (status === 401 || /api key not valid|API_KEY_INVALID/i.test(msg)) return 'Chiave Gemini non valida. Controllala qui sopra.';
    if (status === 403) return 'La chiave Gemini non è abilitata per questa richiesta. ' + msg;
    if (status === 404) return 'Gemini non trova il modello indicato: controlla il nome nella sezione Modello (es. ' + DEFAULT_GEMINI_MODEL + '). ' + msg;
    if (status === 429) return 'Limite gratuito di Gemini raggiunto. Il limite giornaliero si azzera alle 9 ora italiana: riprova più tardi o usa Anthropic.';
    if (status >= 500) return 'Gemini è sovraccarico o non disponibile. Riprova tra un minuto.';
    return 'Errore Gemini ' + status + (msg ? ': ' + msg : '');
  }

  // Prova minima: chiede l'elenco dei modelli. Distingue rete bloccata, chiave o modello sbagliati e problemi d'invio delle foto.
  async function testConnection(prov, key, model) {
    const svc = prov === 'gemini' ? 'Gemini' : 'Anthropic';
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20000);
    try {
      let res;
      try {
        res = prov === 'gemini'
          ? await fetch(GEMINI_BASE.slice(0, -1) + '?pageSize=1000&key=' + encodeURIComponent(key), { signal: ctrl.signal })
          : await fetch('https://api.anthropic.com/v1/models?limit=20', {
            signal: ctrl.signal,
            headers: { 'x-api-key': key, 'anthropic-version': ANTHROPIC_VERSION, 'anthropic-dangerous-direct-browser-access': 'true' }
          });
      } catch (e) {
        return {
          ok: false,
          text: 'Il telefono non raggiunge ' + svc + ' nemmeno con una richiesta minima (' + e.name + ': ' + e.message + '). ' +
            'Il blocco è nella rete o nel dispositivo: prova con l\'altra rete (Wi-Fi o dati), disattiva VPN, DNS filtranti o il blocco contenuti di Safari e riprova.'
        };
      }
      let data = null;
      try { data = await res.json(); } catch (e) { /* risposta non JSON */ }
      if (!res.ok) return { ok: false, text: (prov === 'gemini' ? geminiError : anthropicError)(res.status, data) };
      if (prov === 'gemini') {
        const names = ((data && data.models) || []).map((m) => String(m.name || '').replace(/^models\//, ''));
        const wanted = model || DEFAULT_GEMINI_MODEL;
        if (names.length && !names.includes(wanted)) {
          const flash = names.filter((n) => /flash/.test(n) && !/tts|image|live|audio|embed/.test(n)).slice(0, 6);
          return { ok: false, text: 'Connessione e chiave a posto, ma il modello «' + wanted + '» non risulta disponibile per la tua chiave.' + (flash.length ? ' Disponibili: ' + flash.join(', ') + '. Scrivine uno nel campo Modello.' : '') };
        }
      }
      return { ok: true, text: 'Connessione riuscita e chiave valida. Se la lettura fallisce ancora, il problema è nell\'invio delle foto: riprova con una foto sola.' };
    } finally {
      clearTimeout(timer);
    }
  }

  async function callAnthropic(images, key, model, onPhase) {
    const data = await postJson(ANTHROPIC_URL, {
      'content-type': 'application/json',
      'x-api-key': key,
      'anthropic-version': ANTHROPIC_VERSION,
      'anthropic-dangerous-direct-browser-access': 'true'
    }, {
      model,
      max_tokens: 16000,
      messages: [{
        role: 'user',
        content: images.map((data64) => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: data64 } }))
          .concat([{ type: 'text', text: PROMPT }])
      }],
      output_config: { format: { type: 'json_schema', schema: SHEET_SCHEMA } }
    }, 'Anthropic', anthropicError, onPhase);
    if (data.stop_reason === 'refusal') throw new Error('Claude non ha elaborato queste immagini. Prova con foto diverse.');
    if (data.stop_reason === 'max_tokens') throw new Error('La risposta è stata interrotta perché troppo lunga. Riprova con meno pagine.');
    const block = (data.content || []).find((b) => b.type === 'text');
    if (!block) throw new Error('Claude non ha restituito la scheda. Riprova.');
    return parseJsonLoose(block.text);
  }

  async function callGemini(images, key, model, onPhase) {
    const url = GEMINI_BASE + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(key);
    const generationConfig = { temperature: 0.2, responseMimeType: 'application/json', responseJsonSchema: SHEET_SCHEMA };
    // I modelli Gemini 3 e successivi ragionano a livello medio di default: "low" basta per trascrivere ed è molto più rapido.
    if (/^gemini-([3-9]|\d\d)/.test(model)) generationConfig.thinkingConfig = { thinkingLevel: 'low' };
    const body = {
      contents: [{
        role: 'user',
        parts: images.map((data64) => ({ inlineData: { mimeType: 'image/jpeg', data: data64 } })).concat([{ text: PROMPT }])
      }],
      generationConfig
    };
    const data = await postJson(url, { 'content-type': 'application/json' }, body, 'Gemini', geminiError, onPhase);
    if (data.promptFeedback && data.promptFeedback.blockReason) throw new Error('Gemini ha rifiutato le immagini (' + data.promptFeedback.blockReason + '). Prova con foto diverse.');
    const cand = data.candidates && data.candidates[0];
    if (!cand) throw new Error('Gemini non ha restituito la scheda. Riprova.');
    if (cand.finishReason === 'MAX_TOKENS') throw new Error('La risposta di Gemini è stata interrotta perché troppo lunga. Riprova con meno pagine.');
    const text = ((cand.content && cand.content.parts) || []).filter((p) => p.text && !p.thought).map((p) => p.text).join('');
    if (!text) throw new Error('Gemini non ha restituito la scheda' + (cand.finishReason && cand.finishReason !== 'STOP' ? ' (' + cand.finishReason + ')' : '') + '. Riprova.');
    return parseJsonLoose(text);
  }

  function parseBonus(v) {
    if (typeof v === 'number' && Number.isFinite(v)) return Math.trunc(v);
    const m = String(v === null || v === undefined ? '' : v).replace(/[−–—]/g, '-').match(/([+-]?)\s*(\d{1,2})/);
    return m ? (m[1] === '-' ? -1 : 1) * parseInt(m[2], 10) : null;
  }
  function guessLevel(text) {
    const nums = String(text || '').match(/\d+/g);
    if (!nums) return null;
    const sum = nums.map(Number).reduce((a, b) => a + b, 0);
    return sum >= 1 && sum <= 20 ? sum : null;
  }
  const PROF_FROM_API = { none: 'none', half: 'half', proficient: 'prof', expertise: 'expert' };

  // Converte la lettura del modello in un personaggio. I totali scritti diventano valori "a mano"
  // solo se diversi dal calcolo automatico (es. bonus da oggetti magici).
  function fromExtraction(x) {
    if (!x || typeof x !== 'object') throw new Error('Risposta in un formato inatteso.');
    const c = blankChar();
    c.name = str(x.name, 80);
    c.classLevel = str(x.class_level, 80);
    c.race = str(x.race, 60);
    c.level = rangeInt(x.level, 1, 20) || guessLevel(c.classLevel) || 1;
    ABILITIES.forEach((a) => { c.scores[a.k] = rangeInt(x.scores && x.scores[a.k], 1, 30) || 10; });
    const pbw = rangeInt(x.proficiency_bonus, 1, 10);
    c.pb = pbw !== null && pbw !== autoPb(c.level) ? pbw : null;
    ABILITIES.forEach((a) => {
      const s = (x.saves && x.saves[a.k]) || {};
      c.saves[a.k].prof = s.proficient === true;
      const wb = parseBonus(s.written_bonus);
      c.saves[a.k].override = wb !== null && wb !== autoSave(c, a.k) ? wb : null;
    });
    SKILLS.forEach((sk) => {
      const s = (x.skills && x.skills[sk.k]) || {};
      c.skills[sk.k].prof = PROF_FROM_API[String(s.proficiency || '').toLowerCase()] || 'none';
      const wb = parseBonus(s.written_bonus);
      c.skills[sk.k].override = wb !== null && wb !== autoSkill(c, sk) ? wb : null;
    });
    const ini = parseBonus(x.initiative);
    c.initiative = ini !== null && ini !== autoInit(c) ? ini : null;
    c.ac = rangeInt(x.armor_class, 1, 40);
    c.hpMax = rangeInt(x.hp_max, 1, 9999);
    c.speed = str(x.speed, 30);
    const sa = String(x.spellcasting_ability || '').toLowerCase();
    c.spellAbility = ['int', 'wis', 'cha'].includes(sa) ? sa : null;
    c.attacks = (Array.isArray(x.attacks) ? x.attacks : []).slice(0, 20).map((a) => ({
      id: uid(), name: str(a && a.name, 60), toHit: parseBonus(a && a.to_hit),
      damage: cleanExpr(a && a.damage), dmgType: str(a && a.damage_type, 40)
    })).filter((a) => a.name || a.damage || a.toHit !== null);
    return c;
  }

  function clearImportFiles() {
    importFiles.forEach((f) => URL.revokeObjectURL(f.url));
    importFiles = [];
  }

  function renderImport() {
    const prov = currentProvider();
    const P = PROVIDERS[prov];
    const savedKey = store.get(P.keyStore, '');
    const online = navigator.onLine !== false;
    const tooMany = importFiles.length > P.maxPages;
    const wrap = h('div', { class: 'form' });

    const readBtn = h('button', { class: 'btn primary', type: 'button' }, 'Leggi la scheda');
    const keyInp = h('input', {
      class: 'inp', type: 'password', id: 'apiKey', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off',
      spellcheck: 'false', placeholder: P.keyPlaceholder, value: savedKey
    });
    const refreshBtn = () => { readBtn.disabled = importBusy || !online || tooMany || !importFiles.length || !keyInp.value.trim(); };
    keyInp.addEventListener('input', () => { store.set(P.keyStore, keyInp.value.trim()); refreshBtn(); });

    let modelCtl;
    if (prov === 'gemini') {
      modelCtl = h('input', {
        class: 'inp', id: 'apiModel', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false',
        value: store.get(KEY_GEMINIMODEL, '') || DEFAULT_GEMINI_MODEL, placeholder: DEFAULT_GEMINI_MODEL
      });
      modelCtl.addEventListener('input', () => store.set(KEY_GEMINIMODEL, modelCtl.value.trim()));
    } else {
      const m = store.get(KEY_MODEL, DEFAULT_ANTHROPIC_MODEL);
      modelCtl = h('select', { class: 'select', id: 'apiModel', onchange: (e) => store.set(KEY_MODEL, e.target.value) },
        ANTHROPIC_MODELS.map(([v, label]) => h('option', { value: v, selected: v === m }, label)));
    }

    const testOut = h('p', { class: 'note', role: 'status', hidden: true });
    const testBtn = h('button', { class: 'btn small', type: 'button', disabled: importBusy || !online }, 'Prova la connessione');
    testBtn.addEventListener('click', async () => {
      const key = keyInp.value.trim();
      testOut.hidden = false;
      if (!key) { testOut.className = 'note warn'; testOut.textContent = 'Inserisci prima la chiave.'; return; }
      testBtn.disabled = true;
      testBtn.textContent = 'Prova in corso…';
      testOut.className = 'note';
      testOut.textContent = 'Contatto ' + (prov === 'gemini' ? 'Gemini' : 'Anthropic') + '…';
      const r = await testConnection(prov, key, modelCtl.value.trim());
      testBtn.disabled = false;
      testBtn.textContent = 'Prova la connessione';
      testOut.className = r.ok ? 'note' : 'note warn';
      testOut.textContent = r.text;
    });

    wrap.appendChild(h('h2', { class: 'sec-title' }, 'Importa la scheda da foto'));
    wrap.appendChild(h('p', { class: 'muted' }, 'Fotografa la scheda, anche scritta a mano: una foto per pagina, dritta e ben illuminata. Il modello legge i valori, tu li controlli e salvi. La connessione serve solo per questo passaggio.'));
    if (!online) wrap.appendChild(h('p', { class: 'note warn' }, 'Sei offline: per leggere la foto serve la connessione. I tiri dalla scheda funzionano anche offline.'));

    wrap.appendChild(h('div', { class: 'card' },
      field('Servizio che legge la foto', h('select', {
        class: 'select', id: 'apiProvider', disabled: importBusy,
        onchange: (e) => { store.set(KEY_PROVIDER, e.target.value); importError = ''; renderSheet(); }
      }, Object.entries(PROVIDERS).map(([k, v]) => h('option', { value: k, selected: k === prov }, v.label)))),
      h('details', { open: !savedKey },
        h('summary', null, savedKey ? 'Chiave e modello (chiave salvata su questo dispositivo)' : 'Inserisci la chiave API'),
        h('div', { class: 'form', style: 'margin-top:10px' },
          field('Chiave API', keyInp),
          field('Modello', modelCtl),
          h('p', { class: 'muted' }, 'La chiave resta solo su questo dispositivo e va direttamente al servizio scelto. Si crea su ',
            h('a', { href: P.keyUrl, target: '_blank', rel: 'noopener' }, P.keyUrlText), P.keyNote),
          savedKey ? h('button', { class: 'btn danger small', type: 'button', onclick: () => { store.set(P.keyStore, ''); renderSheet(); } }, 'Rimuovi la chiave') : null)),
      testBtn, testOut));

    const fileInp = h('input', { type: 'file', accept: 'image/*', multiple: true, 'aria-label': 'Scatta o scegli le foto della scheda' });
    fileInp.addEventListener('change', () => {
      Array.from(fileInp.files || []).forEach((file) => {
        if (importFiles.length < MAX_PAGES && /^image\//.test(file.type || 'image/')) importFiles.push({ file, url: URL.createObjectURL(file) });
      });
      fileInp.value = '';
      importError = '';
      renderSheet();
    });
    wrap.appendChild(h('div', { class: 'card' },
      h('h3', { class: 'sec-title' }, 'Foto (' + importFiles.length + '/' + P.maxPages + ')'),
      importFiles.length ? h('div', { class: 'thumbs' }, importFiles.map((f, i) => h('div', { class: 'thumb' },
        h('img', { src: f.url, alt: 'Pagina ' + (i + 1) }),
        h('button', {
          type: 'button', 'aria-label': 'Togli la pagina ' + (i + 1), disabled: importBusy,
          onclick: () => { URL.revokeObjectURL(f.url); importFiles.splice(i, 1); renderSheet(); }
        }, '×')))) : null,
      tooMany ? h('p', { class: 'note warn' }, 'Con questo servizio puoi inviare al massimo ' + P.maxPages + ' foto: togline ' + (importFiles.length - P.maxPages) + '.') : null,
      importFiles.length < P.maxPages ? h('label', { class: 'btn file-btn' + (importBusy ? ' disabled' : '') },
        importFiles.length ? 'Aggiungi un\'altra pagina' : 'Scatta o scegli le foto', fileInp) : null));

    if (importBusy) {
      wrap.appendChild(h('p', { class: 'status' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), h('span', { id: 'importStatusText', 'aria-live': 'polite' }, 'Lettura in corso…')));
      wrap.appendChild(h('p', { class: 'muted' }, 'Tieni l\'app aperta e lo schermo acceso fino alla fine: iOS sospende le app web in secondo piano.'));
    }
    if (importError) wrap.appendChild(h('p', { class: 'note warn', role: 'alert' }, importError));

    readBtn.addEventListener('click', () => runImport(prov, keyInp.value.trim(), modelCtl.value.trim()));
    refreshBtn();
    wrap.appendChild(h('div', { class: 'btn-row' }, readBtn,
      h('button', {
        class: 'btn', type: 'button', disabled: importBusy,
        onclick: () => { clearImportFiles(); importError = ''; sheetMode = 'view'; renderSheet(); }
      }, 'Annulla')));
    wrap.appendChild(h('p', { class: 'muted' }, 'Senza chiave API puoi mandare la foto a Claude in chat e incollare qui il JSON che ti restituisce (Nuovo → Incolla JSON).'));
    return wrap;
  }

  async function runImport(prov, key, model) {
    const P = PROVIDERS[prov];
    if (importBusy || !P || !key || !importFiles.length || importFiles.length > P.maxPages) return;
    store.set(P.keyStore, key);
    importBusy = true;
    importError = '';
    renderSheet();
    const svc = prov === 'gemini' ? 'Gemini' : 'Claude';
    const setStatus = (txt) => { const t = $('importStatusText'); if (t) t.textContent = txt; };
    const onPhase = (p) => setStatus(
      p.phase === 'upload' ? 'Invio delle foto: ' + p.pct + '% di ' + p.mb + ' (' + p.seconds + ' s)'
        : p.phase === 'wait' ? 'Foto inviate (' + p.mb + '). ' + svc + ' sta leggendo la scheda… ' + p.seconds + ' s'
          : 'Invio delle foto (' + p.mb + ') e lettura in corso… ' + p.seconds + ' s');
    let wentBackground = false;
    const onVis = () => { if (document.hidden) wentBackground = true; };
    document.addEventListener('visibilitychange', onVis);
    let wakeLock = null;
    try { if (navigator.wakeLock) wakeLock = await navigator.wakeLock.request('screen'); } catch (e) { /* non supportato */ }
    try {
      setStatus('Preparo le foto…');
      const images = [];
      for (const f of importFiles) images.push(await prepareImage(f.file, P.maxEdge));
      const data = prov === 'gemini'
        ? await callGemini(images, key, model || DEFAULT_GEMINI_MODEL, onPhase)
        : await callAnthropic(images, key, model || DEFAULT_ANTHROPIC_MODEL, onPhase);
      const char = fromExtraction(data);
      const notes = str(data.reading_notes, 600);
      clearImportFiles();
      importBusy = false;
      openEdit(char, notes, true);
    } catch (e) {
      importBusy = false;
      importError = ((e && e.message) || String(e)) + (wentBackground
        ? ' Nota: durante la lettura l\'app è passata in secondo piano o lo schermo si è spento, e iOS sospende le app web in quel momento.' : '');
      if (sheetMode === 'import') renderSheet();
    } finally {
      document.removeEventListener('visibilitychange', onVis);
      try { if (wakeLock) await wakeLock.release(); } catch (e) { /* ignore */ }
    }
  }

  /* =====================================================================
     JSON: esporta, importa (anche dal formato letto da Claude)
     ===================================================================== */
  function importJsonText(text) {
    let data;
    try { data = JSON.parse(text); } catch (e) { throw new Error('Il testo non è JSON valido.'); }
    const items = Array.isArray(data) ? data : (data && Array.isArray(data.list) ? data.list : [data]);
    const out = items.map((it) => {
      if (!it || typeof it !== 'object') return null;
      if ('class_level' in it || 'armor_class' in it || 'reading_notes' in it) return fromExtraction(it);
      if (!('scores' in it) && !('name' in it)) return null;
      return normalizeChar(it);
    }).filter(Boolean);
    if (!out.length) throw new Error('Nel testo non trovo nessun personaggio.');
    out.forEach((c) => {
      if (chars.list.some((x) => x.id === c.id)) c.id = uid();
      chars.list.push(c);
    });
    chars.active = out[out.length - 1].id;
    saveChars();
    return out.length;
  }

  function renderJson() {
    const c = activeChar();
    const wrap = h('div', { class: 'form' });
    if (c) {
      const out = h('textarea', { class: 'inp', readonly: true, rows: 8, 'aria-label': 'JSON del personaggio', text: JSON.stringify(c, null, 2) });
      const copy = h('button', { class: 'btn small', type: 'button' }, 'Copia');
      copy.addEventListener('click', () => {
        try {
          navigator.clipboard.writeText(out.value).then(() => flashButton(copy, 'Copiato'), () => { out.select(); flashButton(copy, 'Selezionato'); });
        } catch (e) { out.select(); }
      });
      wrap.appendChild(h('div', { class: 'card' },
        h('h2', { class: 'sec-title' }, 'Esporta «' + (c.name || 'Senza nome') + '»'),
        h('p', { class: 'muted' }, 'Copia per tenere una copia di sicurezza o passare la scheda a un altro telefono.'),
        out, copy));
    }
    const inArea = h('textarea', { class: 'inp', rows: 8, placeholder: 'Incolla qui il JSON', 'aria-label': 'JSON da importare', spellcheck: 'false' });
    const msg = h('p', { class: jsonMessage ? 'note warn' : 'note', role: 'alert', hidden: !jsonMessage }, jsonMessage);
    wrap.appendChild(h('div', { class: 'card' },
      h('h2', { class: 'sec-title' }, 'Importa da JSON'),
      h('p', { class: 'muted' }, 'Accetta un personaggio esportato da qui oppure il JSON che Claude ti dà in chat leggendo la foto di una scheda.'),
      inArea, msg,
      h('button', {
        class: 'btn primary', type: 'button',
        onclick: () => {
          try {
            const n = importJsonText(inArea.value);
            jsonMessage = '';
            sheetMode = 'view';
            renderSheet();
            showToastText('Importazione completata', n === 1 ? 'Personaggio aggiunto.' : n + ' personaggi aggiunti.');
          } catch (e) {
            msg.textContent = e.message;
            msg.className = 'note warn';
            msg.hidden = false;
          }
        }
      }, 'Importa')));
    wrap.appendChild(h('button', { class: 'btn', type: 'button', onclick: () => { sheetMode = 'view'; renderSheet(); } }, 'Indietro'));
    return wrap;
  }

  /* =====================================================================
     Scheda: rendering principale e schede (tab)
     ===================================================================== */
  function renderSheet() {
    const root = els.sheet;
    root.textContent = '';
    if (sheetMode !== 'view') hideToast(); // il riquadro esito non deve coprire i pulsanti dei moduli
    if (sheetMode === 'edit' && editDraft) { root.appendChild(renderEdit()); return; }
    if (sheetMode === 'import') { root.appendChild(renderImport()); return; }
    if (sheetMode === 'json') { root.appendChild(renderJson()); return; }
    if (sheetMode === 'new') { root.appendChild(renderNewChooser(false)); return; }
    sheetMode = 'view';
    const c = activeChar();
    if (!c) { root.appendChild(renderNewChooser(true)); return; }
    root.appendChild(renderCharBar(c));
    root.appendChild(renderView(c));
  }

  function setTab(name) {
    const sheet = name === 'sheet';
    els.tabDice.setAttribute('aria-selected', String(!sheet));
    els.tabSheet.setAttribute('aria-selected', String(sheet));
    els.panelDice.hidden = sheet;
    els.panelSheet.hidden = !sheet;
    store.set(KEY_TAB, sheet ? 'sheet' : 'dice');
    if (sheet) renderSheet();
    hideToast();
  }
  els.tabDice.addEventListener('click', () => setTab('dice'));
  els.tabSheet.addEventListener('click', () => setTab('sheet'));
  [els.tabDice, els.tabSheet].forEach((t) => t.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const next = t === els.tabDice ? els.tabSheet : els.tabDice;
      next.focus();
      next.click();
    }
  }));
  window.addEventListener('online', () => { if (sheetMode === 'import' && !importBusy) renderSheet(); });
  window.addEventListener('offline', () => { if (sheetMode === 'import' && !importBusy) renderSheet(); });

  /* =====================================================================
     Avvio
     ===================================================================== */
  buildDicePanel();
  renderFavs();
  renderHistory();
  freshPool = true; // il tiro mostrato all'apertura non si somma al primo dado toccato
  if (history.length) {
    renderResult(history[0], {});
    els.expr.value = history[0].expr || '1d20+5';
  } else {
    els.expr.value = '1d20+5';
    renderResult(makeRoll('1d20+5', { mode: 'normal', crit: false }).res, { prefix: 'Esempio · ' });
  }
  updatePoolUI();
  setTab(store.get(KEY_TAB, 'dice'));

  // Offline: «pronto offline» compare solo quando l'app è davvero salvata nella cache del telefono.
  const setOffline = (txt) => { $('sub').textContent = 'D&D 5e · ' + txt; };
  try {
    if ('serviceWorker' in navigator && 'caches' in window && /^https?:$/.test(location.protocol)) {
      setOffline('salvataggio offline…');
      navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
        .then(() => navigator.serviceWorker.ready)
        .then(() => caches.match(new URL('index.html', location.href).href))
        .then((hit) => setOffline(hit ? 'pronto offline' : 'offline non pronto, riapri'))
        .catch(() => setOffline('offline non disponibile'));
    }
  } catch (e) { /* ignore */ }
})();
