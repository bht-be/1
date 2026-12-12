/* BHT service worker — put this file next to index.html (same folder). */
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });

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
