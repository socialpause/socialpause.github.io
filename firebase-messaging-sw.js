// ---------------------------------------------------------------------------
// socialpause — FCM service worker (background push).
//
// Registered by assets/js/push.js under the scope
// /firebase-cloud-messaging-push-scope, so it does not fight the app-shell
// worker in /sw.js (which owns the "/" scope).
//
// It only shows a notification. The push carries no message text: the worker
// that sends it never sees the message, because messages are end-to-end
// encrypted. Tapping it opens the chat.
// ---------------------------------------------------------------------------

importScripts("https://www.gstatic.com/firebasejs/11.0.0/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/11.0.0/firebase-messaging-compat.js");

// Same project as assets/js/config.js (this file is a classic worker script,
// so it cannot import config.js — keep the two in step).
firebase.initializeApp({
  apiKey: "AIzaSyCnOYKN-SkDX1x4STCV7S0JcrGVfqgBTrY",
  authDomain: "socialpause-c394a.firebaseapp.com",
  projectId: "socialpause-c394a",
  storageBucket: "socialpause-c394a.firebasestorage.app",
  messagingSenderId: "539589360362",
  appId: "1:539589360362:web:a2ce8e1d64239cff083593"
});

const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {
  const d = (payload && payload.data) || {};
  const title = d.title || "socialpause";
  const body = d.body || "You have a new message.";
  // same tag as the in-tab notification (page-chat.js), so an open tab that
  // already showed one does not stack a second copy on top
  return self.registration.showNotification(title, {
    body,
    icon: "/assets/img/icon-192.png",
    badge: "/assets/img/icon-192.png",
    tag: "socialpause",
    renotify: true,
    data: { url: d.url || "/chat/" }
  });
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/chat/";
  event.waitUntil((async () => {
    const all = await clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of all) {
      if (c.url.startsWith(self.location.origin)) {
        await c.focus();
        try { await c.navigate(url); } catch (e) { /* the tab keeps its own page */ }
        return;
      }
    }
    await clients.openWindow(url);
  })());
});
