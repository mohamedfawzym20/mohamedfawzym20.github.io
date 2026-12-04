(function () {
  'use strict';

  var PAGE_SIZE = 40;
  var IMG_DIR = './photos/';
  var IMG_EXT = '.jpg';

  var secs = [];
  var index = [];
  var total = 0;
  var low = 0;

  var state = { query: '', open: null, limit: PAGE_SIZE };

  var $ = function (id) { return document.getElementById(id); };

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }

  function scoreText(files) {
    return files.map(function (f) { return f === null ? 'no score' : f + '%'; }).join(' · ');
  }

  function secWarn(files) {
    var anyLow = files.some(function (f) { return f !== null && f < 100; });
    if (anyLow) return 'low';
    var anyUnknown = files.some(function (f) { return f === null; });
    if (anyUnknown) return 'unknown';
    return 'ok';
  }

  function card(q, label) {
    var box = el('div', 'card');
    if (label) box.appendChild(el('p', 'card-sec', label));
    box.appendChild(el('p', 'card-q', q.q));
    if (q.f) {
      var img = el('img', 'fig');
      img.loading = 'lazy';
      img.decoding = 'async';
      img.src = IMG_DIR + q.f + IMG_EXT;
      img.alt = q.u
        ? 'Screenshot of the question page'
        : 'The drawing this question refers to. Numbers point to the structures.';
      box.appendChild(img);
    }
    box.appendChild(el('p', 'card-a', q.a));
    if (q.s !== null && q.s !== undefined && q.s < 100) {
      box.appendChild(el('p', 'warn', 'Marked in a ' + q.s + '% test. This answer may be wrong, double check it.'));
    }
    if (q.s === null || q.s === undefined) {
      box.appendChild(el('p', 'warn warn-soft', 'This test file shows no score, so the marked answer is not confirmed.'));
    }
    return box;
  }

  function sectionBlock(s, open) {
    var wrap = el('div', 'sechead');
    var w = secWarn(s.files);
    var btn = el('button', 'secbtn');
    btn.type = 'button';
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    btn.appendChild(el('span', 'secname', s.name));
    btn.appendChild(el('span', 'secmeta', s.qs.length + ' questions · ' + scoreText(s.files)));
    if (w === 'low') btn.appendChild(el('span', 'badge', 'Under 100%: check answers'));
    if (w === 'unknown') btn.appendChild(el('span', 'badge badge-soft', 'No score on file'));
    btn.addEventListener('click', function () {
      state.open = state.open === s.name ? null : s.name;
      renderSections();
    });
    wrap.appendChild(btn);
    if (open) {
      for (var i = 0; i < s.qs.length; i++) wrap.appendChild(card(s.qs[i]));
    }
    return wrap;
  }

  function renderSections() {
    var list = $('secList');
    list.textContent = '';
    for (var i = 0; i < secs.length; i++) {
      list.appendChild(sectionBlock(secs[i], state.open === secs[i].name));
    }
  }

  function words() {
    return state.query.toLowerCase().split(/\s+/).filter(Boolean);
  }

  function results() {
    var w = words();
    if (w.length === 0) return [];
    return index.filter(function (d) {
      for (var i = 0; i < w.length; i++) {
        if (d.h.indexOf(w[i]) === -1) return false;
      }
      return true;
    });
  }

  function renderSearch() {
    var w = words();
    var searchBox = $('results');
    var sectionsBox = $('sections');
    var moreBtn = $('more');
    var noMatch = $('nomatch');

    if (w.length === 0) {
      searchBox.hidden = true;
      sectionsBox.hidden = false;
      return;
    }

    var found = results();
    sectionsBox.hidden = true;
    searchBox.hidden = false;
    $('count').textContent = found.length + ' of ' + total + ' questions match';

    var cards = $('cards');
    cards.textContent = '';
    var shown = found.slice(0, state.limit);
    for (var i = 0; i < shown.length; i++) {
      var d = shown[i];
      var label = d.sec.name + (secWarn(d.sec.files) === 'low' ? ' (has under-100% tests)' : '');
      cards.appendChild(card(d.q, label));
    }

    moreBtn.hidden = found.length <= state.limit;
    noMatch.hidden = found.length !== 0;
  }

  function render() {
    renderSearch();
  }

  function init(raw) {
    secs = raw.slice().sort(function (x, y) { return x.name.localeCompare(y.name); });
    total = secs.reduce(function (n, s) { return n + s.qs.length; }, 0);
    low = secs.filter(function (s) { return secWarn(s.files) === 'low'; }).length;

    index = [];
    for (var i = 0; i < secs.length; i++) {
      var s = secs[i];
      for (var j = 0; j < s.qs.length; j++) {
        var q = s.qs[j];
        index.push({ sec: s, q: q, h: [q.q, q.a, s.name, q.o || ''].join(' ').toLowerCase() });
      }
    }

    $('fact').textContent = total.toLocaleString('en-US') + ' questions';
    $('intro').textContent = 'Every question from all 686 of your PDFs (' + secs.length +
      ' sections), with the answer marked in your own screenshots. Type any words from a question and the answer shows at once. ' +
      low + ' sections come from tests under 100%, and they are marked.';
    $('secCount').textContent = 'Or open a section (' + secs.length + ' sections, ' + total + ' questions)';

    var input = $('q');
    input.addEventListener('input', function () {
      state.query = input.value;
      state.limit = PAGE_SIZE;
      render();
    });

    $('more').addEventListener('click', function () {
      state.limit = state.limit + PAGE_SIZE;
      render();
    });

    renderSections();
    render();
  }

  var xhr = new XMLHttpRequest();
  xhr.open('GET', './data.json', true);
  xhr.onload = function () {
    if (xhr.status >= 200 && xhr.status < 300) {
      init(JSON.parse(xhr.responseText));
    } else {
      $('intro').textContent = 'Could not load the questions. Reload the page.';
    }
  };
  xhr.onerror = function () {
    $('intro').textContent = 'Could not load the questions. Reload the page.';
  };
  xhr.send();
})();
