// ---------------------------------------------------------------------------
// socialpause — client-side encryption (Web Crypto API)
// ECDH P-256 key exchange + HKDF + AES-GCM 256.
// The private key never leaves the browser; only the public JWK is published.
// ---------------------------------------------------------------------------

const subtle = globalThis.crypto.subtle;
const TE = new TextEncoder();
const TD = new TextDecoder();

const HKDF_SALT = TE.encode("socialpause-salt-v1");
const HKDF_INFO = TE.encode("socialpause-aes-gcm-v1");

export function bufToB64(buf) {
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

export function b64ToBuf(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/** Generate a fresh ECDH identity: { publicJwk, privateJwk }. */
export async function generateIdentity() {
  const kp = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const pub = await subtle.exportKey("jwk", kp.publicKey);
  const priv = await subtle.exportKey("jwk", kp.privateKey);
  return {
    publicJwk: { kty: pub.kty, crv: pub.crv, x: pub.x, y: pub.y },
    privateJwk: priv
  };
}

export async function importPublicJwk(jwk) {
  return subtle.importKey("jwk", jwk, { name: "ECDH", namedCurve: "P-256" }, false, []);
}

export async function importPrivateJwk(jwk) {
  return subtle.importKey("jwk", jwk, { name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
}

/**
 * Derive the shared AES-GCM key between my private JWK and the peer's public JWK.
 * Both sides derive the same key, so either can read the conversation.
 */
export async function deriveSharedKey(myPrivateJwk, peerPublicJwk) {
  const priv = await importPrivateJwk(myPrivateJwk);
  const pub = await importPublicJwk(peerPublicJwk);
  const bits = await subtle.deriveBits({ name: "ECDH", public: pub }, priv, 256);
  const hkdfKey = await subtle.importKey("raw", bits, "HKDF", false, ["deriveKey"]);
  return subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: HKDF_SALT, info: HKDF_INFO },
    hkdfKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

/** Encrypt a UTF-8 string. Returns a small JSON payload ready for Firestore. */
export async function encryptText(aesKey, text) {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const ct = await subtle.encrypt({ name: "AES-GCM", iv }, aesKey, TE.encode(text));
  return { v: 1, alg: "AES-GCM", iv: bufToB64(iv), ct: bufToB64(ct) };
}

/** Decrypt a payload produced by encryptText. */
export async function decryptText(aesKey, payload) {
  const iv = b64ToBuf(payload.iv);
  const ct = b64ToBuf(payload.ct);
  const pt = await subtle.decrypt({ name: "AES-GCM", iv }, aesKey, ct);
  return TD.decode(pt);
}

/** Stable chat id for two users, e.g. "uidA_uidB". */
export function chatIdFor(uidA, uidB) {
  return [uidA, uidB].sort().join("_");
}
