#!/usr/bin/env python3
"""Second independent evidence verifier, in Python, sharing no code with the
Node app or connector/verify-evidence.mjs. Re-implements canonical JSON,
payload digest, signature envelope, Ed25519 verification (RFC 8032) AND
the engine policy gate (kind allowlist, strict/fresh timestamps, expiry
window, completeness attestation, coverage shape, dependency graph
structure + declared scope, drill semantic detail, attestation key
binding) from the published spec in docs/CONNECTORS.md. Signature-valid
but policy-invalid evidence is rejected here exactly as the engine does.

Usage: python3 connector/verify-evidence.py evidence.json <publicKeyBase64Der>
"""
import base64, hashlib, json, re, sys, time
from datetime import datetime, timezone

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

# --- Engine policy gate (policy v5), re-implemented independently ---
CRITICAL_SURFACES = ["jira", "confluence", "attachments", "automation",
                     "assets", "marketplaceAppData", "configuration", "identityAdmin"]
COVERAGE_STATUSES = ["covered", "partial", "uncovered", "unverified"]
BACKUP_STATUSES = ["complete", "incomplete", "failed", "expired"]
EVIDENCE_KINDS = ["coverage", "drill", "dependency"]
SEMANTIC_CHECK_IDS = ["issue_project_refs", "page_space_refs", "attachment_issue_refs",
                      "project_permission_refs", "project_workflow_refs", "issue_status_refs",
                      "metadata_completeness", "duplicate_keys"]
CORE_NODES = {"backup": "backup", "restoreTarget": "restoreTarget",
              "identityAdmin": "identity", "appsAutomation": "automation",
              "runbookOwner": "runbook", "service": "service"}
NODE_TYPES = ["application", "database", "identity", "api", "service",
              "restoreTarget", "runbook", "owner", "automation", "marketplaceApp", "backup"]
NODE_STATUSES = ["ready", "blocked", "unverified"]
EVIDENCE_FRESH_MS = 7 * 24 * 3600 * 1000
CLOCK_SKEW_MS = 5 * 60 * 1000
_TS_RE = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$")

def parse_ts(v):
    if not isinstance(v, str) or not _TS_RE.match(v):
        return None
    try:
        return int(datetime.fromisoformat(v.replace("Z", "+00:00")).timestamp() * 1000)
    except ValueError:
        return None

def policy_check(ev, now_ms):
    """Returns reason string if policy-invalid, else None."""
    if ev.get("kind") not in EVIDENCE_KINDS:
        return f"unknown evidence kind {ev.get('kind')}"
    if not ev.get("connectorId") or not isinstance(ev["connectorId"], str):
        return "connectorId missing"
    if not ev.get("recordId"):
        return "recordId missing"
    payload = ev.get("payload") or {}
    if not payload.get("siteId"):
        return "payload siteId missing (tenant binding)"
    checked = parse_ts(ev.get("checkedAt"))
    if checked is None:
        return "checkedAt is not a valid ISO timestamp"
    if checked > now_ms + CLOCK_SKEW_MS:
        return "checkedAt future-dated"
    if now_ms - checked > EVIDENCE_FRESH_MS:
        return "evidence stale (>7d)"
    expires = parse_ts(ev.get("expiresAt"))
    if expires is None:
        return "expiresAt is not a valid ISO timestamp"
    if expires <= now_ms:
        return "evidence expired"
    if expires <= checked or expires - checked > EVIDENCE_FRESH_MS + CLOCK_SKEW_MS:
        return "evidence expiry window invalid (>7d from checkedAt)"
    items = payload.get("items")
    if not isinstance(items, list):
        return "payload items missing"
    c = payload.get("completeness") or {}
    if not c.get("complete") or c.get("itemCount") != len(items) \
            or not c.get("method") or not c.get("inventoryScope"):
        return "inventory completeness attestation missing or itemCount lies"
    attested = parse_ts(c.get("attestedAt"))
    if attested is None:
        return "completeness attestedAt is not a valid ISO timestamp"
    if attested > now_ms + CLOCK_SKEW_MS:
        return "completeness attestation future-dated"
    if now_ms - attested > EVIDENCE_FRESH_MS:
        return "completeness attestation stale"
    kind = ev["kind"]
    if kind == "coverage":
        seen = set()
        for item in items:
            if not isinstance(item, dict):
                return "coverage item is not an object"
            if item.get("surface") not in CRITICAL_SURFACES:
                return f"unknown coverage surface {item.get('surface')}"
            if item["surface"] in seen:
                return f"duplicate coverage surface {item['surface']}"
            seen.add(item["surface"])
            if item.get("status") not in COVERAGE_STATUSES:
                return f"unknown coverage status {item.get('status')} for {item['surface']}"
        missing = [k for k in CRITICAL_SURFACES if k not in seen]
        if missing:
            return f"coverage evidence missing critical surfaces: {', '.join(missing)}"
        if len(items) != len(CRITICAL_SURFACES):
            return "coverage evidence must contain exactly one item per critical surface"
        backup = payload.get("backup")
        if backup is not None:
            if backup.get("status") not in BACKUP_STATUSES:
                return f"unknown backup status {backup.get('status')}"
            created, bexp = parse_ts(backup.get("createdAt")), parse_ts(backup.get("expiresAt"))
            if created is None or bexp is None:
                return "backup timestamps are not valid ISO timestamps"
            if created > now_ms + CLOCK_SKEW_MS:
                return "backup createdAt future-dated"
            if bexp <= created:
                return "backup expiry precedes creation"
    elif kind == "dependency":
        scope = payload.get("scope")
        if not isinstance(scope, dict) or not isinstance(scope.get("projects"), list) \
                or not isinstance(scope.get("spaces"), list):
            return "dependency graph declares no scope (projects/spaces) to reconcile"
        nodes = {}
        for item in items:
            if not isinstance(item, dict) or not item.get("id"):
                return "dependency node invalid"
            if item["id"] in nodes:
                return f"duplicate dependency node {item['id']}"
            if item.get("type") not in NODE_TYPES:
                return f"unknown dependency node type {item.get('type')}"
            if item.get("status") not in NODE_STATUSES:
                return f"unknown dependency status {item.get('status')}"
            nodes[item["id"]] = item
        for core_id, core_type in CORE_NODES.items():
            if core_id not in nodes:
                return f"dependency graph missing core node {core_id}"
            if nodes[core_id].get("type") != core_type:
                return f"core dependency {core_id} must be type {core_type}"
        edges = payload.get("edges")
        if not isinstance(edges, list):
            return "dependency graph edges missing"
        requires = {i: [] for i in nodes}
        seen_edges = set()
        for e in edges:
            if not isinstance(e, dict) or e.get("from") not in nodes or e.get("to") not in nodes:
                return "dependency edge endpoint unknown"
            if e["from"] == e["to"]:
                return "dependency self-loop"
            if e.get("relation") not in (None, "requires"):
                return f"unknown dependency relation {e.get('relation')}"
            key = (e["from"], e["to"])
            if key in seen_edges:
                return "duplicate dependency edge"
            seen_edges.add(key)
            requires[e["from"]].append(e["to"])
        reachable, stack = set(), ["service"]
        while stack:
            cur = stack.pop()
            for dep in requires.get(cur, []):
                if dep not in reachable:
                    reachable.add(dep); stack.append(dep)
        orphan = [i for i in CORE_NODES if i != "service" and i not in reachable]
        if orphan:
            return f"core dependencies not required by service: {', '.join(orphan)}"
        state = {}
        def visit(nid):
            if state.get(nid) == "done":
                return False
            if state.get(nid) == "visiting":
                return True
            state[nid] = "visiting"
            for dep in requires.get(nid, []):
                if visit(dep):
                    return True
            state[nid] = "done"
            return False
        if any(visit(i) for i in list(nodes)):
            return "dependency cycle: no valid recovery order"
    elif kind == "drill":
        if len(items) != 1:
            return "drill evidence must contain exactly one drill"
        completed = parse_ts((items[0] or {}).get("completedAt"))
        if completed is None:
            return "drill completedAt is not a valid ISO timestamp"
        if completed > now_ms + CLOCK_SKEW_MS:
            return "drill completedAt future-dated"
        sem = ((items[0] or {}).get("validation") or {}).get("semantic")
        if sem is not None:
            if sem.get("ok") is not True or sem.get("violationCount") != 0:
                return "semantic restore validation not ok"
            checks = sem.get("checks") or []
            by_id = {c.get("id"): c for c in checks if isinstance(c, dict)}
            if len(checks) != len(SEMANTIC_CHECK_IDS):
                return "semantic check set incomplete"
            for cid in SEMANTIC_CHECK_IDS:
                c = by_id.get(cid)
                if not c or c.get("checked") is not True or c.get("pass") is not True \
                        or c.get("violationCount") != 0 or c.get("violations"):
                    return f"semantic check {cid} failed/skipped"
    return None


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
    reason = policy_check(ev, now_ms)
    if reason:
        return fail(reason)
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

def verify_attestation(rec, pub_b64, now_ms=None):
    now_ms = now_ms if now_ms is not None else int(time.time() * 1000)
    fail = lambda r: {"ok": False, "reason": r}
    if not isinstance(rec, dict) or rec.get("schema") != "backupblindspot.attestation/v1":
        return fail("not a BackupBlindspot attestation record")
    body = {k: v for k, v in rec.items() if k not in ("signature", "attestationHash")}
    if not rec.get("attestationHash") or \
            hashlib.sha256(canonical(body).encode()).hexdigest() != rec["attestationHash"]:
        return fail("attestation hash mismatch (tampered)")
    issued, expires = parse_ts(rec.get("issuedAt")), parse_ts(rec.get("expiresAt"))
    if issued is None or expires is None:
        return fail("attestation timestamps invalid")
    if issued > now_ms + CLOCK_SKEW_MS:
        return fail("attestation future-dated")
    if expires <= now_ms:
        return fail("attestation expired")
    sig = rec.get("signature") or {}
    if not sig.get("value") or sig.get("alg") != "ed25519":
        return fail("unsigned attestation record")
    expected_fp = hashlib.sha256(base64.b64decode(pub_b64)).hexdigest()
    verifier = rec.get("verifier") or {}
    if not verifier.get("keyFingerprint"):
        return fail("verifier identity not bound to a key fingerprint")
    if verifier["keyFingerprint"] != expected_fp:
        return fail("verifier keyFingerprint does not match supplied public key (identity not bound)")
    if sig.get("keyFingerprint") and sig["keyFingerprint"] != expected_fp:
        return fail("signature keyFingerprint mismatch")
    if (sig.get("keyId") or None) != (verifier.get("keyId") or None):
        return fail("signature keyId does not match verifier keyId")
    unsigned = {k: v for k, v in rec.items() if k != "signature"}
    if not ed25519_verify(base64.b64decode(sig["value"]), canonical(unsigned).encode(),
                          spki_to_raw(pub_b64)):
        return fail("Ed25519 signature invalid")
    return {"ok": True, "recordId": rec.get("recordId"), "coverage": rec.get("coverage"),
            "recovery": rec.get("recovery"), "verifier": verifier,
            "verifier_impl": "python-independent"}

if __name__ == "__main__":
    with open(sys.argv[1]) as f:
        evidence = json.load(f)
    result = verify_attestation(evidence, sys.argv[2]) \
        if evidence.get("schema") == "backupblindspot.attestation/v1" \
        else verify(evidence, sys.argv[2])
    print(json.dumps(result, indent=2))
    sys.exit(0 if result["ok"] else 1)
