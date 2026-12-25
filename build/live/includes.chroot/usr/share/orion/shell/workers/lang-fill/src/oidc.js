// WHO IS CALLING, PROVEN RATHER THAN GUESSED.
//
// The door used to be protected by an unguessable path in a repository secret. That is not authentication: it is a
// secret URL that has to be copied into a second place to be usable, and the copy needs a token nobody has - which
// is why the door sat at 404 error 1042 for a day while a comment claimed the secret was set.
//
// A GitHub Actions run can mint an OIDC token that says, in a form only GitHub can sign, which repository, which
// ref and which audience it is for. This verifies that signature against GitHub's published keys and then checks
// the three claims that matter. No secret in the repository, nothing to bootstrap, and only a workflow running on
// main in the named repository can open the door.
//
// What this does NOT do: it does not check that the caller is the fill driver rather than any other workflow in
// that repository. Everything on main in this repository is trusted to open its own door, which is the boundary
// that was asked for; a narrower one would need the workflow to carry its own claim.

const JWKS_URL = 'https://token.actions.githubusercontent.com/.well-known/jwks';
const ISSUER = 'https://token.actions.githubusercontent.com';
// Keys are cached for the life of the isolate: GitHub rotates them slowly, and a fetch per call would put a
// third-party host in the path of every fill.
let jwksCache = { at: 0, keys: null };

function b64urlToBytes(s) {
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function decodeJson(part) {
  try {
    return JSON.parse(new TextDecoder().decode(b64urlToBytes(part)));
  } catch {
    return null;
  }
}

async function keys(now) {
  if (jwksCache.keys && now - jwksCache.at < 3600_000) return jwksCache.keys;
  const res = await fetch(JWKS_URL, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`jwks answered ${res.status}`);
  const doc = await res.json();
  const list = Array.isArray(doc.keys) ? doc.keys : [];
  if (!list.length) throw new Error('jwks carried no keys');
  jwksCache = { at: now, keys: list };
  return list;
}

// Returns { ok: true, claims } or { ok: false, status, error }. Every refusal names which check failed, because a
// door that only says "no" makes the next person guess whether the token was absent, expired or for another repo.
export async function verifyGithubOidc(request, env, nowMs = Date.now()) {
  const header = request.headers.get('authorization') || '';
  const m = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!m) return { ok: false, status: 401, error: 'no_token' };
  const token = m[1].trim();
  const parts = token.split('.');
  if (parts.length !== 3) return { ok: false, status: 401, error: 'not_a_jwt' };

  const head = decodeJson(parts[0]);
  const claims = decodeJson(parts[1]);
  if (!head || !claims) return { ok: false, status: 401, error: 'jwt_unreadable' };
  if (head.alg !== 'RS256') return { ok: false, status: 401, error: 'alg_not_rs256' };

  // THE CLAIMS FIRST, because they are free and they refuse the common case - a token from somewhere else - before
  // this Worker spends a fetch on GitHub's keys.
  const audience = env.OIDC_AUDIENCE || '';
  if (!audience) return { ok: false, status: 500, error: 'door_misconfigured_no_audience' };
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.includes(audience)) return { ok: false, status: 401, error: 'audience_mismatch', got: aud };
  if (claims.repository !== (env.OIDC_REPOSITORY || 'aethongroup/orion-os')) {
    return { ok: false, status: 401, error: 'repository_mismatch', got: claims.repository || null };
  }
  if (claims.ref !== (env.OIDC_REF || 'refs/heads/main')) {
    return { ok: false, status: 401, error: 'ref_mismatch', got: claims.ref || null };
  }
  if (claims.iss !== ISSUER) return { ok: false, status: 401, error: 'issuer_mismatch', got: claims.iss || null };
  const now = Math.floor(nowMs / 1000);
  if (typeof claims.exp !== 'number' || claims.exp + 60 < now) return { ok: false, status: 401, error: 'token_expired' };
  if (typeof claims.nbf === 'number' && claims.nbf - 60 > now) return { ok: false, status: 401, error: 'token_not_yet_valid' };

  // THEN THE SIGNATURE. Without this the claims above are just text a caller wrote.
  let list;
  try {
    list = await keys(nowMs);
  } catch (e) {
    return { ok: false, status: 503, error: 'jwks_unavailable', detail: String(e && e.message || e).slice(0, 120) };
  }
  const jwk = list.find((k) => k.kid === head.kid) || (list.length === 1 ? list[0] : null);
  if (!jwk) return { ok: false, status: 401, error: 'no_key_for_kid', got: head.kid || null };

  let verified = false;
  try {
    const key = await crypto.subtle.importKey(
      'jwk',
      { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    verified = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      key,
      b64urlToBytes(parts[2]),
      new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
    );
  } catch (e) {
    return { ok: false, status: 401, error: 'signature_unverifiable', detail: String(e && e.message || e).slice(0, 120) };
  }
  if (!verified) return { ok: false, status: 401, error: 'signature_invalid' };

  return {
    ok: true,
    claims: { repository: claims.repository, ref: claims.ref, workflow: claims.workflow || null, run_id: claims.run_id || null },
  };
}
