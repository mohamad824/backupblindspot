#!/usr/bin/env python3
# Independent verifier for Recovery Evidence Certificates
# (backupblindspot.recovery-evidence-certificate/v1). Deliberately does NOT
# import the app engine or the Node harness: canonical JSON and Ed25519
# verification (RFC 8032, pure Python) follow the published spec in
# docs/CONNECTORS.md, and the policy checks re-derive the honest boundary
# from the certificate itself (6 components, score re-derivable, never 100
# unless complete, non-tenant target never production evidence / clean-site
# proven, hash-chain link, expiry, signature).
# Usage: python3 connector/verify-recovery-certificate.py cert.json <publicKeyBase64Der> [prevCertificateHash]
import base64
import hashlib
import json
import sys
import time

SCHEMA = "backupblindspot.recovery-evidence-certificate/v1"
WEIGHTS = {"data": 30, "configuration": 15, "permission": 20, "workflow": 15,
           "user": 10, "dependency": 10}
STATUSES = ["IDENTICAL", "CHANGED", "MISSING", "UNVERIFIED"]
TENANT_KINDS = ["atlassian-tenant", "vendor-tenant"]


def _js_number(v):
    # JS JSON.stringify float formatting for the magnitudes receipts carry.
    if v == 0:
        return "0"
    s = repr(v)
    return s


def canonical(v):
    if v is None or isinstance(v, bool):
        return json.dumps(v, ensure_ascii=False, separators=(",", ":"))
    if isinstance(v, int):
        if abs(v) > 2**53 - 1:
            raise ValueError("canonical: unsafe integer")
        return str(v)
    if isinstance(v, float):
        if v != v or v in (float("inf"), float("-inf")):
            raise ValueError("canonical: non-finite number")
        if v.is_integer():
            if abs(v) > 2**53 - 1:
                raise ValueError("canonical: unsafe number")
            return str(int(v))
        return _js_number(v)
    if isinstance(v, str):
        v.encode("utf-8")  # raises on lone surrogates
        return json.dumps(v, ensure_ascii=False, separators=(",", ":"))
    if isinstance(v, list):
        return "[" + ",".join(canonical(x) for x in v) + "]"
    if isinstance(v, dict):
        keys = sorted(v, key=lambda k: k.encode("utf-16-be", "surrogatepass"))
        return "{" + ",".join(canonical(k) + ":" + canonical(v[k]) for k in keys) + "}"
    raise ValueError(f"canonical: unsupported type {type(v).__name__}")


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
    x1, y1 = P
    x2, y2 = Q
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
    return der[-32:] if len(der) == 44 else der



def _parse_ts(v):
    try:
        from datetime import datetime
        return int(datetime.fromisoformat(str(v).replace("Z", "+00:00")).timestamp() * 1000)
    except Exception:
        return None


def verify_certificate(cert, pub_b64, expected_prev=None, now_ms=None):
    now_ms = now_ms if now_ms is not None else int(time.time() * 1000)
    fail = lambda r: {"ok": False, "reason": r}
    if not isinstance(cert, dict) or cert.get("schema") != SCHEMA:
        return fail("not a Recovery Evidence Certificate")
    body = {k: v for k, v in cert.items() if k not in ("signature", "certificateHash")}
    try:
        hash_ok = hashlib.sha256(canonical(body).encode()).hexdigest() == cert.get("certificateHash")
    except (ValueError, UnicodeEncodeError):
        hash_ok = False
    if not hash_ok:
        return fail("certificate hash mismatch (tampered)")
    issued, expires = _parse_ts(cert.get("issuedAt")), _parse_ts(cert.get("expiresAt"))
    if issued is None or expires is None:
        return fail("certificate timestamps invalid")
    if issued > now_ms + 5 * 60 * 1000:
        return fail("certificate future-dated")
    if expires <= now_ms:
        return fail("certificate expired")
    if expected_prev is not None and (cert.get("prevCertificateHash") or None) != (expected_prev or None):
        return fail("certificate hash-chain link mismatch (prevCertificateHash)")
    if cert.get("targetKind") not in TENANT_KINDS:
        if cert.get("productionEvidence") is not False:
            return fail("non-tenant target certificate must carry productionEvidence=false")
        if "pure clean/empty Atlassian tenant restore" not in (cert.get("notProven") or []):
            return fail("non-tenant certificate must state pure clean/empty Atlassian tenant restore as not proven")
        verdict = str(cert.get("verdict") or "").lower()
        if "clean-site restore proven" in verdict or "tenant restore proven" in verdict:
            return fail("isolated/undeclared target relabelled as clean-site/tenant restore proven")
    comps = cert.get("components") or []
    names = [c.get("component") for c in comps if isinstance(c, dict)]
    if len(comps) != 6 or sorted(names) != sorted(WEIGHTS):
        return fail("certificate must classify all 6 components")
    derived, complete = 0.0, True
    for c in comps:
        credit = c.get("credit")
        if c.get("status") not in STATUSES or c.get("weight") != WEIGHTS[c["component"]] \
                or not isinstance(credit, (int, float)) or not (0 <= credit <= 1):
            return fail(f"component {c.get('component')} malformed")
        if c["status"] == "UNVERIFIED" and credit != 0:
            return fail(f"UNVERIFIED component {c['component']} must carry zero credit")
        if c["status"] == "IDENTICAL" and credit != 1:
            return fail(f"IDENTICAL component {c['component']} must carry full credit")
        if c["status"] != "IDENTICAL" and credit >= 1:
            return fail(f"non-identical component {c['component']} cannot carry full credit")
        if c["status"] != "IDENTICAL":
            complete = False
        derived += WEIGHTS[c["component"]] * credit
    derived = round(derived, 1)
    if not complete:
        derived = min(derived, 99.9)
    if cert.get("score") != derived or cert.get("complete") is not complete:
        return fail(f"score {cert.get('score')} not re-derivable (derived {derived})")
    if (cert.get("score") or 0) >= 100 and not complete:
        return fail("certificate claims 100 over an incomplete diff")
    # Verdict tier re-derived: PARTIALLY PROVEN only for a complete
    # capture (zero UNVERIFIED) scoring >= 70; never RECOVERABLE.
    unverified_count = sum(1 for c in comps if c["status"] == "UNVERIFIED")
    derived_tier = ("IDENTICAL" if complete else
                    "PARTIALLY_PROVEN" if unverified_count == 0 and derived >= 70
                    else "NOT_PROVEN")
    if cert.get("verdictTier") is not None and cert.get("verdictTier") != derived_tier:
        return fail(f"verdictTier {cert.get('verdictTier')} inconsistent with components (derived {derived_tier})")
    if "PARTIALLY PROVEN" in str(cert.get("verdict") or "") and derived_tier != "PARTIALLY_PROVEN":
        return fail("certificate claims PARTIALLY PROVEN without score >= 70 and zero UNVERIFIED components")
    sig = cert.get("signature") if isinstance(cert.get("signature"), dict) else {}
    if sig.get("alg") != "ed25519" or not sig.get("value"):
        return fail("unsigned certificate (hash alone is not proof of examiner)")
    expected_fp = hashlib.sha256(base64.b64decode(pub_b64)).hexdigest()
    if sig.get("keyFingerprint") != expected_fp:
        return fail("signature keyFingerprint does not match supplied public key")
    unsigned = {k: v for k, v in cert.items() if k != "signature"}
    try:
        sig_bytes = base64.b64decode(sig["value"], validate=True)
    except Exception:
        return fail("signature is not canonical base64")
    if not ed25519_verify(sig_bytes, canonical(unsigned).encode(), spki_to_raw(pub_b64)):
        return fail("Ed25519 signature invalid")
    return {"ok": True, "score": cert.get("score"), "complete": cert.get("complete"),
            "targetKind": cert.get("targetKind"),
            "productionEvidence": cert.get("productionEvidence"),
            "certificateHash": cert.get("certificateHash"),
            "verifier": "python-independent"}


if __name__ == "__main__":
    with open(sys.argv[1]) as f:
        certificate = json.load(f)
    result = verify_certificate(certificate, sys.argv[2],
                                sys.argv[3] if len(sys.argv) > 3 else None)
    print(json.dumps(result, indent=2))
    sys.exit(0 if result["ok"] else 1)
