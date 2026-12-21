#!/usr/bin/env python3
"""Independent verifier for the proven narrow-scope operator drill bundle.

No shared code with the Node engine: recomputes the canonical SHA-256
checksum (JS number/string canonicalization reimplemented here),
re-derives the scope fingerprint and receipt hash from first
principles, re-derives the semantic-diff score from component
credits x weights, and checks the honest label, exact PRV1/PRV scope,
productionEvidence=false, full-tenant boundary (69.5/100 RECOVERY
NOT PROVEN), verdict 23/23 proof 5, measured RTO/RPO within target
and matching the signed drill item, timestamp order, and counts
before == after. Tampering any field fails the checksum; tampering
the verdict and fixing the checksum still fails the verdict checks.
Usage: python3 connector/verify-proven-scope-drill.py [evidence-bundle.json]
"""
import hashlib, json, sys
from datetime import datetime

LABEL = ("operator drill dataset, isolated empty target, "
         "not live tenant data, not Atlassian/vendor restore")
WEIGHTS = {"data": 30, "configuration": 15, "permission": 20,
           "workflow": 15, "user": 10, "dependency": 10}


def js_number(v):
    """Format a number exactly as JS JSON.stringify does."""
    if isinstance(v, int):
        return str(v)
    if v == int(v) and abs(v) < 1e21:
        return str(int(v))
    s = repr(v)
    if "e" not in s and "E" not in s:
        return s
    mantissa, exp = s.lower().split("e")
    exp = int(exp)
    if -6 <= exp < 21:  # JS uses decimal notation in this range
        return f"{v:.15f}".rstrip("0").rstrip(".") if exp < 0 else \
            f"{v:.1f}".rstrip("0").rstrip(".")
    sign = "+" if exp >= 0 else "-"
    return f"{mantissa}e{sign}{abs(exp)}"


def canonical(v):
    if v is None:
        return "null"
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (int, float)):
        return js_number(v)
    if isinstance(v, str):
        return json.dumps(v, ensure_ascii=False)
    if isinstance(v, list):
        return "[" + ",".join(canonical(x) for x in v) + "]"
    return "{" + ",".join(
        json.dumps(k, ensure_ascii=False) + ":" + canonical(v[k])
        for k in sorted(v) if v[k] is not None or k in v) + "}"


def digest(v):
    return hashlib.sha256(canonical(v).encode()).hexdigest()


def parse_ts(s):
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def main(path="docs/proven-scope-drill/evidence-bundle.json"):
    b = json.load(open(path))
    problems = []
    body = {k: v for k, v in b.items() if k != "checksum"}
    if digest(body) != b.get("checksum"):
        problems.append("checksum mismatch (tampered)")
    if b.get("schema") != "backupblindspot.proven-scope-drill/v1":
        problems.append("unknown schema")
    if b.get("label") != LABEL:
        problems.append("honest operator-drill label missing or relabelled")
    if b.get("productionEvidence") is not False:
        problems.append("productionEvidence must be false")
    scope = b.get("scope", {})
    if scope.get("projects") != ["PRV1"] or scope.get("spaces") != ["PRV"]:
        problems.append("scope is not exactly PRV1/PRV")
    full = b.get("fullTenant", {})
    if full.get("score") != 69.5 or full.get("verdict") != "RECOVERY NOT PROVEN":
        problems.append("full-tenant boundary (69.5/100 RECOVERY NOT PROVEN) missing")
    if "PRIVATE KEY" in json.dumps(b):
        problems.append("private key material present in bundle")

    v = b.get("verdict", {})
    if (v.get("coverage") != "COVERED" or v.get("recovery") != "RECOVERABLE"
            or v.get("overall") != "RECOVERABLE — PROVEN BY DRILL"
            or v.get("proofLevel") != 5 or v.get("passed") != 23
            or v.get("total") != 23 or v.get("failedRules")):
        problems.append("verdict is not COVERED/RECOVERABLE 23/23 proof 5")
    rules = v.get("rules", [])
    if len(rules) != 23 or any(r.get("pass") is not True for r in rules):
        problems.append("rule list is not 23 passing rules")

    # Scope fingerprint re-derived: sha256(canonical({tenantId, projects,
    # spaces, surfaces})) with sorted unique lists, as the engine defines it.
    fp = digest({"tenantId": scope.get("tenantId"),
                 "projects": sorted(set(scope.get("projects", []))),
                 "spaces": sorted(set(scope.get("spaces", []))),
                 "surfaces": sorted(set(scope.get("surfaces", [])))})
    if fp != b.get("fingerprint"):
        problems.append("scope fingerprint does not re-derive from scope")

    receipt = b.get("receipt", {})
    rbody = {k: val for k, val in receipt.items() if k != "hash"}
    if digest(rbody) != receipt.get("hash"):
        problems.append("receipt hash mismatch (tampered)")
    if (receipt.get("overall") != v.get("overall")
            or receipt.get("passed") != 23
            or receipt.get("fingerprint") != b.get("fingerprint")):
        problems.append("receipt does not match verdict/fingerprint")

    m, t = b.get("measured", {}), b.get("targets", {})
    if not (0 <= m.get("rtoHours", -1) <= t.get("rtoHours", -1)):
        problems.append("measured RTO exceeds target")
    if not (0 <= m.get("rpoHours", -1) <= t.get("rpoHours", -1)):
        problems.append("measured RPO exceeds target")
    item = (b.get("record", {}).get("drillEvidence", {})
            .get("payload", {}).get("items", [{}])[0])
    if (item.get("measuredRtoHours") != m.get("rtoHours")
            or item.get("measuredRpoHours") != m.get("rpoHours")):
        problems.append("measured RTO/RPO do not match signed drill item")
    if item.get("scopeFingerprint") != b.get("fingerprint"):
        problems.append("drill scope fingerprint mismatch")
    prov = item.get("bundleProvenance", {})
    if prov.get("productionEvidence") is not False \
            or prov.get("targetKind") != "isolated-empty":
        problems.append("drill provenance not isolated-empty/productionEvidence=false")

    diff = b.get("semanticDiff", {})
    comps = diff.get("components", [])
    if {c.get("component") for c in comps} != set(WEIGHTS):
        problems.append("semantic diff component set incomplete")
    derived = round(sum(c["credit"] * WEIGHTS[c["component"]]
                        for c in comps), 1) if comps else None
    if derived != diff.get("score") or diff.get("score") != 100 \
            or diff.get("complete") is not True:
        problems.append(f"semantic diff score {diff.get('score')} != derived {derived} (must be identical 100)")
    if any(c.get("status") != "IDENTICAL" for c in comps):
        problems.append("semantic diff components not all IDENTICAL")
    if diff.get("unverifiedComponents") or diff.get("missingComponents"):
        problems.append("semantic diff has unverified/missing components")

    counts = b.get("counts", {})
    if counts.get("before") != counts.get("after"):
        problems.append("counts before/after differ")
    after = counts.get("after", {})
    if after.get("projects") != 1 or after.get("spaces") != 1 \
            or not after.get("issues") or not after.get("pages") \
            or not after.get("attachments"):
        problems.append("restored counts do not cover PRV1/PRV dataset")

    ts = b.get("timestamps", {})
    try:
        order = [parse_ts(ts[k]) for k in
                 ("exportedAt", "drillStartedAt", "drillCompletedAt", "checkedAt")]
        if order != sorted(order):
            problems.append("timestamp order violated")
    except Exception:
        problems.append("timestamps unparseable")

    ok = not problems
    print(json.dumps({"ok": ok, "problems": problems,
                      "verdict": v.get("overall"),
                      "passed": v.get("passed"), "total": v.get("total"),
                      "fingerprint": b.get("fingerprint"),
                      "receiptHash": receipt.get("hash"),
                      "checksum": b.get("checksum"),
                      "measuredRtoHours": m.get("rtoHours"),
                      "measuredRpoHours": m.get("rpoHours")}, indent=2))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else
                  "docs/proven-scope-drill/evidence-bundle.json"))
