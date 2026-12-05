// ==UserScript==
// @name         Incision Answer Overlay
// @namespace    incision-answer-overlay
// @version      1.1.0
// @description  Reads the question on screen at Incision Academy and shows the matching answer from the recorded answer set.
// @match        https://academy.incision.care/*
// @match        https://*.incision.care/*
// @run-at       document-idle
// @grant        GM_xmlhttpRequest
// @grant        GM.xmlHttpRequest
// @grant        GM_registerMenuCommand
// @connect      mohamedfawzym20.github.io
// ==/UserScript==

(function () {
  'use strict';

  var DATA_URL = 'https://mohamedfawzym20.github.io/data.json';

  var Q = [];
  var post = new Map();
  var ready = false;
  var enabled = true;
  var muted = false;
  var lastKey = '';
  var lastResult = null;
  var timer = null;
  var highlighted = [];

  var STOP = new Set((
    'the a an and or of in on to for with is are was were be been being which what that this these those ' +
    'it its as at by from into during not no if then than so such may can could should would will shall ' +
    'do does did has have had following statement statements correct regarding used use using'
  ).split(/\s+/));

  // ---------- text handling ----------

  function toks(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
  }

  function buildIndex(data) {
    for (var si = 0; si < data.length; si++) {
      var sec = data[si];
      if (!sec || !sec.qs) continue;
      for (var qi = 0; qi < sec.qs.length; qi++) {
        var q = sec.qs[qi];
        if (!q || !q.q) continue;
        var seen = Object.create(null);
        var words = [];
        var t = toks(q.q);
        for (var i = 0; i < t.length; i++) {
          var w = t[i];
          if (w.length < 3 || STOP.has(w) || seen[w]) continue;
          seen[w] = 1;
          words.push(w);
        }
        var id = Q.length;
        Q.push({ q: q.q, a: q.a, s: q.s, f: q.f, u: q.u, sec: sec.name, words: words });
        for (var j = 0; j < words.length; j++) {
          var arr = post.get(words[j]);
          if (!arr) { arr = []; post.set(words[j], arr); }
          arr.push(id);
        }
      }
    }
  }

  function visibleText() {
    var h = window.innerHeight || 800;
    var out = [];
    var count = 0;
    var body = document.body;
    if (!body) return '';
    var walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT, null);
    var n;
    while ((n = walker.nextNode()) && count < 4000) {
      var s = n.nodeValue;
      if (!s || s.length < 2) continue;
      var el = n.parentElement;
      if (!el) continue;
      var tag = el.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT') continue;
      var r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      if (r.bottom < -30 || r.top > h + 30) continue;
      out.push(s);
      count++;
    }
    if (count === 0) return (body.innerText || '').slice(0, 20000);
    return out.join(' ');
  }

  function matchText(pageText) {
    var pt = toks(pageText);
    if (pt.length < 4) return [];
    var pageSet = new Set(pt);
    var ptc = pt.filter(function (w) { return !STOP.has(w); });
    var grams = new Set();
    for (var i = 0; i + 5 <= ptc.length; i++) {
      grams.add(ptc[i] + ' ' + ptc[i + 1] + ' ' + ptc[i + 2] + ' ' + ptc[i + 3] + ' ' + ptc[i + 4]);
    }
    var scores = new Map();
    pageSet.forEach(function (w) {
      var arr = post.get(w);
      if (!arr) return;
      for (var k = 0; k < arr.length; k++) {
        var id = arr[k];
        scores.set(id, (scores.get(id) || 0) + 1);
      }
    });
    var cands = [];
    scores.forEach(function (c, id) {
      var q = Q[id];
      var n = q.words.length;
      if (n < 4) return;
      var cov = c / n;
      if (cov < 0.7) return;
      if (c < Math.min(6, n)) return;
      var phrase = false;
      for (var i = 0; i + 5 <= q.words.length; i++) {
        if (grams.has(q.words.slice(i, i + 5).join(' '))) { phrase = true; break; }
      }
      if (!phrase && cov < 0.9) return;
      cands.push({ id: id, cov: cov, c: c, phrase: phrase, n: n });
    });
    cands.sort(function (a, b) {
      if (a.phrase !== b.phrase) return a.phrase ? -1 : 1;
      if (b.cov !== a.cov) return b.cov - a.cov;
      if (b.c !== a.c) return b.c - a.c;
      return b.n - a.n;
    });
    return cands.slice(0, 4);
  }

  // ---------- option highlight ----------

  function optNorm(s) {
    return String(s || '')
      .toLowerCase()
      .replace(/^\s*[\(\[]?[a-e1-9][\)\].:\-]\s*/, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function clearHighlights() {
    for (var i = 0; i < highlighted.length; i++) {
      try { highlighted[i].style.outline = ''; highlighted[i].style.outlineOffset = ''; } catch (e) {}
    }
    highlighted = [];
  }

  function highlightAnswer(ans) {
    clearHighlights();
    var target = optNorm(ans);
    if (!target || target.length < 3) return;
    var els = document.body.querySelectorAll('button, li, label, p, span, div, td');
    var raw = [];
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      var t = el.textContent;
      if (!t || t.length > 200) continue;
      if (optNorm(t) !== target) continue;
      var r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      raw.push(el);
      if (raw.length > 12) return;
    }
    // keep only the deepest elements (drop any that contain another hit)
    var hits = raw.filter(function (el) {
      for (var k = 0; k < raw.length; k++) {
        if (raw[k] !== el && el.contains(raw[k])) return false;
      }
      return true;
    });
    if (hits.length === 0 || hits.length > 3) return;
    for (var k = 0; k < hits.length; k++) {
      try {
        hits[k].style.outline = '3px solid #16a34a';
        hits[k].style.outlineOffset = '2px';
        hits[k].style.borderRadius = '6px';
        highlighted.push(hits[k]);
      } catch (e) {}
    }
  }

  // ---------- UI ----------

  var root, panel, fab, ansEl, qEl, metaEl, warnEl, altEl, badgeEl;

  function esc(s) {
    return String(s || '').replace(/[&<>"]/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c];
    });
  }

  function buildUI() {
    var host = document.createElement('div');
    host.id = 'incision-overlay-host';
    host.style.cssText = 'all:initial;position:fixed;right:0;bottom:0;width:0;height:0;z-index:2147483647;';
    document.documentElement.appendChild(host);
    root = host.attachShadow({ mode: 'open' });
    root.innerHTML = [
      '<style>',
      ':host{all:initial}',
      '.wrap{position:fixed;left:0;right:0;bottom:0;padding:0 8px 8px;box-sizing:border-box;',
      '  font-family:system-ui,-apple-system,Roboto,sans-serif;pointer-events:none}',
      '.panel{pointer-events:auto;background:#fff;color:#111;border-radius:14px;',
      '  box-shadow:0 6px 28px rgba(0,0,0,.28);padding:9px 12px 11px;max-height:42vh;overflow:auto;',
      '  border:1px solid #e5e7eb}',
      '.top{display:flex;align-items:center;gap:7px}',
      '.lbl{font-size:10px;font-weight:800;letter-spacing:.08em;color:#6b7280;text-transform:uppercase}',
      '.badge{font-size:10px;padding:2px 7px;border-radius:999px;background:#dcfce7;color:#166534;font-weight:700}',
      '.badge.low{background:#ffedd5;color:#9a3412}',
      '.x{margin-inline-start:auto;border:0;background:#f3f4f6;color:#374151;width:26px;height:26px;',
      '  border-radius:50%;font-size:15px;line-height:1;cursor:pointer;flex:none}',
      '.ans{font-size:20px;font-weight:800;line-height:1.3;margin:5px 0 3px;direction:ltr;text-align:left;',
      '  color:#0f172a;white-space:pre-wrap;cursor:pointer}',
      '.q{font-size:11px;color:#9ca3af;direction:ltr;text-align:left;margin:0;white-space:nowrap;',
      '  overflow:hidden;text-overflow:ellipsis}',
      '.meta{font-size:11px;color:#6b7280;direction:ltr;text-align:left;margin:2px 0 0;white-space:nowrap;',
      '  overflow:hidden;text-overflow:ellipsis}',
      '.warn{font-size:12px;color:#9a3412;background:#fff7ed;border-radius:8px;padding:6px 8px;margin-top:8px;',
      '  direction:rtl;text-align:right}',
      '.alt{font-size:11px;color:#374151;margin-top:7px;border-top:1px solid #f3f4f6;padding-top:6px;',
      '  direction:rtl;text-align:right}',
      '.alt b{direction:ltr;unicode-bidi:isolate}',
      '.fab{pointer-events:auto;position:fixed;right:10px;bottom:10px;width:38px;height:38px;border-radius:50%;',
      '  border:0;background:#111;color:#fff;font-size:14px;font-weight:800;opacity:.8;cursor:pointer;',
      '  box-shadow:0 3px 12px rgba(0,0,0,.35)}',
      '.fab.ok{background:#166534;opacity:.9}',
      '</style>',
      '<div class="wrap"><div class="panel" hidden>',
      '  <div class="top"><span class="lbl">Answer</span><span class="badge" id="badge"></span>',
      '    <button class="x" id="close" aria-label="hide">&times;</button></div>',
      '  <div class="ans" id="ans"></div>',
      '  <p class="q" id="q"></p>',
      '  <p class="meta" id="meta"></p>',
      '  <div class="warn" id="warn" hidden></div>',
      '  <div class="alt" id="alt" hidden></div>',
      '</div></div>',
      '<button class="fab" id="fab" aria-label="show answer">A</button>'
    ].join('');

    panel = root.querySelector('.panel');
    fab = root.getElementById('fab');
    ansEl = root.getElementById('ans');
    qEl = root.getElementById('q');
    metaEl = root.getElementById('meta');
    warnEl = root.getElementById('warn');
    altEl = root.getElementById('alt');
    badgeEl = root.getElementById('badge');

    fab.addEventListener('click', function () {
      muted = false;
      if (lastResult && lastResult.length) {
        openPanel();
        paint(lastResult);
      } else {
        openPanel();
        ansEl.textContent = 'مفيش سؤال متطابق دلوقتي';
        qEl.textContent = '';
        metaEl.textContent = '';
        badgeEl.textContent = '';
        warnEl.hidden = true;
        altEl.hidden = true;
      }
    });
    root.getElementById('close').addEventListener('click', function () {
      muted = true;
      panel.hidden = true;
      fab.hidden = false;
    });
    ansEl.addEventListener('click', function () {
      var t = ansEl.textContent || '';
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(t);
          var old = metaEl.textContent;
          metaEl.textContent = 'اتنسخت';
          setTimeout(function () { if (metaEl.textContent === 'اتنسخت') metaEl.textContent = old; }, 1200);
        }
      } catch (e) {}
    });
  }

  function openPanel() {
    panel.hidden = false;
    fab.hidden = true;
  }

  function paint(res) {
    var top = Q[res[0].id];
    ansEl.textContent = String(top.a || '').replace(/^[_\s]+/, '') || '(no answer recorded)';
    qEl.textContent = top.q;
    metaEl.textContent = top.sec + (res[0].phrase ? '' : ' · ' + Math.round(res[0].cov * 100) + '%');
    var lowScore = (top.s !== null && top.s !== undefined && top.s < 100);
    badgeEl.textContent = lowScore ? top.s + '% test' : 'match';
    badgeEl.className = 'badge' + (lowScore ? ' low' : '');

    if (lowScore) {
      warnEl.hidden = false;
      warnEl.innerHTML = 'الإجابة دي من تست جايب <bdi>' + esc(String(top.s)) + '%</bdi>، يعني ممكن تكون غلط.';
    } else {
      warnEl.hidden = true;
    }

    var others = [];
    for (var i = 1; i < res.length; i++) {
      var q = Q[res[i].id];
      if (optNorm(q.a) === optNorm(top.a)) continue;
      others.push(q);
    }
    if (others.length) {
      altEl.hidden = false;
      altEl.innerHTML = 'احتمالات تانية: ' + others.slice(0, 2).map(function (q) {
        return '• <b>' + esc(q.a) + '</b> (' + esc(q.sec) + ')';
      }).join(' ');
    } else {
      altEl.hidden = true;
    }
  }

  function render(res) {
    lastResult = res;
    if (!res || !res.length) {
      fab.className = 'fab';
      fab.hidden = false;
      if (!muted) { panel.hidden = true; }
      clearHighlights();
      return;
    }
    fab.className = 'fab ok';
    if (!muted) { openPanel(); paint(res); } else { fab.hidden = false; }
    highlightAnswer(Q[res[0].id].a);
  }

  // ---------- loop ----------

  function tick() {
    if (!ready || !enabled) return;
    var txt = visibleText();
    if (!txt || txt.length < 20) return;
    var key = txt.length + '|' + txt.slice(0, 160) + '|' + txt.slice(-160);
    if (key === lastKey) return;
    lastKey = key;
    var res = matchText(txt);
    render(res);
  }

  function schedule() {
    if (timer) return;
    timer = setTimeout(function () {
      timer = null;
      try { tick(); } catch (e) {}
    }, 450);
  }

  // ---------- data ----------

  function onData(raw) {
    var data;
    try { data = JSON.parse(raw); } catch (e) { return; }
    buildIndex(data);
    ready = true;
    tick();
  }

  function load() {
    var gm = (typeof GM_xmlhttpRequest === 'function') ? GM_xmlhttpRequest
      : (typeof GM !== 'undefined' && GM && typeof GM.xmlHttpRequest === 'function') ? GM.xmlHttpRequest
      : null;
    if (gm) {
      gm({
        method: 'GET',
        url: DATA_URL,
        onload: function (r) { if (r.status >= 200 && r.status < 300) onData(r.responseText); },
        onerror: function () {}
      });
      return;
    }
    try {
      fetch(DATA_URL, { credentials: 'omit' }).then(function (r) { return r.text(); }).then(onData).catch(function () {});
    } catch (e) {}
  }

  function start() {
    buildUI();
    load();
    var mo = new MutationObserver(schedule);
    mo.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    setInterval(function () { lastKey = ''; schedule(); }, 2500);
    window.addEventListener('scroll', schedule, { passive: true });
    if (typeof GM_registerMenuCommand === 'function') {
      GM_registerMenuCommand('Turn overlay on/off', function () {
        enabled = !enabled;
        if (!enabled) { panel.hidden = true; fab.hidden = true; clearHighlights(); }
        else { fab.hidden = false; lastKey = ''; schedule(); }
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
