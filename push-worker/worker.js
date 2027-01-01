// ---------------------------------------------------------------------------
// socialpause — push worker (Cloudflare Worker; the free plan is enough)
//
//   POST /   Authorization: Bearer <Firebase ID token>   body: { "toUid": "<uid>" }
//
// What it does, in order:
//   1. verifies the caller's Firebase ID token against Google's public keys
//   2. checks the caller and the recipient really are friends
//   3. reads the recipient's device tokens (service account = Admin read)
//   4. sends one data-only FCM push: "New message from @handle"
//
// It never sees the message text — that is encrypted in the browser before it
// is written to Firestore.
//
// Secrets / vars:
//   SERVICE_ACCOUNT  (secret) — the Firebase service account key JSON
//   PROJECT_ID       (var)    — socialpause-c394a
// ---------------------------------------------------------------------------

const ALLOWED_ORIGIN = "https://socialpause.github.io";
const JWK_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const FIRESTORE = (p) => `https://firestore.googleapis.com/v1/projects/${p}/databases/(default)/documents`;
const FCM_SEND = (p) => `https://fcm.googleapis.com/v1/projects/${p}/messages:send`;

const lastPush = new Map();   // "from>to" -> ms, a small in-memory throttle
let jwkCache = { at: 0, keys: {} };
let saCache = { token: null, exp: 0 };

export default {
  async fetch(request, env) {
    const cors = {
      "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Max-Age": "86400"
    };
    const json = (body, status) => new Response(JSON.stringify(body), {
      status: status || 200,
      headers: { "Content-Type": "application/json", ...cors }
    });

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (request.method !== "POST") return json({ error: "POST only" }, 405);

    const projectId = env.PROJECT_ID;
    if (!projectId || !env.SERVICE_ACCOUNT) return json({ error: "worker is not configured" }, 500);

    const auth = request.headers.get("Authorization") || "";
    const idToken = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    if (!idToken) return json({ error: "missing token" }, 401);

    let caller;
    try {
      caller = await verifyIdToken(idToken, projectId);
    } catch (e) {
      return json({ error: "bad token: " + e.message }, 401);
    }

    const body = await request.json().catch(() => ({}));
    const toUid = String(body.toUid || "");
    if (!toUid || toUid === caller.uid) return json({ error: "bad toUid" }, 400);

    // one push per pair per 15 seconds — enough to stop a stuck retry loop
    const key = caller.uid + ">" + toUid;
    const now = Date.now();
    if (lastPush.get(key) && now - lastPush.get(key) < 15000) return json({ ok: true, skipped: "throttled" });
    lastPush.set(key, now);

    let access;
    try {
      access = await serviceToken(env);
    } catch (e) {
      return json({ error: "service account: " + e.message }, 500);
    }

    // only friends get pushed
    const friendRes = await fetch(`${FIRESTORE(projectId)}/users/${caller.uid}/friends/${toUid}`, {
      headers: { Authorization: "Bearer " + access }
    });
    if (!friendRes.ok) return json({ error: "not friends" }, 403);

    // the sender's handle, read from their public profile with their own token
    let handle = "someone";
    try {
      const pr = await fetch(`${FIRESTORE(projectId)}/users/${caller.uid}`, {
        headers: { Authorization: "Bearer " + idToken }
      });
      if (pr.ok) {
        const doc = await pr.json();
        handle = (doc.fields && doc.fields.username && doc.fields.username.stringValue) || handle;
      }
    } catch (e) { /* keep "someone" */ }

    // the recipient's devices
    const devRes = await fetch(`${FIRESTORE(projectId)}/users/${toUid}/devices?pageSize=50`, {
      headers: { Authorization: "Bearer " + access }
    });
    const devJson = devRes.ok ? await devRes.json() : {};
    const targets = [];
    for (const d of devJson.documents || []) {
      const t = d.fields && d.fields.fcmToken && d.fields.fcmToken.stringValue;
      if (t) targets.push({ token: t, name: d.name });
    }
    if (!targets.length) return json({ ok: true, sent: 0 });

    let sent = 0;
    for (const { token, name } of targets) {
      const res = await fetch(FCM_SEND(projectId), {
        method: "POST",
        headers: { Authorization: "Bearer " + access, "Content-Type": "application/json" },
        body: JSON.stringify({
          message: {
            token,
            data: {
              title: "New message",
              body: "@" + handle + " sent you a message on socialpause.",
              url: "/chat/?u=" + caller.uid
            },
            webpush: { headers: { Urgency: "high", TTL: "3600" } }
          }
        })
      });
      if (res.ok) { sent++; continue; }
      const err = await res.json().catch(() => ({}));
      const status = err && err.error && err.error.status;
      if (status === "NOT_FOUND" || status === "UNREGISTERED") {
        // dead token — clear it so the next message does not try it again
        await fetch("https://firestore.googleapis.com/v1/" + name + "?updateMask.fieldPaths=fcmToken", {
          method: "PATCH",
          headers: { Authorization: "Bearer " + access, "Content-Type": "application/json" },
          body: JSON.stringify({ fields: { fcmToken: { nullValue: null } } })
        }).catch(() => {});
      }
    }
    return json({ ok: true, sent });
  }
};

// --- Firebase ID token -----------------------------------------------------

async function verifyIdToken(idToken, projectId) {
  const parts = idToken.split(".");
  if (parts.length !== 3) throw new Error("malformed");
  const [h, p, s] = parts;
  const header = JSON.parse(new TextDecoder().decode(b64uToBytes(h)));
  const payload = JSON.parse(new TextDecoder().decode(b64uToBytes(p)));
  if (header.alg !== "RS256") throw new Error("alg");

  const keys = await googleKeys();
  const jwk = keys[header.kid];
  if (!jwk) throw new Error("unknown kid");

  const key = await crypto.subtle.importKey(
    "jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]
  );
  const ok = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5", key, b64uToBytes(s), new TextEncoder().encode(h + "." + p)
  );
  if (!ok) throw new Error("bad signature");

  const now = Math.floor(Date.now() / 1000);
  if (payload.aud !== projectId) throw new Error("aud");
  if (payload.iss !== "https://securetoken.google.com/" + projectId) throw new Error("iss");
  if (!payload.exp || payload.exp < now) throw new Error("expired");
  if (payload.iat > now + 60) throw new Error("iat");
  if (!payload.sub) throw new Error("sub");
  return { uid: payload.sub };
}

async function googleKeys() {
  if (jwkCache.keys && Date.now() - jwkCache.at < 3600000 && Object.keys(jwkCache.keys).length) return jwkCache.keys;
  const res = await fetch(JWK_URL);
  const j = await res.json();
  const keys = {};
  for (const k of j.keys || []) keys[k.kid] = k;
  jwkCache = { at: Date.now(), keys };
  return keys;
}

// --- service account access token (Firestore Admin + FCM) -------------------

async function serviceToken(env) {
  if (saCache.token && Date.now() < saCache.exp - 60000) return saCache.token;
  const sa = typeof env.SERVICE_ACCOUNT === "string" ? JSON.parse(env.SERVICE_ACCOUNT) : env.SERVICE_ACCOUNT;
  const now = Math.floor(Date.now() / 1000);
  const header = b64u(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64u(JSON.stringify({
    iss: sa.client_email,
    scope: "https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/firebase.messaging",
    aud: TOKEN_URL,
    iat: now,
    exp: now + 3600
  }));
  const key = await crypto.subtle.importKey(
    "pkcs8", pemToBuf(sa.private_key), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]
  );
  const sig = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(header + "." + claims)
  );
  const assertion = header + "." + claims + "." + bytesToB64u(sig);
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=" + encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer") + "&assertion=" + assertion
  });
  const j = await res.json();
  if (!j.access_token) throw new Error("token exchange failed (" + res.status + ")");
  saCache = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return saCache.token;
}

// --- small helpers ---------------------------------------------------------

function b64uToBytes(s) {
  const t = s.replace(/-/g, "+").replace(/_/g, "/");
  const pad = t.length % 4 ? "=".repeat(4 - (t.length % 4)) : "";
  const bin = atob(t + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToB64u(buf) {
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64u(str) {
  return bytesToB64u(new TextEncoder().encode(str));
}

function pemToBuf(pem) {
  const body = String(pem || "")
    .replace(/-----BEGIN [^-]+-----/g, "")
    .replace(/-----END [^-]+-----/g, "")
    .replace(/\s+/g, "");
  const bin = atob(body);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}
