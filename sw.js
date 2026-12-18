/* BHT service worker — put this file next to index.html (same folder). */
var SHELL_CACHE = 'bht-shell-v2';
var LIB_CACHE = 'bht-libs-v2';
var SHELL = ['./', './index.html', './games.html', './unfiltered.html', './pulse.html', './manifest.webmanifest', './icons/icon.svg', './icons/maskable.svg'];
/* third-party libraries the pages need to boot; versioned URLs, safe to serve from cache */
var LIB_HOSTS = ['www.gstatic.com', 'cdn.jsdelivr.net', 'cdnjs.cloudflare.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(SHELL_CACHE)
      .then(function (c) { return Promise.all(SHELL.map(function (u) { return c.add(u).catch(function () {}); })); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== SHELL_CACHE && k !== LIB_CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

var OFFLINE_HTML = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
  '<title>BHT — offline</title><style>body{margin:0;min-height:100dvh;display:grid;place-items:center;font-family:Inter,system-ui,sans-serif;background:#fff;color:#1d1d1f;text-align:center;padding:24px}' +
  '@media(prefers-color-scheme:dark){body{background:#0b0b0c;color:#f5f5f7}}b{color:#ff4458;font-size:44px;letter-spacing:-.04em}p{opacity:.7;line-height:1.5}button{margin-top:14px;border:0;border-radius:999px;padding:12px 22px;background:#ff4458;color:#fff;font-weight:700;font-size:15px}</style>' +
  '<div><b>BHT</b><p>you\u2019re offline right now.<br>we\u2019ll be here when you\u2019re back.</p><button onclick="location.reload()">try again</button></div>';

function networkFirst(req) {
  return fetch(req).then(function (res) {
    if (res && res.ok) {
      var copy = res.clone();
      caches.open(SHELL_CACHE).then(function (c) { c.put(req, copy); });
    }
    return res;
  }).catch(function () {
    return caches.match(req, { ignoreSearch: true }).then(function (hit) {
      return hit || caches.match('./index.html') || new Response(OFFLINE_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    }).then(function (hit) {
      return hit || new Response(OFFLINE_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    });
  });
}

function staleWhileRevalidate(req) {
  return caches.open(LIB_CACHE).then(function (c) {
    return c.match(req).then(function (hit) {
      var fresh = fetch(req).then(function (res) {
        if (res && (res.ok || res.type === 'opaque')) c.put(req, res.clone());
        return res;
      }).catch(function () { return hit; });
      return hit || fresh;
    });
  });
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url;
  try { url = new URL(req.url); } catch (x) { return; }

  if (url.origin === self.location.origin) {
    if (/\.apk$/i.test(url.pathname)) return;
    if (req.mode === 'navigate' || /\.html?$/.test(url.pathname) || url.pathname.endsWith('/')) {
      e.respondWith(networkFirst(req));
      return;
    }
    if (/\.(js|css|svg|webmanifest|png|webp|ico)$/.test(url.pathname)) {
      e.respondWith(staleWhileRevalidate(req));
    }
    return;
  }

  /* only versioned library/font files; Firestore, Auth, Cloudinary and media stay network-only */
  if (LIB_HOSTS.indexOf(url.hostname) >= 0 && !/\/(v1|v1beta|identitytoolkit|google\.firestore)/.test(url.pathname)) {
    e.respondWith(staleWhileRevalidate(req));
  }
});

/* tapping a notification: focus the open BHT tab (or open one) and show the right page */
self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var data = e.notification.data || {};
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
      for (var i = 0; i < list.length; i++) {
        var c = list[i];
        if ('focus' in c) {
          c.postMessage({ type: 'bht-open', postId: data.postId || null, page: data.page || null });
          return c.focus();
        }
      }
      /* app was closed: pass the page in the address */
      return self.clients.openWindow(data.page ? './?go=' + encodeURIComponent(data.page) : './');
    })
  );
});

/* for real push later (needs a server). payload: { type, title, body, tag, data } */
var KINDS = {
  call:         { title: '📞 Incoming call',   page: 'chat', ring: true },
  missed_call:  { title: '📞 Missed call',     page: 'chat' },
  dm:           { title: '💬 New message',     page: 'chat' },
  voice:        { title: '🎤 Voice message',   page: 'chat' },
  story_reply:  { title: '📖 Story reply',     page: 'chat' },
  dm_like:      { title: '❤️ Liked your message', page: 'chat' },
  chat:         { title: '💬 General Chat',    page: 'chat' },
  follow:       { title: '👤 New follower' },
  post:         { title: '📢 New post on BHT' }
};
self.addEventListener('push', function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { body: e.data ? e.data.text() : '' }; }
  var k = KINDS[d.type] || {};
  var data = d.data || {};
  if (!data.page && k.page) data.page = k.page;
  e.waitUntil(self.registration.showNotification(d.title || k.title || 'BHT', {
    body: d.body || '',
    tag: d.tag || 'bht-' + (d.type || 'general'),
    renotify: true,
    requireInteraction: !!k.ring,
    vibrate: k.ring ? [300, 150, 300, 150, 300] : [120],
    data: data
  }));
});
