#!/usr/bin/env python3
# Independent verifier for empty-tenant drill receipts
# (backupblindspot.empty-tenant-drill-receipt/v1). Deliberately does NOT
# import the app engine or the Node harness: canonical JSON and Ed25519
# verification (RFC 8032, pure Python) follow the published spec in
# docs/CONNECTORS.md, and the policy checks below re-derive the honest
# boundary from the receipt itself:
#   - target declared isolated-empty and NOT an Atlassian tenant
#   - productionEvidence is false (isolated target is never production proof)
#   - pre-state emptiness recorded (0 entries before restore)
#   - source/restored counts reconcile, every seed marker found
#   - semantic checks are complete; a receipt claiming semantic ok while a
#     registry check was skipped is rejected (fail closed, like the engine)
#   - tamper self-tests all detected; blindspot list non-empty
#   - verdict never claims RECOVERABLE / clean-site proven
# Usage: python3 connector/verify-empty-tenant.py receipt.json <publicKeyBase64Der>
import base64
import hashlib
import json
import re
import sys
import time

SCHEMA = "backupblindspot.empty-tenant-drill-receipt/v1"
SEMANTIC_CHECK_IDS = ["issue_project_refs", "page_space_refs", "attachment_issue_refs",
                      "project_permission_refs", "project_workflow_refs", "issue_status_refs",
                      "metadata_completeness", "duplicate_keys"]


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


def verify_receipt(rec, pub_b64, now_ms=None):
    now_ms = now_ms if now_ms is not None else int(time.time() * 1000)
    fail = lambda r: {"ok": False, "reason": r}
    if not isinstance(rec, dict) or rec.get("schema") != SCHEMA:
        return fail("not an empty-tenant drill receipt")
    if rec.get("targetKind") != "isolated-empty" or rec.get("targetIsAtlassianTenant") is not False:
        return fail("receipt does not declare an isolated non-tenant target")
    if rec.get("productionEvidence") is not False:
        return fail("isolated-target receipt must carry productionEvidence=false")
    pre = rec.get("preState") or {}
    if pre.get("empty") is not True or pre.get("entries") != 0:
        return fail("pre-state emptiness not recorded")
    verdict = str(rec.get("verdict") or "")
    if "RECOVERABLE" in verdict.replace("RECOVERY NOT PROVEN", ""):
        return fail("isolated-target receipt must not claim RECOVERABLE")
    if not rec.get("blindspots"):
        return fail("blindspot list empty: an export-file drill always has unproven classes")
    if "pure clean/empty Atlassian tenant restore" not in (rec.get("notProven") or []):
        return fail("receipt must state pure clean/empty Atlassian tenant restore as not proven")
    before, after = rec.get("countsBefore") or {}, rec.get("countsAfter") or {}
    for k in ("projects", "spaces", "issues", "pages", "attachments"):
        if before.get(k) != after.get(k) or not isinstance(before.get(k), int):
            return fail(f"restored count mismatch: {k}")
    if before.get("issues", 0) <= 0 or before.get("pages", 0) <= 0:
        return fail("vacuous drill: no issues/pages restored")
    markers = rec.get("markers") or {}
    expected, found = markers.get("expected") or [], markers.get("found") or []
    if not expected or any(m not in found for m in expected) or markers.get("missing"):
        return fail("seed markers missing from restored target")
    sem = rec.get("semantic") or {}
    checks = {c.get("id"): c for c in sem.get("checks") or []}
    if set(checks) != set(SEMANTIC_CHECK_IDS):
        return fail("semantic check set incomplete")
    if sem.get("ok") is True and any(
            not c.get("checked") or not c.get("pass") or c.get("violationCount") != 0
            for c in checks.values()):
        return fail("semantic ok claimed over skipped/failed check (fail closed)")
    # Anti-vacuous: referential checks must have covered the restored counts.
    floors = {"issue_project_refs": before["issues"], "page_space_refs": before["pages"],
              "attachment_issue_refs": before["attachments"]}
    for cid, floor in floors.items():
        if (checks[cid].get("checkedCount") or 0) < floor:
            return fail(f"semantic check {cid} checkedCount below restored count")
    rd = rec.get("semanticRecoveryDiff")
    if rd is not None:
        if not isinstance(rd, dict) or rd.get("targetKind") != "isolated-empty" \
                or ((rd.get("score") or 0) >= 100 and not rd.get("complete")):
            return fail("semantic recovery diff summary dishonest for isolated target")
        if rd.get("unverifiedComponents") and rd.get("complete"):
            return fail("diff claims complete over unverified components")
    cert = rec.get("recoveryCertificate")
    if cert is not None and (not isinstance(cert, dict)
            or cert.get("targetKind") != "isolated-empty"
            or cert.get("productionEvidence") is not False
            or "pure clean/empty Atlassian tenant restore" not in (cert.get("notProven") or [])):
        return fail("recovery certificate relabels isolated target")
    tamper = rec.get("tamperTests") or []
    if not tamper or any(t.get("detected") is not True for t in tamper):
        return fail("tamper self-tests missing or undetected")
    body = {k: v for k, v in rec.items() if k not in ("signature", "receiptHash")}
    try:
        hash_ok = hashlib.sha256(canonical(body).encode()).hexdigest() == rec.get("receiptHash")
    except (ValueError, UnicodeEncodeError):
        hash_ok = False
    if not hash_ok:
        return fail("receipt hash mismatch (tampered)")
    sig = rec.get("signature") if isinstance(rec.get("signature"), dict) else {}
    if sig.get("alg") != "ed25519" or not sig.get("value"):
        return fail("unsigned receipt")
    expected_fp = hashlib.sha256(base64.b64decode(pub_b64)).hexdigest()
    if sig.get("keyFingerprint") != expected_fp:
        return fail("signature keyFingerprint does not match supplied public key")
    unsigned = {k: v for k, v in rec.items() if k != "signature"}
    try:
        sig_bytes = base64.b64decode(sig["value"], validate=True)
    except Exception:
        return fail("signature is not canonical base64")
    if not ed25519_verify(sig_bytes, canonical(unsigned).encode(), spki_to_raw(pub_b64)):
        return fail("Ed25519 signature invalid")
    return {"ok": True, "verdict": verdict, "semanticOk": sem.get("ok"),
            "markers": len(found), "verifier": "python-independent"}


if __name__ == "__main__":
    with open(sys.argv[1]) as f:
        receipt = json.load(f)
    result = verify_receipt(receipt, sys.argv[2])
    print(json.dumps(result, indent=2))
    sys.exit(0 if result["ok"] else 1)
