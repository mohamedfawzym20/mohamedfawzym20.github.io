/* Service worker: keeps the page working offline and receives shares. */
var VERSION = 'v1';
var SHELL_CACHE = 'incision-shell-' + VERSION;
var DATA_CACHE = 'incision-data-' + VERSION;
var SHELL = ['./', './index.html', './style.css', './app.js', './manifest.json',
  './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png'];

self.addEventListener('install', function (event) {
  event.waitUntil((async function () {
    var cache = await caches.open(SHELL_CACHE);
    await Promise.all(SHELL.map(function (url) {
      return cache.add(new Request(url, { cache: 'reload' })).catch(function () {});
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', function (event) {
  event.waitUntil((async function () {
    var keys = await caches.keys();
    await Promise.all(keys.map(function (key) {
      if (key !== SHELL_CACHE && key !== DATA_CACHE) return caches.delete(key);
    }));
    await self.clients.claim();
  })());
});

function clean(value) {
  return (value || '').toString().replace(/https?:\/\/\S+/gi, ' ').replace(/\s+/g, ' ').trim();
}

function pickQuestion(title, text, url) {
  var t = clean(text);
  var ti = clean(title);
  var u = clean(url);
  var q = t || ti;
  if (!q && u) q = u;
  if (q.length > 500) q = q.slice(0, 500);
  return q;
}

async function handleShare(request) {
  var title = '';
  var text = '';
  var url = '';
  try {
    var form = await request.formData();
    title = form.get('title') || '';
    text = form.get('text') || '';
    url = form.get('url') || '';
  } catch (err) {
    /* fall through with empty values */
  }
  var target = new URL('./?share=1', self.registration.scope);
  var question = pickQuestion(title, text, url);
  if (question) target.searchParams.set('q', question);
  return Response.redirect(target.href, 303);
}

self.addEventListener('fetch', function (event) {
  var request = event.request;
  var url;
  try { url = new URL(request.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;

  if (request.method === 'POST' && /\/share$/.test(url.pathname)) {
    event.respondWith(handleShare(request));
    return;
  }
  if (request.method !== 'GET') return;

  // Photos: let the browser's own cache handle them.
  if (url.pathname.indexOf('/photos/') !== -1) return;

  // Pages: fresh copy first, cached copy when offline.
  if (request.mode === 'navigate') {
    event.respondWith((async function () {
      try {
        var fresh = await fetch(request);
        if (fresh && fresh.ok) {
          var cache = await caches.open(SHELL_CACHE);
          cache.put('./index.html', fresh.clone());
        }
        return fresh;
      } catch (err) {
        var cached = await caches.match('./index.html');
        if (cached) return cached;
        var root = await caches.match('./');
        if (root) return root;
        return new Response('Offline. Open the page once with internet.', {
          status: 503,
          headers: { 'content-type': 'text/plain; charset=utf-8' }
        });
      }
    })());
    return;
  }

  // The questions file: fresh copy first, cached copy when offline.
  if (/\/data\.json$/.test(url.pathname)) {
    event.respondWith((async function () {
      try {
        var fresh = await fetch(request);
        if (fresh && fresh.ok) {
          var cache = await caches.open(DATA_CACHE);
          cache.put('./data.json', fresh.clone());
        }
        return fresh;
      } catch (err) {
        var cached = await caches.match('./data.json', { ignoreSearch: true });
        return cached || Response.error();
      }
    })());
    return;
  }

  // Everything else: cached copy at once, refreshed in the background.
  event.respondWith((async function () {
    var cached = await caches.match(request, { ignoreSearch: true });
    var network = fetch(request).then(function (response) {
      if (response && response.ok) {
        caches.open(SHELL_CACHE).then(function (cache) { cache.put(request, response.clone()); });
      }
      return response;
    }).catch(function () { return null; });
    if (cached) return cached;
    var fresh = await network;
    return fresh || Response.error();
  })());
});
