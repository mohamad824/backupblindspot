#!/usr/bin/env python3
# Independent verifier for the recorded live 90.3 export bundle
# (docs/recorded-live-90-3/bundle.json). Deliberately does NOT import the
# app engine or the Node verifier: canonical JSON, the credit/score/
# ceiling arithmetic (exact Decimal, half-up rounding like JS toFixed)
# and the verdict rule are re-implemented here, and the recorded facts
# (counts, credits, permission residuals, certificate prefix, export
# timestamp, honest labels) are pinned in this file, so tampering is
# rejected even if the bundle checksum is recomputed.
# Usage: python3 connector/verify-recorded-live-90-3.py [bundle.json]
import hashlib
import json
import sys
from decimal import Decimal, ROUND_HALF_UP

WEIGHTS = {"data": 30, "configuration": 15, "permission": 20,
           "workflow": 15, "user": 10, "dependency": 10}
EXPECTED = {
    "schema": "backupblindspot.recorded-live-export-bundle/v1",
    "sourceLabel": "recorded-live-export",
    "exportedAt": "2026-12-21T23:55:16.618Z",
    "score": 90.3, "verdict": "RECOVERY PARTIALLY PROVEN",
    "verdictTier": "PARTIALLY_PROVEN", "honestCeiling": 93.7,
    "certificateHashPrefix": "437aca17",
    "components": {
        "data": {"status": "CHANGED", "credit": 0.7813, "sourceCount": 64,
                 "restoredCount": 64,
                 "counts": {"identical": 37, "changed": 26, "missing": 1,
                            "extra": 1}},
        "configuration": {"status": "IDENTICAL", "credit": 1,
                          "sourceCount": 101, "restoredCount": 101,
                          "counts": {"identical": 101, "changed": 0,
                                     "missing": 0, "extra": 0}},
        "permission": {"status": "CHANGED", "credit": 0.99,
                       "sourceCount": 715, "restoredCount": 715,
                       "counts": {"identical": 712, "changed": 3,
                                  "missing": 0, "extra": 0},
                       "changedResiduals": [
                           "KAN Simplified Permission Scheme",
                           "SAM1 Simplified Permission Scheme",
                           "SRT2 Simplified Permission Scheme"]},
        "workflow": {"status": "IDENTICAL", "credit": 1, "sourceCount": 22,
                     "restoredCount": 22,
                     "counts": {"identical": 22, "changed": 0, "missing": 0,
                                "extra": 0}},
        "user": {"status": "CHANGED", "credit": 0.7054, "sourceCount": 43,
                 "restoredCount": 56,
                 "counts": {"identical": 38, "changed": 3, "missing": 2,
                            "extra": 15}},
        "dependency": {"status": "IDENTICAL", "credit": 1, "sourceCount": 7,
                       "restoredCount": 7,
                       "counts": {"identical": 7, "changed": 0, "missing": 0,
                                  "extra": 0}},
    },
}


def _js_number(v):
    if v == 0:
        return "0"
    return repr(v)


def canonical(v):
    if v is None or isinstance(v, bool):
        return json.dumps(v, ensure_ascii=False, separators=(",", ":"))
    if isinstance(v, int):
        return str(v)
    if isinstance(v, float):
        if v.is_integer():
            return str(int(v))
        return _js_number(v)
    if isinstance(v, str):
        v.encode("utf-8")
        return json.dumps(v, ensure_ascii=False, separators=(",", ":"))
    if isinstance(v, list):
        return "[" + ",".join(canonical(x) for x in v) + "]"
    if isinstance(v, dict):
        keys = sorted(v, key=lambda k: k.encode("utf-16-be", "surrogatepass"))
        return "{" + ",".join(canonical(k) + ":" + canonical(v[k])
                              for k in keys) + "}"
    raise ValueError(f"canonical: unsupported type {type(v).__name__}")


def _round(value, places):
    quantum = Decimal(1).scaleb(-places)
    return Decimal(value).quantize(quantum, rounding=ROUND_HALF_UP)


def _credit(c):
    if c["status"] == "IDENTICAL":
        return Decimal(1)
    denom = max(c["sourceCount"], c["restoredCount"], 1)
    raw = (Decimal(2 * c["counts"]["identical"] + c["counts"]["changed"])
           / Decimal(2 * denom))
    return min(Decimal("0.99"), _round(raw, 4))


def verify_recorded_live(bundle):
    problems = []

    def fail(m):
        problems.append(m)

    if not isinstance(bundle, dict):
        return {"ok": False, "problems": ["bundle is not an object"]}
    body = {k: v for k, v in bundle.items() if k != "canonicalSha256"}
    try:
        derived_hash = hashlib.sha256(canonical(body).encode()).hexdigest()
    except (ValueError, UnicodeEncodeError):
        derived_hash = None
    if derived_hash != bundle.get("canonicalSha256"):
        fail("canonicalSha256 mismatch (tampered)")
    for k in ("schema", "sourceLabel", "exportedAt", "score", "verdict",
              "verdictTier", "honestCeiling"):
        if bundle.get(k) != EXPECTED[k]:
            fail(f"{k} {bundle.get(k)!r} != recorded {EXPECTED[k]!r}")
    cert = bundle.get("certificate") or {}
    if cert.get("hashPrefix") != EXPECTED["certificateHashPrefix"]:
        fail("certificate hashPrefix != recorded 437aca17")
    if cert.get("fullHashIncluded") is not False:
        fail("certificate.fullHashIncluded must stay false (prefix only shipped)")
    export = bundle.get("itemLevelExport") or {}
    if export.get("exportedAt") != EXPECTED["exportedAt"] or \
            export.get("itemListsComplete") is not True:
        fail("itemLevelExport must record the live export timestamp with "
             "itemListsComplete=true")
    raw = bundle.get("rawManifests") or {}
    if raw.get("included") is not False or raw.get("fabricated") is not False:
        fail("rawManifests must stay included=false, fabricated=false "
             "(not shipped, never invented)")
    shot = bundle.get("screenshot90_3") or {}
    if shot.get("status") != "pending-browser-video" or \
            shot.get("included") is not False:
        fail("screenshot90_3 must stay pending-browser-video, included=false")
    if bundle.get("captureComplete") is not True or \
            bundle.get("unverifiedComponents") != []:
        fail("capture must be complete with zero UNVERIFIED components")

    comps = bundle.get("components") or []
    by_name = {c.get("component"): c for c in comps if isinstance(c, dict)}
    credits = {}
    derived_score = Decimal(0)
    all_identical = True
    for name, weight in WEIGHTS.items():
        c = by_name.get(name)
        e = EXPECTED["components"][name]
        if not c:
            fail(f"component {name} missing")
            continue
        if c.get("weight") != weight:
            fail(f"{name} weight != {weight}")
        for k in ("status", "credit", "sourceCount", "restoredCount"):
            if c.get(k) != e[k]:
                fail(f"{name} {k} {c.get(k)!r} != recorded {e[k]!r}")
        counts = c.get("counts") or {}
        for k in ("identical", "changed", "missing", "extra"):
            if counts.get(k) != e["counts"][k]:
                fail(f"{name} counts.{k} {counts.get(k)!r} != recorded "
                     f"{e['counts'][k]}")
        if "changedResiduals" in e and \
                c.get("changedResiduals") != e["changedResiduals"]:
            fail(f"{name} changedResiduals != recorded KAN/SAM1/SRT2 "
                 "Simplified Permission Scheme")
        if counts.get("identical", 0) + counts.get("changed", 0) + \
                counts.get("missing", 0) != c.get("sourceCount"):
            fail(f"{name} sourceCount != identical+changed+missing")
        if counts.get("identical", 0) + counts.get("changed", 0) + \
                counts.get("extra", 0) != c.get("restoredCount"):
            fail(f"{name} restoredCount != identical+changed+extra")
        derived = _credit(c) if counts else None
        credits[name] = float(derived) if derived is not None else None
        if derived is None or float(derived) != c.get("credit"):
            fail(f"{name} credit {c.get('credit')} not re-derivable from "
                 f"counts (derived {derived})")
        if c.get("status") != "IDENTICAL":
            all_identical = False
        derived_score += Decimal(weight) * (derived or Decimal(0))
        manifest = bundle.get("manifestCounts") or {}
        if (manifest.get("source") or {}).get(name) != c.get("sourceCount") \
                or (manifest.get("restored") or {}).get(name) \
                != c.get("restoredCount"):
            fail(f"manifestCounts disagree with {name} component counts")

    derived_score = _round(derived_score, 1)
    if not all_identical:
        derived_score = min(derived_score, Decimal("99.9"))
    if bundle.get("score") != float(derived_score):
        fail(f"score {bundle.get('score')} not re-derivable "
             f"(derived {derived_score})")
    derived_tier = ("IDENTICAL" if all_identical else
                    "PARTIALLY_PROVEN" if derived_score >= 70
                    else "NOT_PROVEN")
    if bundle.get("verdictTier") != derived_tier:
        fail(f"verdictTier {bundle.get('verdictTier')} != derived "
             f"{derived_tier}")

    derived_ceiling = None
    d, p, u = by_name.get("data"), by_name.get("permission"), by_name.get("user")
    if d and p and u and d.get("counts"):
        dc = d["counts"]
        denom = max(d["sourceCount"],
                    d["restoredCount"] - dc["extra"] + dc["missing"], 1)
        data_ceiling = min(Decimal("0.99"), _round(
            Decimal(2 * dc["identical"] + dc["changed"] + dc["missing"])
            / Decimal(2 * denom), 4))
        derived_ceiling = _round(
            derived_score
            + Decimal(WEIGHTS["permission"]) * (1 - Decimal(str(credits["permission"])))
            + Decimal(WEIGHTS["user"]) * (1 - Decimal(str(credits["user"])))
            + Decimal(WEIGHTS["data"]) * (data_ceiling - Decimal(str(credits["data"]))), 1)
        if bundle.get("honestCeiling") != float(derived_ceiling):
            fail(f"honestCeiling {bundle.get('honestCeiling')} not "
                 f"re-derivable (derived {derived_ceiling})")

    return {"ok": not problems, "problems": problems,
            "score": bundle.get("score"),
            "derivedScore": float(derived_score),
            "verdict": bundle.get("verdict"),
            "verdictTier": bundle.get("verdictTier"),
            "honestCeiling": bundle.get("honestCeiling"),
            "derivedCeiling": float(derived_ceiling)
            if derived_ceiling is not None else None,
            "credits": credits,
            "certificateHashPrefix": cert.get("hashPrefix"),
            "canonicalSha256": derived_hash,
            "sourceLabel": bundle.get("sourceLabel"),
            "verifier": "python-independent"}


if __name__ == "__main__":
    path = sys.argv[1] if len(sys.argv) > 1 \
        else "docs/recorded-live-90-3/bundle.json"
    with open(path) as f:
        result = verify_recorded_live(json.load(f))
    print(json.dumps(result, indent=2))
    sys.exit(0 if result["ok"] else 1)
