# Background push (FCM) + unique usernames — setup

Everything in the code is done. Four things only you can do, in the Firebase /
Cloudflare consoles, are below. Do them in this order.

---

## 1. Publish the new Firestore rules

Firebase Console → Firestore Database → Rules → paste `firestore.rules` → Publish.

This adds the `usernames/{name}` collection (one document per handle, so two
accounts can never take the same one) and the security fixes from the review.

## 2. Generate the Web Push certificate (VAPID key)

Firebase Console → Project settings → **Cloud Messaging** → *Web Push
certificates* → **Generate key pair** → copy the key.

Paste it into `assets/js/config.js`:

```js
export const PUSH_CONFIG = {
  vapidKey: "B…your key…",
  sendUrl: ""            // filled in at step 4
};
```

## 3. Create a service account key (the worker needs it to read device tokens)

Firebase Console → Project settings → **Service accounts** → *Generate new
private key* → a `.json` file downloads. Keep it private; it is the admin key.

## 4. Deploy the push worker

From the repo folder, on your Windows machine:

```bat
cd push-worker
npx wrangler deploy
npx wrangler secret put SERVICE_ACCOUNT
```

`wrangler secret put` asks you to paste the **whole JSON** from step 3.

The deploy prints the worker URL, something like
`https://socialpause-push.<your-subdomain>.workers.dev`. Put it in
`assets/js/config.js` as `sendUrl`:

```js
export const PUSH_CONFIG = {
  vapidKey: "B…your key…",
  sendUrl: "https://socialpause-push.<your-subdomain>.workers.dev"
};
```

Then commit and push the site as usual.

---

## How it works

| Piece | What it does |
| --- | --- |
| `assets/js/push.js` | gets this browser's FCM token, stores it on `users/<uid>/devices/<deviceId>.fcmToken`, and asks the worker to push when you send a message |
| `firebase-messaging-sw.js` | the messaging service worker; shows the notification and opens the chat when tapped. Registered with the scope `/firebase-cloud-messaging-push-scope` so it does not fight `sw.js` |
| `push-worker/worker.js` | verifies your Firebase ID token, checks you and the recipient are friends, reads their device tokens, sends one push |
| `users/<uid>/devices/{id}` | now also holds `fcmToken` (owner-only, same rule as before) |

The push text is only *"New message from @handle"* — the worker never sees the
message, because messages are encrypted in the browser before they are saved.

## What changed in the app

- `config.js`: new `PUSH_CONFIG` block, version 1.42, new build stamp.
- `firebase.js`: `claimUsername()`, `releaseUsername()`, `ensureUsernameClaim()`;
  `findUserByUsername()` reads `usernames/<handle>` first and falls back to the
  old query; `deleteMyAccount()` releases the handle.
- `page-setup.js`: claims the handle (atomic — the create fails if taken) before
  writing the profile, and gives it back if the profile write fails.
- `shell.js`: claims the handle for older accounts on their next sign-in;
  refreshes the FCM token after sign-in; the "Enable notifications" prompt says
  *even when socialpause is closed* once push is configured.
- `page-settings.js`: the notifications switch now registers / removes the token.
- `page-chat.js`: calls `notifyPeer(peerUid)` after a message or a chess challenge.
- `firebase-messaging-sw.js`, `push-worker/` — new.

## Testing

1. Sign in on your phone, tap **Enable** on the notification prompt (or
   Settings → Notifications).
2. Check `users/<your uid>/devices/<id>` in the Firestore console — it should
   have an `fcmToken`.
3. Close the app (or the tab) on the phone.
4. From another account, send a message. The phone should show
   "New message — @handle sent you a message on socialpause."
5. Tap it: the chat opens.

## Limits to know

- **Mute is local.** "Mute this chat" lives in the browser, so the worker cannot
  honour it — a muted chat still pushes while the app is closed.
- **iOS Safari** only delivers web push once the site is added to the Home
  Screen (iOS 16.4+). On iPhone that is the app's own install button.
- **Dead tokens** are cleared by the worker when FCM answers `NOT_FOUND` /
  `UNREGISTERED`, so the device list does not fill with old phones.
- The worker throttles one push per sender→recipient pair to one per 15 seconds.
- Firebase's Blaze plan is **not** needed — the worker replaces Cloud Functions.
