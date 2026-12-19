#!/usr/bin/env python3
"""Second independent evidence verifier, in Python, sharing no code with the
Node app or connector/verify-evidence.mjs. Re-implements canonical JSON,
payload digest, signature envelope and Ed25519 verification (RFC 8032)
from the published spec in docs/CONNECTORS.md.

Usage: python3 connector/verify-evidence.py evidence.json <publicKeyBase64Der>
"""
import base64, hashlib, json, sys, time

def canonical(v):
    if v is None or not isinstance(v, (dict, list)):
        return json.dumps(v, ensure_ascii=False, separators=(",", ":"))
    if isinstance(v, list):
        return "[" + ",".join(canonical(x) for x in v) + "]"
    return "{" + ",".join(
        json.dumps(k, ensure_ascii=False) + ":" + canonical(v[k]) for k in sorted(v)) + "}"

# --- Ed25519 verification (RFC 8032), pure Python ---
_Q = 2**255 - 19
_L = 2**252 + 27742317777372353535851937790883648493
_D = (-121665 * pow(121666, _Q - 2, _Q)) % _Q
_I = pow(2, (_Q - 1) // 4, _Q)

def _xrecover(y):
    xx = (y * y - 1) * pow(_D * y * y + 1, _Q - 2, _Q)
    x = pow(xx, (_Q + 3) // 8, _Q)
    if (x * x - xx) % _Q != 0:
        x = (x * _I) % _Q
    if x % 2 != 0:
        x = _Q - x
    return x

_BY = (4 * pow(5, _Q - 2, _Q)) % _Q
_B = [_xrecover(_BY) % _Q, _BY]

def _edwards(P, Q):
    x1, y1 = P; x2, y2 = Q
    denom = pow(1 + _D * x1 * x2 * y1 * y2, _Q - 2, _Q)
    x3 = (x1 * y2 + x2 * y1) * denom % _Q
    denom2 = pow(1 - _D * x1 * x2 * y1 * y2, _Q - 2, _Q)
    y3 = (y1 * y2 + x1 * x2) * denom2 % _Q
    return [x3, y3]

def _scalarmult(P, e):
    if e == 0:
        return [0, 1]
    Q = _scalarmult(P, e // 2)
    Q = _edwards(Q, Q)
    if e & 1:
        Q = _edwards(Q, P)
    return Q

def _decodeint(s):
    return int.from_bytes(s, "little")

def _decodepoint(s):
    y = int.from_bytes(s, "little") & (2**255 - 1)
    x = _xrecover(y)
    if x & 1 != (s[31] >> 7):
        x = _Q - x
    return [x, y]

def ed25519_verify(sig, msg, pubkey32):
    if len(sig) != 64 or len(pubkey32) != 32:
        return False
    R = _decodepoint(sig[:32])
    A = _decodepoint(pubkey32)
    S = _decodeint(sig[32:])
    if S >= _L:
        return False
    h = _decodeint(hashlib.sha512(sig[:32] + pubkey32 + msg).digest())
    return _scalarmult(_B, S) == _edwards(R, _scalarmult(A, h))

def spki_to_raw(pub_b64):
    der = base64.b64decode(pub_b64)
    # Ed25519 SPKI: 12-byte prefix + 32-byte raw key
    return der[-32:] if len(der) == 44 else der

def verify(ev, pub_b64, now_ms=None):
    now_ms = now_ms if now_ms is not None else int(time.time() * 1000)
    fail = lambda r: {"ok": False, "reason": r}
    if not isinstance(ev, dict):
        return fail("not an evidence object")
    digest = hashlib.sha256(canonical(ev.get("payload")).encode()).hexdigest()
    if ev.get("digest") != digest:
        return fail("digest does not match payload")
    if not ev.get("nonce") or len(ev["nonce"]) < 8:
        return fail("nonce missing/short")
    c = (ev.get("payload") or {}).get("completeness") or {}
    if not c.get("complete") or c.get("itemCount") != len((ev.get("payload") or {}).get("items") or []):
        return fail("completeness attestation missing or itemCount lies")
    sig = ev.get("signature") or {}
    if sig.get("alg") != "ed25519":
        return fail("only ed25519 independently verifiable here")
    envelope = canonical({
        "connectorId": ev.get("connectorId"), "kind": ev.get("kind"),
        "source": ev.get("source"), "checkedAt": ev.get("checkedAt"),
        "nonce": ev.get("nonce"), "expiresAt": ev.get("expiresAt"),
        "recordId": ev.get("recordId"),
        "siteId": (ev.get("payload") or {}).get("siteId"),
        "digest": ev.get("digest"), "payload": ev.get("payload")})
    if not ed25519_verify(base64.b64decode(sig["value"]), envelope.encode(), spki_to_raw(pub_b64)):
        return fail("Ed25519 signature invalid")
    return {"ok": True, "connectorId": ev.get("connectorId"), "kind": ev.get("kind"),
            "recordId": ev.get("recordId"), "verifier": "python-independent"}

if __name__ == "__main__":
    with open(sys.argv[1]) as f:
        evidence = json.load(f)
    result = verify(evidence, sys.argv[2])
    print(json.dumps(result, indent=2))
    sys.exit(0 if result["ok"] else 1)
