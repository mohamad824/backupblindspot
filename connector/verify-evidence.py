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

def _js_number(v):
    """ECMAScript Number::toString for non-integral floats. Python repr uses
    exponent form below 1e-4 (8.47e-05) where JS JSON.stringify stays decimal
    (0.0000847...), which broke digest agreement on fast drills with tiny
    measured RPO/RTO hours. Both produce the same shortest digit sequence;
    only the placement rules differ, applied here per spec."""
    sign = "-" if v < 0 else ""
    mantissa, _, exp = repr(abs(v)).partition("e")
    exp = int(exp) if exp else 0
    int_part, _, frac_part = mantissa.partition(".")
    digits = (int_part + frac_part).lstrip("0")
    # value = 0.<digits> * 10**n  (n = decimal point position)
    n = len(int_part) + exp - (len(int_part + frac_part) - len((int_part + frac_part).lstrip("0")))
    digits = digits.rstrip("0") or "0"
    k = len(digits)
    if k <= n <= 21:
        return sign + digits + "0" * (n - k)
    if 0 < n <= 21:
        return sign + digits[:n] + "." + digits[n:]
    if -6 < n <= 0:
        return sign + "0." + "0" * (-n) + digits
    e = n - 1
    head = digits[0] + ("." + digits[1:] if k > 1 else "")
    return sign + head + "e" + ("+" if e >= 0 else "-") + str(abs(e))

def canonical(v):
    # Canonical JSON spec shared with engine + Node verifier: keys sorted by
    # UTF-16 code unit, integral floats as integers (JS JSON semantics),
    # unsafe/non-finite numbers and lone surrogates rejected.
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

def canonical_b64(v):
    if not isinstance(v, str) or len(v) % 4 or not re.fullmatch(r"[A-Za-z0-9+/]+={0,2}", v):
        return False
    try:
        return base64.b64encode(base64.b64decode(v, validate=True)).decode() == v
    except Exception:
        return False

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
REQUIRED_INVENTORY_CLASSES = ["marketplaceApp", "identity", "automation",
                              "api", "database", "application"]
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
    payload = ev.get("payload") if isinstance(ev.get("payload"), dict) else {}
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
    c = payload.get("completeness") if isinstance(payload.get("completeness"), dict) else {}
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
            if not isinstance(backup, dict):
                backup = {}
            if backup.get("status") not in BACKUP_STATUSES:
                return f"unknown backup status {backup.get('status')}"
            created, bexp = parse_ts(backup.get("createdAt")), parse_ts(backup.get("expiresAt"))
            if created is None or bexp is None:
                return "backup timestamps are not valid ISO timestamps"
            if created > now_ms + CLOCK_SKEW_MS:
                return "backup createdAt future-dated"
            if created > checked + CLOCK_SKEW_MS:
                return "backup created after the evidence claiming it was checked"
            if bexp <= created:
                return "backup expiry precedes creation"
            if bexp - created > 5 * 365 * 24 * 3600 * 1000:
                return "backup retention claim exceeds 5 years (implausible expiry)"
    elif kind == "dependency":
        scope = payload.get("scope")
        if not isinstance(scope, dict) or not isinstance(scope.get("projects"), list) \
                or not isinstance(scope.get("spaces"), list):
            return "dependency graph declares no scope (projects/spaces) to reconcile"
        if len(items) > 200:
            return "dependency graph too large"
        nodes = {}
        for item in items:
            if not isinstance(item, dict) or not isinstance(item.get("id"), str) \
                    or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,99}", item["id"]):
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
        if len(edges) > 1000:
            return "dependency graph too large"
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
        # Per-class inventory attestation (mirrors engine): omitting a whole
        # dependency class, or a count that lies, fails closed.
        sources = c.get("inventorySources")
        if not isinstance(sources, list):
            return ("dependency inventory attestation missing inventorySources for classes: "
                    + ", ".join(REQUIRED_INVENTORY_CLASSES)
                    + " (free-text inventoryScope cannot prove a dependency class was inventoried; "
                    + "silent omission of a whole class fails closed)")
        problems, seen_classes = [], set()
        for entry in sources:
            cls = entry.get("class") if isinstance(entry, dict) else None
            if cls not in REQUIRED_INVENTORY_CLASSES:
                problems.append(f"unknown dependency inventory class {cls}"); continue
            if cls in seen_classes:
                problems.append(f"duplicate dependency inventory class {cls}"); continue
            seen_classes.add(cls)
            actual = sum(1 for n in items if isinstance(n, dict) and n.get("type") == cls)
            method = entry.get("method")
            if not isinstance(method, str) or not method.strip():
                problems.append(f"dependency inventory class {cls} has no inventory method"
                    + (' (a zero count must state how the class was checked, e.g. "inventory export: none installed")' if actual == 0 else ""))
            if entry.get("complete") is not True:
                problems.append(f"dependency inventory class {cls} is not attested complete (complete !== true)")
            count = entry.get("itemCount")
            if isinstance(count, bool) or not isinstance(count, (int, float)) or count != actual:
                problems.append(f"dependency inventory class {cls} itemCount {count} != {actual} graph node(s) of that type")
        for cls in REQUIRED_INVENTORY_CLASSES:
            if cls not in seen_classes:
                problems.append(f"dependency inventory attestation missing class {cls}")
        if problems:
            return "; ".join(problems)
    elif kind == "drill":
        if len(items) != 1:
            return "drill evidence must contain exactly one drill"
        first = items[0] if isinstance(items[0], dict) else {}
        completed = parse_ts(first.get("completedAt"))
        if completed is None:
            return "drill completedAt is not a valid ISO timestamp"
        if completed > now_ms + CLOCK_SKEW_MS:
            return "drill completedAt future-dated"
        if completed > checked + CLOCK_SKEW_MS:
            return "drill completed after the evidence claiming it was checked"
        validation = first.get("validation")
        sem = validation.get("semantic") if isinstance(validation, dict) else None
        if sem is None:
            return "semantic restore validation not ok"
        if sem is not None:
            if not isinstance(sem, dict):
                sem = {}
            if sem.get("ok") is not True or sem.get("violationCount") != 0:
                return "semantic restore validation not ok"
            checks = sem.get("checks") if isinstance(sem.get("checks"), list) else []
            by_id = {c.get("id"): c for c in checks if isinstance(c, dict)}
            if len(checks) != len(SEMANTIC_CHECK_IDS):
                return "semantic check set incomplete"
            for cid in SEMANTIC_CHECK_IDS:
                c = by_id.get(cid)
                if not c or c.get("checked") is not True or c.get("pass") is not True \
                        or c.get("violationCount") != 0 or c.get("violations") \
                        or not isinstance(c.get("checkedCount"), int) \
                        or isinstance(c.get("checkedCount"), bool) or c["checkedCount"] < 0:
                    return f"semantic check {cid} failed/skipped"
            sc = sem.get("counts") if isinstance(sem.get("counts"), dict) else {}
            ca = first.get("countsAfter") if isinstance(first.get("countsAfter"), dict) else {}
            def _count_ok(k):
                v = sc.get(k)
                return isinstance(v, int) and not isinstance(v, bool) and v >= 0 \
                    and (k not in ca or (isinstance(ca[k], (int, float))
                         and not isinstance(ca[k], bool) and v >= ca[k]))
            if not all(_count_ok(k) for k in
                       ("projects", "spaces", "issues", "pages", "attachments")) \
                    or sc.get("projects", 0) + sc.get("spaces", 0) <= 0:
                return "semantic counts do not reconcile with drill counts"
            # Anti-vacuous-pass: checkedCount must cover the restored counts
            # the check claims to have validated. Same floors as engine gate.
            floors = {"issue_project_refs": sc["issues"],
                      "page_space_refs": sc["pages"],
                      "attachment_issue_refs": sc["attachments"],
                      "project_permission_refs": sc["projects"],
                      "project_workflow_refs": sc["projects"],
                      "issue_status_refs": sc["issues"],
                      "metadata_completeness": sc["projects"] + sc["spaces"]
                      + sc["issues"] + sc["pages"],
                      "duplicate_keys": sc["projects"] + sc["spaces"]
                      + sc["issues"] + sc["pages"]}
            for cid in SEMANTIC_CHECK_IDS:
                if by_id[cid]["checkedCount"] < floors[cid]:
                    return (f"semantic check {cid} checkedCount below "
                            "restored counts (vacuous pass)")
        def _hours(v):
            return isinstance(v, (int, float)) and not isinstance(v, bool) \
                and v == v and abs(v) != float("inf") and v >= 0
        if not _hours(first.get("measuredRtoHours")) or not _hours(first.get("measuredRpoHours")):
            return "drill RTO/RPO measurement invalid"
        if isinstance(validation, dict) and (
                validation.get("attachmentsMatch") is False
                or validation.get("countsMatch") is False
                or validation.get("samplesMatch") is False
                or (isinstance(validation.get("attachmentFailures"), list) and validation["attachmentFailures"])
                or (isinstance(validation.get("mismatches"), list) and validation["mismatches"])
                or (isinstance(validation.get("missing"), list) and validation["missing"])
                or validation.get("filesChecked") == 0):
            return "drill harness reported restore failures"
    return None


def verify(ev, pub_b64, now_ms=None):
    now_ms = now_ms if now_ms is not None else int(time.time() * 1000)
    fail = lambda r: {"ok": False, "reason": r}
    if not isinstance(ev, dict):
        return fail("not an evidence object")
    try:
        digest = hashlib.sha256(canonical(ev.get("payload")).encode()).hexdigest()
    except (ValueError, UnicodeEncodeError):
        return fail("payload cannot be canonically digested (unsafe number/string)")
    if ev.get("digest") != digest:
        return fail("digest does not match payload")
    if not isinstance(ev.get("nonce"), str) or len(ev["nonce"]) < 8:
        return fail("nonce missing/short")
    reason = policy_check(ev, now_ms)
    if reason:
        return fail(reason)
    sig = ev.get("signature") if isinstance(ev.get("signature"), dict) else {}
    if sig.get("alg") != "ed25519":
        return fail("only ed25519 independently verifiable here")
    if not canonical_b64(sig.get("value")):
        return fail("non-canonical base64 signature")
    envelope = canonical({
        "connectorId": ev.get("connectorId"), "kind": ev.get("kind"),
        "source": ev.get("source"), "checkedAt": ev.get("checkedAt"),
        "nonce": ev.get("nonce"), "expiresAt": ev.get("expiresAt"),
        "recordId": ev.get("recordId"),
        "siteId": (ev.get("payload") if isinstance(ev.get("payload"), dict) else {}).get("siteId"),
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
    try:
        hash_ok = bool(rec.get("attestationHash")) and \
            hashlib.sha256(canonical(body).encode()).hexdigest() == rec["attestationHash"]
    except (ValueError, UnicodeEncodeError):
        hash_ok = False
    if not hash_ok:
        return fail("attestation hash mismatch (tampered)")
    issued, expires = parse_ts(rec.get("issuedAt")), parse_ts(rec.get("expiresAt"))
    if issued is None or expires is None:
        return fail("attestation timestamps invalid")
    if issued > now_ms + CLOCK_SKEW_MS:
        return fail("attestation future-dated")
    if expires <= now_ms:
        return fail("attestation expired")
    if expires - issued > 90 * 86400000:
        return fail("attestation validity window exceeds 90 days")
    passed, total, failed_rules = rec.get("passed"), rec.get("total"), rec.get("failedRules")
    if not isinstance(passed, int) or isinstance(passed, bool) \
            or not isinstance(total, int) or isinstance(total, bool) \
            or passed < 0 or total <= 0 or passed > total \
            or not isinstance(failed_rules, list) or len(failed_rules) != total - passed:
        return fail("attestation rule counts inconsistent with failedRules")
    if rec.get("recovery") == "RECOVERABLE" and (
            rec.get("coverage") != "COVERED" or passed != total
            or len(failed_rules) != 0 or rec.get("proofLevel") != 5):
        return fail("attestation claims RECOVERABLE without full rule pass / proof level 5")
    sig = rec.get("signature") if isinstance(rec.get("signature"), dict) else {}
    if not sig.get("value") or sig.get("alg") != "ed25519":
        return fail("unsigned attestation record")
    if not canonical_b64(sig.get("value")):
        return fail("non-canonical base64 signature")
    expected_fp = hashlib.sha256(base64.b64decode(pub_b64)).hexdigest()
    verifier = rec.get("verifier") if isinstance(rec.get("verifier"), dict) else {}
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
