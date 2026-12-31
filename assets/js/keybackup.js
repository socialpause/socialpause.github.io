// Restore code — carries the private key to another browser without ever storing
// the key in the clear. The key is encrypted with a key derived from a one-time
// code (PBKDF2-SHA256 → AES-GCM) and the result is stored on your own document.
// The code itself is never sent anywhere; without it the blob is useless.

import { bufToB64, b64ToBuf } from "./crypto.js";

const subtle = globalThis.crypto.subtle;
const TE = new TextEncoder();
const TD = new TextDecoder();

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O/1/I/L
const ITERATIONS = 150000;

export function makeRestoreCode() {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(10));
  let out = "";
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length];
  return out.slice(0, 5) + "-" + out.slice(5);
}

export function normalizeCode(input) {
  return String(input || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

async function codeKey(code, saltB64) {
  const base = await subtle.importKey("raw", TE.encode(normalizeCode(code)), "PBKDF2", false, ["deriveKey"]);
  return subtle.deriveKey(
    { name: "PBKDF2", salt: b64ToBuf(saltB64), iterations: ITERATIONS, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

/** Encrypt the private JWK with a key derived from `code`. */
export async function wrapWithCode(privateJwk, code) {
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await codeKey(code, bufToB64(salt));
  const ct = await subtle.encrypt({ name: "AES-GCM", iv }, key, TE.encode(JSON.stringify(privateJwk)));
  return {
    v: 1,
    kdf: "PBKDF2-SHA256",
    iter: ITERATIONS,
    salt: bufToB64(salt),
    iv: bufToB64(iv),
    ct: bufToB64(ct)
  };
}

/** Decrypt the blob with the code. Throws when the code is wrong. */
export async function unwrapWithCode(blob, code) {
  if (!blob || !blob.salt || !blob.iv || !blob.ct) throw new Error("No restore code has been created yet.");
  const key = await codeKey(code, blob.salt);
  const pt = await subtle.decrypt({ name: "AES-GCM", iv: b64ToBuf(blob.iv) }, key, b64ToBuf(blob.ct));
  return JSON.parse(TD.decode(pt));
}
