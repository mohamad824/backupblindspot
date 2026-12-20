#!/usr/bin/env python3
# Independent verifier for empty-pre-state attestations
# (backupblindspot.empty-pre-state-attestation/v1) issued by
# connector/empty-tenant-operator-kit.mjs. Deliberately does NOT import the
# app engine or the Node kit: canonical JSON and Ed25519 verification
# (RFC 8032, pure Python) follow the published spec in docs/CONNECTORS.md,
# and the policy checks re-derive the honest boundary from the attestation
# itself:
#   - verdict READY-FOR-EMPTY-TENANT-DRILL (pre-state only)
#   - productionEvidence=false and restoreProven=false (never a restore claim)
#   - 0 projects, 0 spaces, users within declared operator accounts
#   - per-class completeness attested, brand-new target history attested
#   - pure clean/empty Atlassian tenant restore listed as not proven
#   - validity window sane and unexpired; snapshot hash binds --snapshot
# Usage: python3 connector/verify-empty-pre-state.py attestation.json \
#          <publicKeyBase64Der> [--snapshot target-snapshot.json]
import base64
import hashlib
import json
import re
import sys
import time
from datetime import datetime, timezone

SCHEMA = "backupblindspot.empty-pre-state-attestation/v1"
METHODS = {"atlassian-backup-restore", "vendor-restore", "data-transfer-copy"}


def _js_number(v):
    if v == 0:
        return "0"
    return repr(v)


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


def parse_iso(v):
    if not isinstance(v, str):
        return None
    try:
        return datetime.fromisoformat(v.replace("Z", "+00:00")).timestamp() * 1000
    except ValueError:
        return None


def verify_attestation(att, pub_b64, snapshot=None, now_ms=None):
    now_ms = now_ms if now_ms is not None else int(time.time() * 1000)
    fail = lambda r: {"ok": False, "reason": r, "verifier": "python-independent"}
    if not isinstance(att, dict) or att.get("schema") != SCHEMA:
        return fail("not an empty-pre-state attestation")
    if att.get("verdict") != "READY-FOR-EMPTY-TENANT-DRILL":
        return fail("attestation verdict is not READY-FOR-EMPTY-TENANT-DRILL")
    if att.get("productionEvidence") is not False or att.get("restoreProven") is not False:
        return fail("pre-state attestation must carry productionEvidence=false and restoreProven=false")
    if "pure clean/empty Atlassian tenant restore" not in (att.get("notProven") or []):
        return fail("attestation must state pure clean/empty Atlassian tenant restore as not proven")
    counts = att.get("counts") or {}
    if counts.get("projects") != 0 or counts.get("spaces") != 0:
        return fail("attested target is not empty (projects/spaces must be 0)")
    users, allowed = counts.get("users"), counts.get("allowedOperatorUsers")
    if not isinstance(users, int) or isinstance(users, bool) or users < 1 \
            or not isinstance(allowed, int) or users > allowed:
        return fail("attested user count exceeds declared operator accounts")
    completeness = att.get("completeness") or {}
    for kind in ("projects", "spaces", "users"):
        c = completeness.get(kind) or {}
        if c.get("complete") is not True or not c.get("method"):
            return fail(f"completeness.{kind} not attested complete with method")
    history = att.get("targetHistory") or {}
    if history.get("brandNewSite") is not True or history.get("previouslyContainedData") is not False:
        return fail("target history not attested brand-new / never contained data")
    if att.get("restoreMethod") not in METHODS:
        return fail("restore method not declared")
    for field in ("snapshotHash", "checklistHash"):
        if not re.fullmatch(r"[0-9a-f]{64}", att.get(field) or ""):
            return fail(f"{field} missing or malformed")
    if snapshot is not None:
        try:
            digest = hashlib.sha256(canonical(snapshot).encode()).hexdigest()
        except (ValueError, UnicodeEncodeError):
            return fail("snapshot cannot be canonicalized")
        if digest != att.get("snapshotHash"):
            return fail("snapshot hash mismatch: attestation does not bind this snapshot")
    issued, expires = parse_iso(att.get("issuedAt")), parse_iso(att.get("expiresAt"))
    if issued is None or expires is None or expires <= issued:
        return fail("attestation validity window malformed")
    if now_ms > expires:
        return fail("attestation expired; re-capture the empty pre-state")
    body = {k: v for k, v in att.items() if k not in ("signature", "attestationHash")}
    try:
        hash_ok = hashlib.sha256(canonical(body).encode()).hexdigest() == att.get("attestationHash")
    except (ValueError, UnicodeEncodeError):
        hash_ok = False
    if not hash_ok:
        return fail("attestation hash mismatch (tampered)")
    sig = att.get("signature") if isinstance(att.get("signature"), dict) else {}
    if sig.get("alg") != "ed25519" or not sig.get("value"):
        return fail("unsigned attestation")
    if sig.get("keyFingerprint") != hashlib.sha256(base64.b64decode(pub_b64)).hexdigest():
        return fail("signature keyFingerprint does not match supplied public key")
    unsigned = {k: v for k, v in att.items() if k != "signature"}
    try:
        sig_bytes = base64.b64decode(sig["value"], validate=True)
    except Exception:
        return fail("signature is not canonical base64")
    if not ed25519_verify(sig_bytes, canonical(unsigned).encode(), spki_to_raw(pub_b64)):
        return fail("Ed25519 signature invalid")
    return {"ok": True, "verdict": att.get("verdict"), "counts": counts,
            "expiresAt": att.get("expiresAt"), "verifier": "python-independent"}


if __name__ == "__main__":
    args = sys.argv[1:]
    snapshot = None
    if "--snapshot" in args:
        i = args.index("--snapshot")
        with open(args[i + 1]) as f:
            snapshot = json.load(f)
        args = args[:i] + args[i + 2:]
    with open(args[0]) as f:
        attestation = json.load(f)
    result = verify_attestation(attestation, args[1], snapshot=snapshot)
    print(json.dumps(result, indent=2))
    sys.exit(0 if result["ok"] else 1)
