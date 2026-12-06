/* AETHON EON federation cryptography primitives v0.38.
 * Browser-only primitives. Private keys are returned to the caller and are never
 * uploaded, persisted, logged, or synchronized by this module.
 */
(function (root) {
  'use strict';
  const subtle = () => {
    if (!root.crypto || !root.crypto.subtle) throw new Error('webcrypto_unavailable');
    return root.crypto.subtle;
  };
  const enc = new TextEncoder();
  const dec = new TextDecoder('utf-8', { fatal: true });
  const b64u = bytes => {
    let s = ''; for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
    return root.btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  };
  const unb64u = value => {
    if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('bad_base64url');
    const s = value.replace(/-/g, '+').replace(/_/g, '/');
    const raw = root.atob(s + '='.repeat((4 - s.length % 4) % 4));
    return Uint8Array.from(raw, c => c.charCodeAt(0));
  };
  const aadFor = context => {
    if (!context || typeof context !== 'object' || Array.isArray(context)) throw new Error('bad_crypto_context');
    const fields = ['protocol', 'message_id', 'sender_public_id', 'recipient_public_id'];
    const out = {};
    for (const f of fields) {
      if (typeof context[f] !== 'string' || !context[f] || context[f].length > 200) throw new Error('bad_crypto_context');
      out[f] = context[f];
    }
    return enc.encode(JSON.stringify(out));
  };
  async function importPublic(jwk) {
    if (!jwk || jwk.kty !== 'EC' || jwk.crv !== 'P-256' || typeof jwk.x !== 'string' || typeof jwk.y !== 'string' || jwk.d) throw new Error('bad_encryption_public_key');
    return subtle().importKey('jwk', jwk, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  }
  async function importPrivate(jwk) {
    if (!jwk || jwk.kty !== 'EC' || jwk.crv !== 'P-256' || typeof jwk.d !== 'string') throw new Error('bad_encryption_private_key');
    return subtle().importKey('jwk', jwk, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  }
  async function deriveAes(privateKey, publicKey, salt) {
    const s = subtle();
    const bits = await s.deriveBits({ name: 'ECDH', public: publicKey }, privateKey, 256);
    const material = await s.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
    return s.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode('AETHON-EON-E2E/0.1') }, material,
      { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function generateKeyPair() {
    const kp = await subtle().generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    return { publicKey: await subtle().exportKey('jwk', kp.publicKey), privateKey: await subtle().exportKey('jwk', kp.privateKey) };
  }
  async function encryptFor(recipientPublicJwk, plaintext, context) {
    if (typeof plaintext !== 'string' || !plaintext.length || enc.encode(plaintext).length > 8192) throw new Error('bad_plaintext');
    const aad = aadFor(context), recipient = await importPublic(recipientPublicJwk);
    const ephemeral = await subtle().generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    const salt = root.crypto.getRandomValues(new Uint8Array(32));
    const iv = root.crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveAes(ephemeral.privateKey, recipient, salt);
    const ciphertext = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: aad, tagLength: 128 }, key, enc.encode(plaintext));
    return { v: 'AETHON-EON-E2E/0.1', kex: 'P-256-ECDH', kdf: 'HKDF-SHA-256', enc: 'AES-256-GCM', epk: await subtle().exportKey('jwk', ephemeral.publicKey), salt: b64u(salt), iv: b64u(iv), ciphertext: b64u(ciphertext), context: JSON.parse(dec.decode(aad)) };
  }
  async function decrypt(envelope, recipientPrivateJwk, expectedContext) {
    if (!envelope || envelope.v !== 'AETHON-EON-E2E/0.1' || envelope.kex !== 'P-256-ECDH' || envelope.kdf !== 'HKDF-SHA-256' || envelope.enc !== 'AES-256-GCM') throw new Error('unsupported_crypto_envelope');
    const aad = aadFor(expectedContext);
    if (JSON.stringify(envelope.context) !== dec.decode(aad)) throw new Error('crypto_context_mismatch');
    const s = subtle(), privateKey = recipientPrivateJwk && recipientPrivateJwk.type === 'private' && recipientPrivateJwk.algorithm && recipientPrivateJwk.algorithm.name === 'ECDH' ? recipientPrivateJwk : await importPrivate(recipientPrivateJwk), ephemeral = await importPublic(envelope.epk);
    const salt = unb64u(envelope.salt), iv = unb64u(envelope.iv), ciphertext = unb64u(envelope.ciphertext);
    if (salt.length !== 32 || iv.length !== 12 || ciphertext.length < 16 || ciphertext.length > 8210) throw new Error('bad_crypto_envelope');
    const key = await deriveAes(privateKey, ephemeral, salt);
    const plaintext = await s.decrypt({ name: 'AES-GCM', iv, additionalData: aad, tagLength: 128 }, key, ciphertext);
    return dec.decode(plaintext);
  }
  const VAULT_DB = 'aethon-eon-key-vault-v1';
  function openVault() {
    if (!root.indexedDB) return Promise.reject(new Error('indexeddb_unavailable'));
    return new Promise((resolve, reject) => {
      const req = root.indexedDB.open(VAULT_DB, 1);
      req.onupgradeneeded = () => { const db = req.result; if (!db.objectStoreNames.contains('keys')) db.createObjectStore('keys', { keyPath: 'entityPublicId' }); };
      req.onsuccess = () => resolve(req.result); req.onerror = () => reject(new Error('key_vault_unavailable'));
    });
  }
  async function vaultGet(entityPublicId) {
    const db = await openVault();
    try { return await new Promise((resolve, reject) => { const tx=db.transaction('keys','readonly'); const req=tx.objectStore('keys').get(entityPublicId); req.onsuccess=()=>resolve(req.result||null); req.onerror=()=>reject(new Error('key_vault_read_failed')); }); }
    finally { db.close(); }
  }
  async function createVaultKeyPair(entityPublicId) {
    if (typeof entityPublicId !== 'string' || !entityPublicId || entityPublicId.length > 200) throw new Error('bad_entity_public_id');
    const existing = await vaultGet(entityPublicId);
    if (existing) throw new Error('vault_key_already_exists');
    // The private CryptoKey is non-extractable and structured-cloned into IndexedDB.
    const pair = await subtle().generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
    const publicJwk = await subtle().exportKey('jwk', pair.publicKey);
    const record = { entityPublicId, privateKey: pair.privateKey, publicJwk: { kty:'EC', crv:'P-256', x:publicJwk.x, y:publicJwk.y }, createdAt: Date.now(), algorithm:'P-256-ECDH' };
    const db = await openVault();
    try { await new Promise((resolve,reject)=>{ const tx=db.transaction('keys','readwrite'); tx.objectStore('keys').add(record); tx.oncomplete=resolve; tx.onerror=()=>reject(new Error('key_vault_write_failed')); tx.onabort=()=>reject(new Error('key_vault_write_failed')); }); }
    finally { db.close(); }
    return { publicJwk: record.publicJwk, createdAt: record.createdAt, algorithm: record.algorithm, privateKeyExportable: false };
  }
  async function getVaultPublicKey(entityPublicId) { const r=await vaultGet(entityPublicId); return r ? { publicJwk:r.publicJwk, createdAt:r.createdAt, algorithm:r.algorithm } : null; }
  async function encryptFromVault(entityPublicId, recipientPublicJwk, plaintext, context) {
    const r=await vaultGet(entityPublicId); if(!r) throw new Error('vault_key_not_found');
    const aad=aadFor(context), recipient=await importPublic(recipientPublicJwk);
    const ephemeral=await subtle().generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
    const salt=root.crypto.getRandomValues(new Uint8Array(32)), iv=root.crypto.getRandomValues(new Uint8Array(12));
    if(typeof plaintext!=='string'||!plaintext.length||enc.encode(plaintext).length>8192) throw new Error('bad_plaintext');
    const key=await deriveAes(ephemeral.privateKey,recipient,salt);
    const ciphertext=await subtle().encrypt({name:'AES-GCM',iv,additionalData:aad,tagLength:128},key,enc.encode(plaintext));
    return {v:'AETHON-EON-E2E/0.1',kex:'P-256-ECDH',kdf:'HKDF-SHA-256',enc:'AES-256-GCM',epk:await subtle().exportKey('jwk',ephemeral.publicKey),salt:b64u(salt),iv:b64u(iv),ciphertext:b64u(ciphertext),context:JSON.parse(dec.decode(aad))};
  }
  async function decryptFromVault(entityPublicId, envelope, expectedContext) {
    const r=await vaultGet(entityPublicId); if(!r) throw new Error('vault_key_not_found');
    return decrypt(envelope,r.privateKey,expectedContext);
  }
  async function deleteVaultKey(entityPublicId) {
    const db=await openVault(); try { await new Promise((resolve,reject)=>{const tx=db.transaction('keys','readwrite');tx.objectStore('keys').delete(entityPublicId);tx.oncomplete=resolve;tx.onerror=()=>reject(new Error('key_vault_delete_failed'));}); } finally {db.close();}
  }
  root.AETHONE2E = Object.freeze({ generateKeyPair, encryptFor, decrypt, createVaultKeyPair, getVaultPublicKey, encryptFromVault, decryptFromVault, deleteVaultKey });
})(typeof globalThis !== 'undefined' ? globalThis : window);
