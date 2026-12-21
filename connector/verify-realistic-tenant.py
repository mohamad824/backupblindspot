#!/usr/bin/env python3
"""Independent verifier for the realistic-tenant replica evidence bundle.

No shared code with the Node engine: recomputes the canonical SHA-256
checksum, re-derives both scores from component credits x weights,
checks calibration counts, empty pre-state, honest labels, and that the
raw restore stays below 80 while remediation crosses it without
claiming live recovery. Tampering any field fails.
Usage: python3 connector/verify-realistic-tenant.py [bundle.json]
"""
import hashlib, json, sys

def canonical(v):
    if v is None: return "null"
    if isinstance(v, bool): return "true" if v else "false"
    if isinstance(v, (int, float)):
        return str(int(v)) if float(v).is_integer() else repr(v)
    if isinstance(v, str): return json.dumps(v, ensure_ascii=False)
    if isinstance(v, list): return "[" + ",".join(canonical(x) for x in v) + "]"
    return "{" + ",".join(json.dumps(k, ensure_ascii=False) + ":" + canonical(v[k])
                           for k in sorted(v)) + "}"

def main(path="docs/realistic-tenant/evidence-bundle.json"):
    b = json.load(open(path))
    problems = []
    body = {k: v for k, v in b.items() if k != "checksum"}
    digest = hashlib.sha256(canonical(body).encode()).hexdigest()
    if digest != b.get("checksum"): problems.append("checksum mismatch (tampered)")
    if b.get("productionEvidence") is not False: problems.append("productionEvidence must be false")
    if "not live evidence" not in b.get("label", ""): problems.append("replica label missing")
    if not b["preState"]["verifiedEmpty"] or any(b["preState"]["counts"].values()):
        problems.append("target pre-state not verified empty")
    cal = b["calibration"]
    for k, want in [("configuration",101),("permission",585),("user",40),
                    ("dependency",7),("workflow",4),("projects",4),("spaces",5)]:
        if cal.get(k) != want: problems.append(f"calibration {k} != {want}")
    for phase in ("raw", "remediated"):
        comps = b[phase]["components"]
        if set(comps) != {"data","configuration","permission","workflow","user","dependency"}:
            problems.append(f"{phase}: component set incomplete")
        derived = round(sum(c["credit"] * c["weight"] for c in comps.values()), 1)
        if derived != b[phase]["score"]:
            problems.append(f"{phase}: score {b[phase]['score']} != derived {derived}")
        if b[phase]["unverifiedComponents"]:
            problems.append(f"{phase}: unverified components remain")
        # Replica phases score >=70 with zero UNVERIFIED, so the tier is
        # PARTIALLY PROVEN (labelled replica, never RECOVERABLE/live).
        if "RECOVERY PARTIALLY PROVEN" not in b[phase]["verdict"]:
            problems.append(f"{phase}: verdict must be RECOVERY PARTIALLY PROVEN tier")
    if not b["raw"]["score"] < 80: problems.append("raw restore must stay below 80")
    if not 80 <= b["remediated"]["score"] < 100:
        problems.append("remediated must cross 80 without laundering to 100")
    sub = b["dataSubCounts"]["source"]
    for kind in ("issue","comment","attachment","relation","page"):
        if not sub.get(kind): problems.append(f"data sub-count missing: {kind}")
    if "51.1" not in b["liveBoundary"] or "66.4" not in b["liveBoundary"]:
        problems.append("live boundary (51.1 / 66.4) missing")
    ok = not problems
    print(json.dumps({"ok": ok, "problems": problems,
                      "rawScore": b["raw"]["score"],
                      "remediatedScore": b["remediated"]["score"],
                      "checksum": b.get("checksum")}, indent=2))
    return 0 if ok else 1

if __name__ == "__main__":
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else
                  "docs/realistic-tenant/evidence-bundle.json"))
