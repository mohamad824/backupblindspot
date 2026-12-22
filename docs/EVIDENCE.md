# Evidence

- Live inventory: official Jira project search + Confluence space list,
  exhaustive pagination (incomplete pagination fails closed).
- Signed evidence gate: digest vs payload, Ed25519/HMAC, registered
  connector + kind authorization, site subject, freshness, nonce/expiry,
  completeness itemCount.
- Judge Demo scenarios labelled DEMO-SCENARIO in UI and receipt.
- Tests + audit CI: see AUDIT-REPORT.md. MCP endpoint is OAuth-protected;
  authenticated external tools/list verified live 19 Dec 2026 (see final
  entry below).

## Progress 19 Dec 2026
- App registered f972ab98-d394-4a4d-8b8b-2ac83a7b32a3, lint clean, deployed
  development+production v2.0.0, installing Jira+Confluence on
  freshmandate.atlassian.net and one-atlas-h3p9x.atlassian.net.
- Tests 54/54 local. Secret scan clean.
- MCP endpoint unauthenticated POST 401 (OAuth-protected); authenticated
  external tools/list NOT proven, not claimed.
- GitHub repo creation rate-limited ("too many repositories, too quickly");
  local commits ready to push. Privacy repo same blocker.
- Distribution/installation link: browser-only, pending parent agent.
- Nilai: desain 9,2/10; implementasi aktual 8,0/10 sejauh bukti di atas
  (live UI/Rovo proof + GitHub CI + installation link belum terbukti).
- 19 Dec retry: GitHub repo creation still rate-limited ("too many
  repositories, too quickly") for backupblindspot; privacy page prepared
  at privacy/index.html ready to publish when limit clears.
- Forge install list verified: development+production v2 up-to-date,
  Jira+Confluence on freshmandate.atlassian.net and
  one-atlas-h3p9x.atlassian.net. Lint clean. Tests 54/54.
- MCP endpoint unauthenticated POST 401 re-verified.
- Distribution/installation link + live UI/Rovo proof: browser-only,
  pending parent agent. Video held by Zul, untouched.
- GitHub public https://github.com/mohamad824/backupblindspot pushed;
  privacy https://mohamad824.github.io/backupblindspot-privacy/ HTTP 200.
  First CI failed only Gitleaks root-commit parent range; tests passed.
- Distribution: Sharing with anyone (M Zul, support email, privacy URL,
  stores personal data No). Installation link click-tested 19 Dec 2026:
  Get BackupBlindspot / By M Zul, Jira+Confluence, Get app (not clicked).
  Signed link kept in submission draft only, not in public repo.
- Live UI proof: production v3.0.0 Up to date on enterprise demo site,
  global page tagline + Live inventory check + Judge Demo Mode visible.
- Rovo live proof: agent answered "Are we actually recoverable?" with
  UNVERIFIED / UNVERIFIED, Coverage != Recoverable, Metadata is not Proof.
- CI audit run 50441703697 success. Video held by Zul, untouched.
- Nilai implementasi aktual naik ke 8,5/10 (GitHub CI hijau, installation
  link teruji, Rovo live terbukti; MCP external + restore nyata belum).

- 19 Dec critical fixes (policy v2): atomic nonce anti-replay
  (FAIL_IF_EXISTS, exact re-evaluation idempotent, different payload/record
  rejected), strict ISO timestamp validation (invalid/future/stale fail
  closed), admin-enrolled tenant-bound connector trust with demo/production
  separation, coverage status allowlist with duplicate/unknown rejection,
  tenant-bound scope fingerprint, atomic child-claim receipt chain with
  distributed fork/orphan tests. Tests 49/49. No real vendor drill run;
  authenticated external MCP tools/list still not proven. Video held.

- 19 Dec Rovo/receipt persistence fixes: action principal normalized from
  context.principal.accountId (UI resolver context.accountId and platform
  payload.context.accountId fallbacks; model inputs never trusted), tenant
  from cloudId/installation/installContext, BB-LIVE-CHECK site-shared for
  authenticated same-tenant principals with owner-only overwrite. Receipt
  append now read-back-verifies persisted claim+body (dropped write fails
  loudly), empty chain is NOT verified, orphan legacy head recovers from
  genesis, first demo verify seeds one labelled DEMO-SCENARIO receipt and
  reads it back. Tests 61/61, lint clean. Video held.
- Deployed development+production v3.1.0, all 4 installations Up-to-date,
  CI audit run 50445742859 success. Installation link in draft predates
  v3 scopes: regenerate + click-test in browser before submit; do not
  treat the stored link as final until then.

- Final sync 19 Dec 2026 (supersedes pending/regenerate notes above):
  v3.1.0 live-verified in browser on one-atlas-h3p9x.atlassian.net — live
  inventory 25 Jira projects + 12 Confluence spaces, Coverage UNVERIFIED /
  Recovery UNVERIFIED (no signed evidence, fail-closed), receipt chain
  VERIFIED (integrity only) with 1 receipt; Rovo agent answered
  UNVERIFIED/UNVERIFIED via check_backup_coverage. Final installation link
  regenerated and click-tested (Get BackupBlindspot / By M Zul, Jira +
  Confluence, Get app not clicked); full signed link stored only in the
  submission draft, never in this public repo or reports. Tests 61/61,
  lint clean. Video still HELD by Zul; not submitted. Authenticated
  external MCP tools/list and real vendor restore still not proven.
- 19 Dec 2026 kekurangan follow-up: restore-drill harness
  (connector/restore-drill.mjs) run for real on a synthetic export bundle:
  backup -> empty target -> recount/rehash, all matched (15 files), signed
  drill evidence + public key committed under docs/drill-evidence/,
  ephemeral private key discarded. Independent verifier
  (connector/verify-evidence.mjs, no engine import) verified it ok:true;
  tests prove engine/verifier agreement and joint forgery rejection.
  Tests 65/65. Still NOT proven: real vendor (Rewind/Revyz/HYCU) or
  Atlassian restore (no credentials; Forge cannot access Backup
  Management APIs), other-organization user validation, authenticated
  external MCP tools/list. MCP new variable for next attempt: protected-
  resource metadata now lists app scopes (read:jira-work, read:space:
  confluence, read:all:twg, ...); retry OAuth with RFC 8707 resource=
  parameter + scope subset matching the manifest, then tools/list.
  Consent step needs browser; not claimed until tools/list returns.
  Video still HELD by Zul.
- 19 Dec 2026 MCP sync (supersedes every "tools/list not proven" note
  above): root cause of the empty consent site picker was the per-
  installation admin toggle — "Expose tools to MCP-compatible apps" is
  off by default and consent only lists sites where it is on. Toggle
  Enabled for the production installation (one-atlas-h3p9x, Jira +
  Confluence, single setting). Authenticated external MCP then proven
  via Dynamic Client Registration (DCR) OAuth: initialize + tools/list
  returned exactly the 4 manifest tools — check_backup_coverage,
  explain_blindspot, list_uncovered_surfaces, request_restore_drill.
  No token/code recorded here or in the repo. Still NOT proven: real
  vendor/Atlassian restore, other-organization user validation. Video
  still HELD by Zul; not submitted.

## 19 Dec 2026 — 3 fitur terkuat (Semantic Validator, Attestation, Drift Monitor)
- Semantic Restore Validator (policy v3): drill_contents_validated kini
  menuntut detail semantik per-check (referential integrity, registry
  permission/workflow/status, metadata, duplicate); boolean saja ditolak,
  registry absen = checked=false fail-closed. Harness menjalankan validator
  atas bundle hasil restore. Demo semantic-orphan verdict turun.
- Recovery Attestation Record: record pemeriksaan portabel, ditandatangani
  di luar Forge oleh verifier, diverifikasi independen; bukan jaminan
  pemulihan. Resolver `attestation` + UI.
- Evidence Drift Monitor: deteksi downgrade vs receipt sebelumnya, forecast
  expiry evidence/backup/drill, alert Jira ter-dedupe per downgrade.
  On-demand; scheduledTrigger ditunda pasca-submit (hindari major manifest
  + invalidasi installation link).
- Tes 76/76, lint bersih, deploy development v3.2.0 + production v3.3.0
  (minor saja, tanpa perubahan scope/modul manifest), 4 instalasi
  Jira+Confluence Up-to-date. Video tetap HELD, belum submit.

## 19 Dec 2026 — kekurangan follow-up (kecuali video/submit)
- Signed recovery dependency graph (policy v4, 21 rules): typed nodes,
  requires edges, blocked/unverified propagation, cycle detection,
  topological recovery order, orphan core rejected. Self-declared
  dependencies no longer count as ready. Signer:
  connector/sign-dependency-graph.mjs. Commit b48b26c, CI success.
- Restore harness v2: .zip export + zip-slip rejection, attachment
  manifest bytes+sha256, users/groups/automation/app-data counts, RPO from
  export.json. Synthetic labelled export generator; drill run on synthetic
  zip (8/5/120/40/10, manifest 10/10, semantic ok), signed evidence
  docs/drill-evidence-v2/, verified by Node AND Python independent
  verifiers (no shared code). Fresh clone 81/81. Commit 57e2391, CI success.
  Still NOT vendor/Atlassian restore, NOT other-organization validation.
- Terms of Service published:
  https://mohamad824.github.io/backupblindspot-privacy/terms.html HTTP 200
  (privacy repo commit b6b3275). The URL was entered and saved in the
  Atlassian Developer Console Distribution controls on 19 Dec 2026; the
  console confirmed “Distribution controls updated” and the value persisted
  after reload. No new installation link was generated.
- Daily scheduled Evidence Drift Monitor: scheduledTrigger deployed
  development v3.3.0 then production v3.4.0 — minor only, no new scopes,
  installation link unaffected (re-click before submit). Scheduled run
  reads inventory/graph asApp, tenant production records only, deduplicated
  alerts. First scheduled execution not yet observed (daily interval).
- Tes 81/81, lint bersih. Video tetap HELD, belum submit.

## Audit-fix round (19 Dec 2026, policy v5, 23 rules, 113/113 tests)
- Semantic validator: missing required references (page spaceKey,
  attachment issueKey, issue projectKey/status, project
  permissionScheme/workflow) are violations; absent collections/registries
  checked=false fail-closed.
- Drift monitor: alert events per kind with severity (verdict-downgrade /
  evidence-expired critical, new-critical-failure / scope-drift high,
  evidence-expiring warning), alerting even without verdict-rank change;
  dedupe per kind+identity in the monitor (scheduled + on-demand).
  Scheduled comment synced: scheduledTrigger IS deployed (daily).
- Dependency scope reconciliation: signed graph must declare
  projects/spaces scope, reconciled exactly against live inventory.
- Recovery Evidence Reconciliation: live inventory vs signed
  coverage/dependency evidence vs drill (fingerprint + restored counts);
  discrepancies named, RECOVERABLE requires reconciled.
- Python verifier enforces engine policy (not signature only) and
  attestation verification; Node/Python/engine agree on policy-invalid
  signed evidence rejection (tested).
- Attestation verifier identity bound to keyId + SHA-256 key fingerprint
  inside the signed body; wrong-key presentation rejected by engine and
  both independent verifiers.
- Deploy development v3.4.0 + production v3.6.0 (minor only, no new
  scopes/modules; installations Up-to-date). Lint bersih.
- Video tetap HELD, belum submit. Restore vendor/Atlassian nyata dan
  validasi organisasi lain tetap belum terbukti.

## Audit round 2 (19 Dec 2026)
- OSV: dependency overrides updated; OSV API batch over lockfile: 0 vulnerable packages. CI OSV-Scanner now blocking (continue-on-error removed).
- Scope-drift alert identity carries old->new fingerprint; successive drifts dedupe separately.
- Remediation owner derives from signed dependency graph runbook node, not self-declared record.dependencies.
- Node verifier enforces full engine policy equal to Python verifier (331-mutation parity check, 0 reason mismatches).
- package.json version synced to production 3.6.0. Screenshots: three distinct demo-state images.

## Kekurangan follow-up 19 Dec 2026 sore (kecuali video)
- README stale check: screenshot audit cited 61/61 + v3.1.0, already
  superseded (92/92, v3.6.0 at audit time). Added CI-blocking
  connector/check-consistency.mjs (npm run check:docs): README/AUDIT version
  must equal package.json, test claims consistent, screenshots distinct,
  provenance labels present, synthetic drill labels intact.
- Visual provenance: every result labelled DEMO-SCENARIO / SIGNED DEMO /
  PRODUCTION in UI banner and Rovo/MCP output; demo RECOVERABLE never
  rendered as production proof.
- Sustained-use metrics: aggregate daily counts by provenance kind, no
  identifiers; demo excluded; sustained use claimed only at 7 production
  days. Not yet proven; operational impact unmeasured.
- External validation: still NOT proven (no other organization). Honest
  substitute: docs/EXTERNAL-VALIDATION.md third-party protocol + dual
  independent verifiers + fresh-clone/CI evidence.
- Vendor harness: bundle-origin guard rejects synthetic relabelled as
  vendor/Atlassian; vendor origin requires operator+organization.
  Real vendor/Atlassian restore still NOT proven. Video HELD.
- Tests 113/113.
- Deploy development v3.6.0 + production v3.8.0, minor only, installations Up-to-date.

## Live-tenant snapshot drill + backup-vs-recovery UI (19 Dec 2026 sore)
- New harness connector/live-tenant-snapshot.mjs: live inventory (official
  Jira project search + Confluence v2 spaces, exhaustive pagination,
  fail-closed) -> snapshot bundle -> archive -> EMPTY local target ->
  recount/rehash -> semantic validation -> signed drill evidence.
  Origin `live-tenant-snapshot`, productionEvidence=false, relabelling as
  vendor/Atlassian restore rejected by the origin guard; check:docs guards
  the committed label/provenance.
- Run 19 Dec 2026 on the proven live inventory (one-atlas-h3p9x:
  25 Jira projects, 12 Confluence spaces, counts proven in production UI;
  keys not captured this run and never invented): counts 25/12 -> 25/12,
  6/6 files rehashed identical, semantic validation FAILS CLOSED
  (37 metadata violations from keyless placeholder records;
  permission/workflow/status registries not captured, checked=false).
  Signed evidence + public key in docs/live-tenant-snapshot/ (ephemeral
  private key discarded). Both independent verifiers return
  ok:false "semantic restore validation not ok" — authentic signature,
  recovery NOT proven. NOT a vendor/Atlassian restore, no issue/page
  contents restored; real vendor/Atlassian restore and other-organization
  validation remain unproven.
- UI: "Backup success ≠ Recovery proven" explainer + three-claim lozenges
  (job ran / coverage / drill restored+validated) above every result, and
  per-result recovery-not-proven line below proof 5/5. README states the
  same three-claim distinction.
- Tests 118/118 (5 new live-tenant-snapshot tests). Video v2 built locally,
  held — not uploaded, not submitted.
- Deploy 19 Dec 2026: lint clean, development v3.7.0 + production v3.9.0
  (minor only, no new scopes/modules), 4 installations Up-to-date.

## Restore-evidence boundary + registry capture (19 Dec 2026 malam)
- Akses dicek ulang: Forge tanpa Backup Management API; tidak ada
  kredensial vendor, tidak ada API token operator, tidak ada entitlement
  Atlassian Backup and Restore terbukti — restore vendor/Atlassian nyata
  tidak bisa dijalankan/diklaim dari lingkungan ini. Batas + runbook
  operator: docs/RESTORE-EVIDENCE.md (sumber limit Atlassian resmi:
  backup 30 hari, target kosong, app data Marketplace tidak dibackup).
- Re-verifikasi malam ini: drill-evidence-v2 ok:true di kedua verifier
  independen; live-tenant-snapshot ok:false fail-closed (sesuai desain);
  drill-evidence v1 kini ok:false di bawah policy semantik sekarang
  (superseded v2, jangan dikutip sebagai bukti lolos).
- Rerun segar drill sintetis 19:24 WIB: 23 file, counts sebelum=sesudah
  (8/5/120/40/10), semantic ok, kedua verifier ok:true, kunci efemeral
  dibuang; origin synthetic, productionEvidence=false.
- Harness live-tenant-snapshot diperluas (code-only, production tetap
  v3.9.0, tanpa deploy): capture registry permission-scheme/workflow/
  status + asosiasi permission scheme per proyek via API resmi bila
  kredensial operator ada; kegagalan registry = absen + fail-closed +
  dinamai di provenance, tak pernah diinvent. Tes 121/121.

## Sinkronisasi audit 19 Dec 2026 malam (121/121, v3.9.0)
- docs/AUDIT-REPORT.md: CI run usang 50467972145 diganti run terakhir
  sebelum sinkronisasi ini, 50487044300 success (commit 5961ed7);
  bagian Round 3 dikembalikan ke angka round-3 (113/113, production
  v3.8.0 / development v3.6.0, fix commit 94141dc) — 121/121 + v3.9.0
  hanya di Current state.
- docs/CONNECTORS.md: bagian provenance naik dari v3.8.0/113 ke
  v3.9.0/121 dan kini memuat provenance live-tenant snapshot
  (origin live-tenant-snapshot, productionEvidence=false, counts-only
  fail-closed, registry capture code-only, bukan vendor/Atlassian
  restore, tak bisa sendiri menghasilkan RECOVERABLE).
- Deskripsi request_restore_drill di manifest.yml, src/index.js, dan
  frontend diperbaiki: membuat remediation issue bila projectKey
  diberikan, selain itu komentar Jira pada issueKey; tetap tidak
  menjalankan backup/restore dan bukan bukti recoverability.
  Perubahan app ini code-only dalam sinkronisasi ini (tanpa deploy):
  production v3.9.0 live masih wording lama sampai deploy minor
  berikutnya. Guard check:docs diperluas agar ketiga cacat ini
  gagal CI bila berulang. Tes 121/121. Belum submit.

## Audit pra-submit 19 Dec 2026 malam (video publik, belum submit)
- Demo video v3 kini publik di YouTube (4:20, di bawah batas 5 menit):
  https://youtu.be/WkrM4BC6R7s — menggantikan status "video HELD /
  lokal belum upload" di catatan historis di atas.
- Re-verifikasi audit ini: tes 121/121 lolos, `npm run check:docs` ok
  (version 3.9.0, testClaim 121, 3 screenshots distinct). Forge lint
  tidak bisa dijalankan ulang di lingkungan audit ini (CLI belum login,
  NOT_LOGGED_IN); lint bersih terakhir tercatat saat deploy production
  v3.9.0 — tidak diklaim ulang dari audit ini.
- CI GitHub terakhir sebelum audit ini: Independent Audit Pipeline run
  50491241221 success (commit ebcb66a). Repo publik, branch main bersih
  sinkron origin sebelum perubahan sinkronisasi audit ini.
- Kategori Apps for Software Teams, bonus yang diklaim Best Agents -
  Rovo saja (satu submission maks satu Grand + satu Bonus; MCP dan
  Teamwork Graph ada di app dan dijelaskan, bukan bonus terpisah).
  App ID di manifest cocok dengan draft submission; installation link
  bertanda tangan ada di draft (tidak dicetak di repo/laporan, tidak
  digenerate ulang), wajib re-click tepat sebelum submit.
- Masih belum terbukti dan tidak diklaim: restore vendor/Atlassian
  nyata, validasi organisasi lain, first scheduled drift execution,
  sustained use. Belum submit Devpost per audit ini.

## Bukti integrasi Atlassian terkonsolidasi (19 Dec 2026 malam)
- Baru: `docs/ATLASSIAN-INTEGRATION.md` — matriks bukti satu halaman
  (surface manifest, proven live, re-verified headless, not proven),
  dilink dari README dan dijaga `npm run check:docs`.
- Re-verifikasi malam ini tanpa browser: tes 121/121 lolos,
  `check:docs` ok, `node --check` bersih semua src/connector/test,
  manifest konsisten (globalPage/issuePanel/rovo:agent/rovo:skill/
  rovo:mcp/scheduledTrigger + 4 tool yang sama di agent/skill/MCP/
  action, 15 scopes termasuk 5 Teamwork Graph read).
- Endpoint MCP live: POST tanpa auth ke
  `https://mcp.atlassian.com/forge/f972ab98-d394-4a4d-8b8b-2ac83a7b32a3`
  (`tools/list`) → HTTP 401 `invalid_token` + `WWW-Authenticate` ke
  protected-resource metadata; metadata mengembalikan resource,
  authorization server Atlassian, bearer header, `scopes_supported`
  (set default Atlassian, lebih luas dari scope manifest — dinyatakan
  apa adanya). Authenticated `tools/list` tepat 4 tools sudah terbukti
  siang ini (toggle admin Enabled + OAuth DCR); tidak diulang headless
  dan tidak diklaim ulang dari 401.
- Bukti live yang didokumentasikan ulang: inventory 25 Jira projects /
  12 Confluence spaces (UNVERIFIED/UNVERIFIED fail-closed), Rovo agent
  menjawab via `check_backup_coverage`, receipt chain VERIFIED
  (integrity only), Teamwork Graph owner context per hasil.
- Verifier independen: drill-evidence-v2 `ok:true` (Node+Python),
  live-tenant-snapshot `ok:false` semantic fail-closed (Node+Python).
- `forge lint` tetap tidak bisa diulang di lingkungan ini
  (NOT_LOGGED_IN); lint bersih terakhir saat deploy production v3.9.0.
- Jujur belum terbukti: restore vendor/Atlassian nyata, validasi
  organisasi lain, first scheduled drift execution, sustained use.
  Belum submit.

## Kasus blindspot: restore sukses, aplikasi/identitas/konfigurasi tidak pulih (19 Dec 2026 malam, 126/126)
- Skenario Judge Demo baru `restore-succeeds-dependency-missing`
  (**DEMO-SCENARIO**, bukti demo bertanda tangan kunci demo efemeral,
  trustLevel demo di audit — BUKAN restore vendor/Atlassian, BUKAN bukti
  produksi; restore vendor/Atlassian nyata tetap belum terbukti).
  Skenario + tombol UI ada di source repo; production v3.10.0 memuatnya (deploy 19 Dec 2026 malam, instalasi Up-to-date).
- Yang lolos (pemeriksaan restore biasa): backup complete + belum
  kedaluwarsa, 8/8 permukaan kritis covered termasuk marketplaceAppData,
  drill bertanda tangan segar (10 hari), isi hasil restore tervalidasi
  semantik, RTO terukur 3 jam (target 8) / RPO 12 jam (target 24), scope
  fingerprint tidak berubah, dependency scope + evidence reconciliation
  reconciled, `leftBehind` kosong, restore benar-benar teruji.
- Yang tidak ikut pulih (hanya terlihat signed dependency graph, 9 node
  bertipe): `app-asset-register` (instalasi + konfigurasi Marketplace
  app; datanya pulih, aplikasinya tidak terpasang lagi) blocked,
  `idp-sso` (jalur pemulihan admin IdP/SSO eksternal) blocked sehingga
  `identityAdmin` blocked dan `restoreTarget` blocked secara transitif
  (target mensyaratkan jalur identity/admin), `automation-webhook-config`
  (konfigurasi webhook/API automation) unverified.
- Verdict terverifikasi: **COVERED / BLOCKED**, 19/23 rule, gagal tepat
  `dependency_graph_ready`, `dependency_restore_target`,
  `dependency_identity_admin`, `dependency_apps_automation`; blockers
  menamai app-asset-register + idp-sso + propagasinya; recovery order
  backup -> idp-sso -> identityAdmin -> restoreTarget ->
  app-asset-register -> appsAutomation -> runbookOwner ->
  automation-webhook-config -> service. Kontrol identik dengan dependensi
  ready (`proven-by-drill`) = COVERED / RECOVERABLE 23/23, jadi selisih
  verdict persis dependensi yang hilang.
- Tes adversarial baru `test/blindspot-case.test.js` (5 tes; suite kini
  126/126, supersedes angka 121/121 di catatan audit sebelumnya hari
  ini): kasus utama + self-declared ready tidak bisa mengoverride graph
  bertanda tangan, kontrol RECOVERABLE, pemalsuan flip blocked->ready
  tanpa tanda tangan ulang ditolak (`dependency_evidence_signed` gagal,
  tidak pernah RECOVERABLE), menyembunyikan app blocked dengan
  menghilangkan edge tetap menurunkan verdict graph, receipt verdict
  BLOCKED terverifikasi + tamper-evident dan berlabel demo-scenario.
  Reproduksi: `npm test` (atau `node --test test/blindspot-case.test.js`).
- Batas jujur: kasus ini membuktikan mesin verdict menangkap blindspot
  ketika bukti dependensi disuplai (Forge tidak bisa auto-discover app
  terpasang/IdP/API eksternal — graph ditandatangani admin/CMDB).
  Restore vendor/Atlassian nyata, validasi organisasi lain, first
  scheduled drift execution, sustained use tetap belum terbukti.

## Restore honesty round (19 Dec 2026 21:53 WIB, 130/130, production v3.11.0)
- Temuan Zul: restore vendor/Atlassian sungguhan belum terbukti, harness
  masih data ekspor sintetis. Akses dicek ulang 21:53 WIB: env
  `ATLASSIAN_*` = 0, tanpa akun/ekspor vendor, tanpa entitlement org-admin
  Backup and Restore. Tidak ada kredensial baru dibuat, tidak ada klaim
  restore vendor/Atlassian. UI kini menyatakan eksplisit: real
  vendor/Atlassian restore NOT PROVEN + pointer runbook operator
  (docs/RESTORE-EVIDENCE.md).
- Drill dijalankan ulang 21:53 WIB: ekspor sintetis berlabel ->
  target kosong -> counts 23 file / 8 / 5 / 120 / 40 / 10 cocok,
  manifest lampiran 10/10, semantik ok, origin synthetic,
  productionEvidence false; verifier Node + Python `ok:true` pada bukti
  segar dan v2 terkomit; bukti live-tenant snapshot terkomit tetap
  `ok:false` (fail-closed) di kedua verifier.
- Celah nyata jalur operator diperbaiki + tes: bundle zip terbungkus satu
  folder teratas dan array terbungkus REST (`{values:[...]}`) kini
  di-resolve/di-unwrap (sebelumnya lampiran terhitung 0, manifest tak
  diperiksa, semantik lolos vakum atas array kosong); file data rusak
  gagal eksplisit menyebut format; zip-slip backslash/drive ditolak;
  canonical JSON Python kini memformat float kecil persis JS (RPO
  <0,0001 jam sebelumnya gagal digest). Tes 130/130 (4 baru).
- Tetap belum terbukti: restore vendor/Atlassian nyata (akses di atas),
  validasi organisasi lain, first scheduled drift execution, sustained
  use. Belum submit.

## Anti-vacuous-pass round (19 Dec 2026 22:30 WIB, 132/132, production v3.11.0)
- Access recheck: ATLASSIAN_*/FORGE_*/JIRA_*/CONFLUENCE_* absent, forge
  whoami + headless install NOT_LOGGED_IN. Real vendor/Atlassian restore
  NOT PROVEN; fresh clean-site install not performed (needs operator
  Forge login + own clean Jira+Confluence site; exact commands in
  docs/RESTORE-EVIDENCE.md).
- Gap found + closed: semantic gate accepted checkedCount 0 (vacuous
  pass). Engine + Node verifier + Python verifier now enforce
  checkedCount floors vs restored counts and complete 5-collection
  semantic counts reconciled to countsAfter; 2 new adversarial tests,
  suite 132/132. Committed evidence verdicts unchanged; fresh synthetic
  drill 22:32 WIB ok:true both verifiers (synthetic, not vendor).
  Engine floor in repo pending next deploy; production still v3.11.0.

## Koreksi bukti ekspor/restore 20 Dec 2026 (04:41 WIB, 132/132)
- Pengujian berbagai data dijalankan ulang 20 Dec 04:41 WIB: drill sintetis
  v2 (8 proyek, 5 space, 120 issue, 40 page, 10 attachment) verifier Node
  dan Python `ok:true`; snapshot live-tenant (25 proyek Jira, 12 space
  Confluence) `ok:false` semantic fail-closed; tes restore-drill +
  live-tenant-snapshot 18/18 (zip vendor-style, REST-wrapped array, file
  rusak, zip-slip, vacuous pass, target non-kosong, tamper).
- Koreksi klaim: itu bukti pipeline drill dan blindspot detection, BUKAN
  real Atlassian export, clean-site restore, atau restore vendor. Tidak ada
  akun/ekspor vendor, entitlement org-admin Backup and Restore, atau env
  operator pada pengecekan; real vendor/Atlassian restore tetap NOT PROVEN.
  Matriks lima bukti + paket reproducible: docs/REAL-EXPORT-RESTORE-BLINDSPOT.md.
- Devpost BackupBlindspot SUBMITTED 20 Dec 2026 (5/5) dengan installation
  link signed; klaim restore vendor di submission tetap NOT proven.

## Ekspor/restore Atlassian nyata 20 Dec 2026 (04:45–05:29 WIB)
Koreksi atas catatan 04:41 di atas: ekspor Atlassian nyata dari
freshmandate.atlassian.net (Jira SRT2/SVS2 CSV, Confluence SRT2 HTML zip,
SVS2 zip) dan restore Data transfer ke one-atlas-h3p9x.atlassian.net
TERBUKTI — 4 plan Complete, 7 issue Jira (SRT2-1..3, SVS2-1..4) dan
2 ruang Confluence (SRT2, SVS2) terverifikasi independen di tujuan
(JQL 7 of 7, manifest page SVS2 5668865). Blindspot: tujuan tidak
clean murni, file ekspor bukan mekanisme restore, prioritas Low →
"Low (migrated)", Done/Resolution Unresolved, ID halaman Confluence
berubah, indeks migrasi lag, permission/automation/app belum teruji.
Restore vendor dan clean-site murni tetap NOT PROVEN. Detail:
docs/REAL-EXPORT-RESTORE-BLINDSPOT.md.

## Candidate-dependency inference (20 Dec 2026, 140/140, production v3.12.0)
- Undeclared dependencies that leave traces in Forge-visible content are now
  inferred as candidates: external/remote links, non-native Confluence
  macros, app entity-property namespaces, webhook/automation targets, and
  identity/database hints (host/name only; URL paths, queries and
  credentials stripped). Live and scheduled checks scan bounded Jira issue
  search + remote links + issue/project properties and Confluence page
  storage using scopes already held (no new scopes, installation link
  unaffected). Undeclared candidates downgrade `dependency_graph_ready`,
  appear in UI/Rovo/MCP output, blindspots, remediation and the receipt;
  a partial/unavailable scan fail-closes. Judge Demo scenario
  `undeclared-dependency-candidate`: otherwise proven drill drops to
  COVERED / PARTIAL with 3 candidates; clean-scan control stays RECOVERABLE.
- Honest boundary: full auto-discovery remains impossible from Forge (no
  API/scope enumerates installed Marketplace apps, IdP/SSO config, webhooks,
  automation rules, external databases/APIs). Dependencies leaving no trace
  in visible content are still missed; documentation links can over-report
  (confidence + evidence carried for adjudication). Signed per-class
  inventory attestation (08fd0f9) also shipped in this deploy.
- Tests 140/140 (8 new candidate tests), forge lint clean, deployed
  production v3.12.0 + development v3.8.0 20 Dec 2026, installations
  Up-to-date; redeployed same code as production v3.13.0 (Forge minor
  auto-bump) to include the candidateDependencies resolver. Live candidate scan on the real tenant not yet observed in
  UI; inference proven by test suite + demo scenario.

## Vendor restore proven — Rewind KAN-7 → KAN-8 (20 Dec 2026)
- Real vendor restore executed via Rewind: the permanently deleted Jira issue KAN-7 was restored as KAN-8 and
  verified present (summary/status/priority/reporter preserved; key not
  preserved, Created reset). Supersedes all earlier "vendor restore NOT
  PROVEN / no vendor account" notes above (dated history).
- Blindspot scope: one-issue vendor restore != full-tenant RECOVERABLE.
  Confluence restore, pure clean-site, Marketplace app/automation/
  permission/IdP dependencies, other-organization validation: still
  NOT PROVEN. Detail: docs/REAL-EXPORT-RESTORE-BLINDSPOT.md.

## Empty-target drill over real export files (20 Dec 2026, 147/147)
- Real artifacts converted + restored into verified-empty isolated target:
  2 projects, 2 spaces, 7 issues, 12 pages, 1 attachment, 12/12 seed
  markers, counts/rehash/manifest matched. Semantic referential pass
  (7/12/1/24); permission/workflow/status registries absent from export
  files → unchecked → semantic ok:false fail-closed, verdict
  RESTORED-TO-ISOLATED-EMPTY / RECOVERY NOT PROVEN, productionEvidence
  false. Evidence: docs/empty-tenant-drill/ (signed receipt + drill
  evidence, ephemeral key); Python receipt verifier ok:true, both
  evidence verifiers ok:false; 5/5 tamper self-tests detected.
- Pure clean/empty Atlassian tenant restore: still NOT PROVEN (isolated
  directory is not a tenant). Exact operator runbook + Devpost wording:
  docs/EMPTY-TENANT-DRILL.md. Tests 147/147; production v3.13.0 unchanged.

## Semantic Recovery Diff + Recovery Evidence Certificate (20 Dec 2026, 188/188)
- New flagship before/after surface (`src/core/semantic-recovery-diff.js`):
  source vs restored manifest per component (data/configuration/permission/
  workflow/user/dependency) classified IDENTICAL/CHANGED/MISSING/
  UNVERIFIED with semantic field diffs (identity-remapped,
  scheme-value-migrated Low → "Low (migrated)", created-reset, field-lost
  resolution). Absent registry = UNVERIFIED zero credit fail-closed.
  Weighted Recovery Completeness Score never 100 over changed/missing/
  unverified. Hash-chained Ed25519 Recovery Evidence Certificate with
  independent Node+Python verifiers (score re-derived, tamper detected,
  isolated-empty relabel to clean-site refused at build and verify).
- Integration: UI panel + resolver, engine gate over diff summaries in
  signed drill evidence (lost/mutated data/permission fails
  drill_contents_validated; 23 rules unchanged, no new scopes), receipt
  binding, Rovo/MCP explanation, drill harness + empty-target receipt
  embedding, CLI `connector/semantic-recovery-diff.mjs --recorded-real`.
- Recorded-real fixture (documented blindspots only, composite, not a live
  run, not new evidence): score 25/100, RECOVERY NOT PROVEN. Pure
  clean/empty Atlassian tenant restore: still NOT PROVEN. Detail:
  docs/SEMANTIC-RECOVERY-DIFF.md. Tests 188/188 (12 new). Deployed
  production v3.15.0 20 Dec 2026, forge lint clean, installations
  Up-to-date (freshmandate + one-atlas-h3p9x); live UI diff panel not yet
  observed in browser — resolver proven by test suite + CLI, not claimed
  as observed live.

## Recovery Remediation / What-If Engine (20 Dec 2026, local, not deployed)
- `src/core/recovery-remediation.js` derives from a Semantic Recovery
  Diff: exact evidence needed per component to reach IDENTICAL, points
  at stake (recorded-real fixture 75: permission 20, workflow/
  configuration 15, user/dependency 10, data 5), priority roadmap
  (permission > workflow > configuration > user > dependency > data),
  and PROJECTED — NOT PROVEN what-if scores (ladder 25 → 45 → 60 → 75
  → 85 → 95 → 100 conditional on evidence obtained AND re-diff showing
  identity). Actual fixture score/verdict unchanged: 25/100, RECOVERY
  NOT PROVEN; pure clean/empty Atlassian tenant restore still NOT
  PROVEN.
- Anti-laundering: plan has no top-level score/complete/verdict,
  components keep actual status/credit, `diffSummaryOk` rejects plan
  and scenarios, certificates contain no projected fields, plan is
  deep-frozen + hash-bound to the diff (`remediationPlanOk` re-derives;
  raising actual/stripping label/inflating projected detected),
  inflated/verdict-flipped diff input refused. Limits stated in-plan:
  capturing a registry may reveal changed/missing; uncaptured source
  registry not retroactively provable; identity remap not upgradable by
  evidence alone.
- Surfaces: CLI `connector/recovery-remediation.mjs`, diff CLI
  `--remediation`, resolver/UI plan beside the diff (no new scopes).
  Detail: docs/RECOVERY-REMEDIATION.md. Tests 188/188 (11 new).
  Deployed production v3.15.0 20 Dec 2026;
  live UI remediation section not yet observed in browser.

## Automated empty-target capture (20 Dec 2026, 196/196)
- `connector/capture-empty-target.mjs` removes the hand-filled snapshot:
  target cloudId from the site's own tenant_info, exhaustive official-API
  pagination (Jira projects, Confluence spaces, Jira users) plus issue/page
  totals, human account ids SHA-256 hashed, app/other users counted
  separately, operator token env-only and never persisted in artifacts;
  any API failure throws and no partial empty claim is emitted. Snapshot
  feeds the same fail-closed operator-kit gate: READY signs the
  empty-pre-state attestation, REJECTED/UNVERIFIED sign nothing.
  Organization/region/brand-new history remain explicit owner declarations
  (APIs cannot prove them); missing declarations assess UNVERIFIED.
- Tests 196/196 (8 new, mock Atlassian site). Operator-side only, not
  deployed; production v3.15.0 unchanged. Pure clean/empty Atlassian
  tenant restore: still NOT PROVEN — creating the brand-new site and
  executing the restore remain owner steps in a live browser; exact
  one-command capture + checklist in docs/EMPTY-TENANT-DRILL.md.
  tenant_info endpoint shape verified live 20 Dec 2026 against
  one-atlas-h3p9x.atlassian.net (HTTP 200, cloudId present; read-only,
  no empty claim about that non-empty site).

## Brand-new site created + clean-site install (20 Dec 2026)

- New Atlassian site created by owner flow: https://mzul7734.atlassian.net
  (cloudId 9c7b759c-f6e8-4e4b-95c9-f3364fb81f3d via tenant_info HTTP 200),
  Jira Free + Confluence Free, 1 user, no payment method. Initial Jira
  Standard trial was immediately downgraded to Free.
- BackupBlindspot production installed to the brand-new site via Forge CLI:
  Jira install complete, Confluence install complete (existing scopes only,
  manifest/installation link unchanged). Fresh clean-site installation is
  now proven for BackupBlindspot.
- Honest limit: Atlassian onboarding seeded the site (sample KAN project
  KAN-1/KAN-2, one unpublished Confluence draft), so the site is brand-new
  but NOT empty; the empty-pre-state gate would REJECT it. Pure empty-tenant
  restore remains NOT PROVEN. Next: Data transfer copy (SRT2/SVS2) into this
  brand-new site via admin browser proves clean-site copy; a truly empty
  target needs a site created without sample data or owner acceptance of
  the weaker "sample removed" label.

## Bukti tenant trial terkonsolidasi (20 Dec 2026)
- Baru: `docs/TENANT-TRIAL-EVIDENCE.md` — satu catatan lengkap yang bisa
  diverifikasi juri: tenant trial brand-new mzul7734.atlassian.net
  (cloudId 9c7b759c-f6e8-4e4b-95c9-f3364fb81f3d, Jira/Confluence Free,
  instalasi BackupBlindspot terbukti, tetapi site ter-seed KAN-1/KAN-2 +
  draft Confluence sehingga TIDAK kosong dan gate empty-pre-state akan
  REJECT; restore ke site itu belum dieksekusi), data Jira/Confluence
  SRT2/SVS2 + KAN-7→KAN-8, matriks export/restore (ekspor nyata, Data
  transfer 4 plan, vendor Rewind, isolated-empty), semantic validator +
  Semantic Recovery Diff 25/100, dependency verifier (signed graph,
  per-class attestation, candidate inference, COVERED / BLOCKED 19/23),
  serta hasil gagal + berhasil berdampingan. Re-verifikasi segar untuk
  catatan itu: tes 196/196, check:docs ok, verifier Node+Python atas
  bukti terkomit (v2 ok:true; v1/snapshot/empty-tenant ok:false
  fail-closed), receipt Python ok:true RECOVERY NOT PROVEN, tenant_info
  mzul7734 HTTP 200 cloudId cocok. Pure empty-tenant restore tetap
  NOT PROVEN.

## Scheduled trigger audit (20 Dec 2026)

- Wiring verified in repo: `scheduledTrigger` key
  `evidence-drift-monitor`, `interval: day`, function `drift-monitor-fn`,
  handler `index.scheduledDriftMonitor` (deployed production v3.4.0
  19 Dec 2026; current production v3.15.0). Handler runs asApp, no user
  principal, production records only (demo skipped), tenant-filtered,
  receipt + SCHEDULED-PRODUCTION usage day per record, per-kind dedupe.
- Execution evidence attempt: `forge logs -e production -f
  drift-monitor-fn --since 3d` → `NOT_LOGGED_IN` (no Forge credentials
  kept in this environment; `FORGE_EMAIL`/`FORGE_API_TOKEN` unset). The
  Forge CLI has no invoke command for scheduled triggers; a temporary
  webtrigger could invoke the function manually but that is NOT a
  scheduled execution and was not done. **First scheduled execution
  remains NOT observed / NOT claimed** (artefact may exist in the
  installed site's logs/KVS; unread = unclaimed).
- Gaps fixed in repo, **not yet deployed** (production v3.15.0
  unchanged, no version bump until deploy): structured per-run
  `console.log` summary (handler return values are ignored by the
  platform and it previously logged nothing), `alertProjectKey` settable
  via `registerRecord` + preserved on the live record (previously
  unsettable, so scheduled Jira alerts could only pend in KVS),
  per-record error isolation (one failing record aborted the run;
  scheduled invocations are not retried), `timeoutSeconds: 300` on
  `drift-monitor-fn` (55s default vs per-record inventory/graph/candidate
  scan). New `test/scheduled-trigger.test.js` (wiring/context/provenance/
  key shape; local proof only, not a live execution). Tests 200/200.
- To close: with Forge login, run `forge logs -e production -f
  drift-monitor-fn --since 3d` and/or read usage metrics in the UI for a
  SCHEDULED-PRODUCTION day; then `forge deploy -e production` for the
  observability fixes and re-check logs after the next daily run.

## Checklist audit correction + drill rerun (20 Dec 2026 sore)
- **Correction (supersedes every earlier two-issue KAN wording
  above):** the Rewind run restored ONE issue — KAN-7 was backed up,
  permanently deleted, then restored as KAN-8 (summary/marker
  description/status/priority/reporter preserved; key NOT preserved,
  Created reset to restore time). Repo docs, UI text, and the
  recorded-real fixture previously double-counted KAN-7 and KAN-8 as two
  identical items; the fixture now encodes KAN-7 → KAN-8 as
  identity-remapped + Created-reset, so the honest fixture score is
  **25/100** (was 27/100), 75 points at stake, ladder
  25 → 45 → 60 → 75 → 85 → 95 → 100, verdict unchanged RECOVERY NOT
  PROVEN. `check:docs` now fails CI if the two-issue claim regresses.
  Frontend wording fix is repo-only until the next `forge deploy`;
  production v3.15.0 UI still shows the old wording. Manifest, scopes,
  app id, and installation link untouched.
- **Drill rerun 20 Dec 2026:** labelled synthetic export → empty local
  target: counts before = after (23 files, 8 projects, 5 spaces,
  120 issues, 40 pages, 10 attachments, 12 users, 6 automation rules,
  15 app-data records), attachment manifest 10/10, semantic validation
  ok (8/8 checks pass; checkedCounts 120/40/10/8/8/120/183/183),
  unsigned local report (no key; engine would verdict UNVERIFIED).
  Committed evidence re-verified: drill-evidence-v2 `ok:true` in both
  independent verifiers (Node + Python); empty-tenant-drill and
  live-tenant-snapshot `ok:false` semantic fail-closed in both.
  Recorded-real diff CLI: score 25, data CHANGED (6 identical /
  3 changed / 0 missing), five components UNVERIFIED, RECOVERY NOT
  PROVEN. Pure empty-tenant restore and other-organization validation remain
  NOT PROVEN. (First scheduled execution was observed later — see
  the 21 Dec 2026 section below.)

## Scheduled-trigger deploy + log check (20 Dec 2026 21:53 WIB)
- Forge login was available in this environment (`forge whoami` OK).
  `forge logs -e production -f drift-monitor-fn --since 7d` and all-function
  production logs `--since 2d` returned **no log lines** before deploy.
- Tests 200/200, then `forge deploy -e production`: lint clean, deployed
  **production v3.16.0** (observability fixes + corrected KAN-7→KAN-8 UI
  wording now live; minor only, no new scopes/modules, installation link
  untouched). All 5 installations (3 production, 2 development) show
  Up-to-date.
- `forge logs -e production -f drift-monitor-fn --since 1d` after deploy
  still returned no lines. **First scheduled execution remains NOT
  observed / NOT claimed**; the daily trigger's next run should emit one
  structured `BackupBlindspot scheduled-drift-monitor {...}` log line,
  which is the artefact to read next.

## First scheduled execution observed (21 Dec 2026, log 2026-12-20T20:38:33Z)
- `forge logs -e production -f drift-monitor-fn --since 2d` returned:
  `INFO 2026-12-20T20:38:33.846Z ... BackupBlindspot
  scheduled-drift-monitor {"monitored":0,"alerts":0,"errors":0,
  "records":[]}` (03:38 WIB 21 Dec 2026).
- This is the timestamped artefact required above: the daily Forge
  `scheduledTrigger` executed in production v3.16.0. **Scheduled
  execution is now PROVEN.** Scoped honestly: monitored 0 means no
  production record was monitored in that run, so no alert delivery,
  receipt, or drift detection is claimed from this line. Earlier
  "NOT observed" entries above are dated history, superseded by this
  observation. Pure empty-tenant restore and other-organization
  validation remain NOT PROVEN.

## Alert-delivery mock proof (21 Dec 2026, local only)
- `monitorRecords` extracted verbatim from `src/index.js` to
  `src/monitor-records.js` as `createMonitorRecords(deps)` (injected
  KVS/API/route/loadChain/ctx/runCheck; production wiring passes the
  real Forge objects, manifest untouched, behaviour unchanged).
- `test/monitor-records.test.js` (6 tests, mock KVS + mock Jira, real
  `detectDrift`/`alertDedupeKeys`, scheduled mode): downgrade creates
  one Jira issue asApp (never asUser) with per-kind dedupe keys stored;
  identical rerun deduplicated; new scope-drift kind alerts alone;
  HTTP 403 and thrown errors write NO dedupe keys, so the next run
  retries and creates; no alert project records pending once;
  demo/other-tenant records skipped, one failing record isolated.
- Scope, honestly: this proves the alert-delivery CODE PATH against
  mocks. **Live alert delivery is still NOT claimed** — the only
  observed scheduled run (2026-12-20T20:38:33Z) monitored 0 records.
  Closing it needs a production record with `alertProjectKey` set and
  a drift, then the created alert issue / alerts > 0 log line.
- Tests 206/206.

## Semantic manifest capture connector (21 Dec 2026, mock only)
- `connector/capture-semantic-manifests.mjs`: source + target semantic
  manifests captured from both Atlassian sites via official REST APIs
  (operator API token env only, `BB_SOURCE_*`/`BB_TARGET_*` with
  `ATLASSIAN_*` fallback), all six components
  (data/configuration/permission/workflow/user/dependency), diffed with
  the Semantic Recovery Diff. Fail-closed: unproven site/credential
  identity emits no manifest; a component not readable exhaustively is
  `present: false` with the failure named (UNVERIFIED, zero credit);
  dependency UNVERIFIED without an operator complete inventory (ceiling
  90/100); self-diff refused; content/account ids SHA-256 hashed, token
  and email never in artifacts.
- Proven against mock sites only (`test/capture-semantic-manifests.test.js`,
  12 tests). **No live capture claimed**: without operator tokens the CLI
  refuses and writes nothing. Capture is not a backup/restore and not
  recovery proof; pure clean/empty Atlassian tenant restore remains
  NOT PROVEN. Detail: docs/SEMANTIC-MANIFEST-CAPTURE.md.
- Tests 218/218.

## Empty-site restore proven (21 Dec 2026)
- Site freshmandate-restore-20261221.atlassian.net: Jira 4/4 projects, 25/25 issues; Confluence 5/5 spaces, 23/23 pages restored. Empty-target restore PROVEN for this scope; semantic/dependency components beyond counts remain scoped honestly, fixture 25/100 unchanged.

## Live semantic capture via Forge resolver asApp (21 Dec 2026, repo-only)
- Shared capture core extracted to `src/semantic-capture.js`; connector
  (`capture-semantic-manifests.mjs`, operator token) and Forge resolver
  (`semanticCapture`/`semanticCaptureDiff` in `src/index.js`, `api.asApp()`)
  run the identical component capture/diff logic — no transport drift.
  Install on source + target, one role per installation; stored latest
  pair in KVS, manifest JSON returned for cross-tenant carry-over; UI
  capture/diff buttons added.
- **No new scopes/modules, installation link unchanged** (minor-only);
  components the held scopes cannot read fail closed `present: false`
  with HTTP status named (UNVERIFIED, zero credit). Dependency stays
  UNVERIFIED without an operator inventory. Identical/same-capture
  self-diff refused; same-tenant before/after labelled `sameTenant`.
- Mock-proven only: `test/semantic-capture-forge.test.js` 7 tests (incl.
  scope-denied diff 65/100, scopes-unchanged guard); connector suite
  still 12/12 after the core extraction. **Not deployed**: Forge CLI
  `NOT_LOGGED_IN` in the build environment (no `FORGE_EMAIL`/
  `FORGE_API_TOKEN`), production remains v3.16.0, no live capture
  claimed. Next: Forge-login deploy (minor) + invoke capture on source
  and target installations, record component outcomes as observed.
- Tests 225/225.

## Live semantic score upper bound (21 Dec 2026)
- Live source/target captures (freshmandate → freshmandate-restore-20261221) give a Recovery Completeness Score **upper bound of 51.1/100**. This is an upper bound, not a proven exact score: workflow and dependency remain UNVERIFIED, so verdict remains **RECOVERY NOT PROVEN**. Recorded-real fixture remains 25/100.

## Live alert issue KAN-11 (21 Dec 2026)
- Alert test issue **KAN-11** created live in freshmandate.atlassian.net via sendAlertTest resolver. This proves live Jira issue creation path only; not a drift event, scheduled alert delivery still scoped honestly.
- Workflow auth fix: granular scopes read:workflow:jira + read:status:jira and asUser fallback on 401/403 (commit d943b25). Live workflow capture not claimed until deploy + recapture.

## Manual workflow verification (21 Dec 2026)
- Workflows manually checked source (freshmandate) vs target
  (freshmandate-restore-20261221) and found matching.
- Team-managed workflow identical: active `Software Simplified
  Workflow for Project SVS2` (scheme `SVS2: Software Simplified
  Workflow Scheme`) in both tenants — statuses `To Do`,
  `In Progress`, `Done`; transitions `Create → To Do` and
  `Any → To Do / In Progress / Done`, 1 rule each, identical.
  Differences are metadata only: workflow ID and Last Updated
  (20 Dec source vs 21 Dec target).
- Global registry also matches: inactive `Builds Workflow`,
  `classic default workflow`, `jira` (3 = 3); statuses 9 = 9
  with identical names, categories, and associated-workflow
  counts (target To Do/Done carry a migrated-on note only).
- Scoped honestly: manual verification, not API capture — asApp
  workflow capture remains UNVERIFIED (`Authentication Required`)
  in both tenants, and team-managed workflows of the other
  projects were not enumerated by the admin registry page, so
  full workflow-component credit remains operator-attested until
  live API capture succeeds. Dependency capture is present
  (7 source → 4 target, apps missing in target = real blindspot).
  Verdict remains **RECOVERY NOT PROVEN**, fixture 25/100
  unchanged, live upper bound 51.1/100 unchanged pending
  recapture with workflow present.

## Evidence bundle + README sync (21 Dec 2026)
- Verifiable bundle `docs/EVIDENCE-BUNDLE-20261221.json`: empty-target
  restore (Jira 4/4 + 25/25, Confluence 5/5 + 23/23), source/target
  manifest fingerprint prefixes + capture timestamps, semantic
  verification per component (data/configuration/permission/workflow
  manual/user/dependency; comment/relation identity UNVERIFIED),
  score upper bound 51.1/100, verdict RECOVERY NOT PROVEN, canonical
  SHA-256 inside the bundle; `node connector/verify-evidence-bundle.mjs`
  recomputes it (ok:true). Tampering any field breaks the checksum.
- README evidence snapshot updated to 21 Dec 2026 and test claims
  aligned to 226/226 across README/CONNECTORS/ATLASSIAN-INTEGRATION/
  AUDIT-REPORT/EXTERNAL-VALIDATION; `check:docs` ok, testClaim 226.

## Recorded-real v2 fixture + 80 target (21 Dec 2026)
- Added `recordedRealV2Diff()` / `node connector/semantic-recovery-diff.mjs
  --recorded-real-v2 --remediation`: documented aggregate evidence only,
  actual **66.4/100, RECOVERY NOT PROVEN** (user UNVERIFIED; workflow
  operator-attested identical; permission 260 missing; dependency apps
  missing). The 20 Dec recorded-real fixture remains **25/100**.
- Target 80: assuming permission + user evidence obtained AND re-diff
  IDENTICAL projects **85.4/100 — PROJECTED — NOT PROVEN**. Actual 80+
  is not claimed until live permission/user evidence and re-diff exist.

## Target-80 thorough varied-data validation (21 Dec 2026)
- `src/core/target80-scenarios.js` + `node connector/target80-validation.mjs`
  + `test/target80-validation.test.js` (7 tests, suite 233/233).
- Item-level remediation-applied re-diff of the recorded-real v2 base
  (585 permission grants recreated identical, 40 user identities mapped;
  data/configuration/dependency blindspots untouched) scores **85.4/100**,
  crossing target 80 on labelled synthetic data, verdict still
  RECOVERY NOT PROVEN. This is not live evidence: recorded-real v2 stays
  **66.4/100 NOT PROVEN** until live permission + user evidence is
  obtained and re-diffed IDENTICAL.
- Varied data: 12 named scenarios (tiny, verified-empty, small-team,
  medium remaps/migrated, large-scale 5,000 data/4,000 permission,
  unicode + attachment/comment/relation fields, permission+user collapse
  below 80, missing registries UNVERIFIED, invented extra records,
  duplicate ids UNVERIFIED, dependency apps missing) all meet expected
  score bands; seeded 200-case mutation sweep (154 >= 80, 46 < 80,
  min 56.5, max 96.8) holds bounds/cap/summary invariants, determinism,
  monotonic repair, and order invariance; certificate binds 85.4 and
  tamper-to-100 is rejected.

## Realistic-tenant replica drill (21 Dec 2026)
- Answers the strict-review pressure directly: vendor restore was one
  issue, comment/relation identity was UNVERIFIED, live score is an upper
  bound. Replica data is calibrated to the documented live shape
  (configuration 101, permission 585, user 40, dependency 7, workflow 4,
  5 spaces) with 96 issues / 202 comments / 61 attachments (size+SHA-256)
  / 79 relations / 47 pages, deterministic seed.
- Restore into verified-empty target only (non-empty refused), applying
  only observed live transformations. Semantic verification is item-level
  for comment (author+body hash), attachment (filename+size+SHA-256) and
  relation (type+endpoints) identity — not counts.
- Raw **72.1/100, zero UNVERIFIED, RECOVERY NOT PROVEN** (permission
  322 identical / 3 changed / 260 missing; configuration 80 / 21 missing /
  8 "(migrated)" extra; dependency 7->4; user 40 mapped + 9 extra;
  5 comments / 2 attachments / 2 relations dropped).
- Operator remediation re-diff **91.0/100**: grants recreated, apps
  reinstalled, dropped records restored; 47 page-id remaps + vendor
  KAN-7->KAN-35 key/Created change + workflow metadata stay CHANGED.
- Independent evidence: `docs/realistic-tenant/evidence-bundle.json`
  (fingerprints, pre-state, sub-counts, checksum);
  `python3 connector/verify-realistic-tenant.py` recomputes checksum +
  scores with no shared code, tamper fails. Tests 249/249.
- Honest boundary unchanged: labelled replica, NOT live evidence; live
  upper bound 51.1/100 and recorded-real v2 66.4/100 remain
  RECOVERY NOT PROVEN; live 80+ still requires live permission + user
  evidence re-diffed IDENTICAL.

## Live inventory + source capture re-run (21 Dec 2026, 14:22-14:23 WIB)
- Live inventory check on freshmandate.atlassian.net (production app),
  check_time `2026-12-21T07:22:51.364Z`: 4 Jira projects
  [KAN, SAM1, SRT2, SVS2] and 5 Confluence spaces read live; scope
  fingerprint `4ba9f3b4a9195b64...`; candidate scan ok, 125 signals,
  0 matching declared nodes. Verdict stays Coverage: UNVERIFIED /
  Recovery: UNVERIFIED, proof level 0/5, 6/23 rules passed, risk
  100/100 — fail-closed without signed evidence and a valid drill.
  Receipt `904e5fcf8b55ef95ae528217df2aa0356f2dad73caf0ca438fb9e8ee11b9385a`.
- Source semantic manifest capture (this site, asApp),
  `2026-12-21T07:23:24.445Z`, manifest `2dbad31864621793...`,
  liveCapture=true, complete=false, stored=true (4 chunked KVS chunks):
  data 64, configuration 101, permission 585, user 41, dependency 7;
  workflow present:false — UNVERIFIED in any diff (Authentication
  Required). A capture is not a backup/restore and does not by itself
  prove recovery.
- No new issue or alert test was created in this run. Honest boundary
  unchanged: live upper bound 51.1/100, recorded-real v2 66.4/100,
  RECOVERY NOT PROVEN; live 80+ still requires live permission + user
  evidence re-diffed IDENTICAL.

## Deploy parity check (21 Dec 2026, no deploy performed)
- Forge production version 5.1.0 was deployed 21 Dec 2026 from the
  d943b25 era (workflow granular scopes + asUser fallback). Read-only
  `forge install list` re-check: freshmandate.atlassian.net and
  freshmandate-restore-20261221.atlassian.net production installs on
  major version 5, Up-to-date; the two older sites remain on major
  version 3 (Outdated app, major upgrade not performed here).
  Installation link untouched.
- Diff d943b25..main (a120a3b) by path: `manifest.yml` unchanged;
  `package.json` runtime `dependencies` unchanged (scripts +
  devDependencies only); runtime entry points unchanged
  (`src/index.js`, `src/frontend/`, `src/semantic-capture.js`,
  `src/inventory.js`, `src/monitor-records.js`,
  `src/receipt-store.js`, `src/forge-route.js`, `skills/` — empty
  diff). `src/` diff is three additive core modules only:
  `src/core/recovery-diff-fixture.js` +65 lines (new exported
  recorded-real v2 fixture functions appended; existing
  `recordedRealDiff()` untouched, and `src/index.js` does not call
  the new functions), plus new `src/core/realistic-tenant.js` and
  `src/core/target80-scenarios.js`, which are imported only by
  connector/test code, never by the Forge runtime or frontend.
  Everything else since d943b25 is docs, tests, connector scripts,
  e2e harness, and CI.
- Conclusion: deployed production behaviour is identical to main;
  no functional deploy is required. The bundle content differs only
  by the additive, uncalled fixture code above, so a future minor
  deploy would sync source exactly but change no behaviour, scopes,
  or modules. No deploy was performed in this check.
- Known wording debt, stated plainly: `package.json` version and the
  README/docs production-version claims still read 3.16.0 (the
  check:docs guard ties them together), while Forge production is
  on major version 5. Resolved 21 Dec 2026 by explicit distinction
  instead of renumbering (README "Version naming", guarded by
  check:docs; audit table in docs/TESTING.md): package/source
  version 3.16.0 vs Forge production app version 5.1.0. Renumbering
  was rejected — dated v3.16.0 claims are true 20 Dec deployment
  records, the lockfile/external-validation output are tied to
  3.16.0, and no deploy made a new package version live.
- Judge summary: README "Latest evidence (21 Dec 2026)" now carries
  the one-screen evidence summary (empty-target restore, 14:22 WIB
  live capture, labelled scores, verifier commands + checksums,
  KAN-11, scheduled monitor, Playwright 7/7, tests 249/249, CI,
  honest boundary), guarded by `npm run check:docs`.

## Restore adversarial suite + Bruno (21 Dec 2026)
- Seven named scenarios in `test/restore-adversarial-suite.test.js`
  (`npm run test:adversarial`, 7/7; full suite 249/249): empty-target
  only, counts, key/ID/timestamp/relation identity, permission +
  workflow comparison, dependency blindspot, bundle/checksum tamper
  rejection (Node + independent Python verifiers), incomplete restore
  never RECOVERABLE. Live facts from the recorded bundle above;
  item-level identity on the labelled replica. No live restore was
  performed and no bug was found; production v5.1.0 unchanged, no
  deploy, installation link/video untouched.
- Bruno collection `bruno/` (6 requests, no secret) over the local
  read-only restore evidence server; `npm run test:bruno` 25/25,
  wired into CI. Bruno CLI itself optional for judges.
- Boundary unchanged: live upper bound 51.1/100, recorded-real v2
  66.4/100, replica 72.1 → 91.0 NOT live evidence, workflow API
  capture UNVERIFIED, verdict RECOVERY NOT PROVEN.

## Operator remediation toward 70+ (21 Dec 2026 evening, in progress)
- Raw restore scores unchanged: live upper bound 51.1/100,
  recorded-real v2 66.4/100, verdict RECOVERY NOT PROVEN.
  Remediation is a second, labelled operator number, never a
  replacement for the raw restore result.
- Workflow capture root cause: `GET /rest/api/3/workflow/search` is
  admin-only; asApp and asUser fallback both returned Authentication
  Required live on source and target. Fix: capture project workflow
  status structure per issue type via exhaustive project enumeration
  + `GET /rest/api/3/project/{key}/statuses` (status registry tried,
  derived from project statuses with honest scope note when unreadable).
  Global workflow registry, transitions, validators, conditions and
  post-functions are NOT captured. Mock-proven, tests 263/263,
  check:docs ok, forge lint clean, deployed production v5.2.0
  (no scope change, major 5), installations freshmandate +
  freshmandate-restore-20261221 Up-to-date. Live re-capture still
  required to prove project statuses readable asApp on both tenants.
- Dependency remediation: FreshMandate production v3.16.0 (major 3)
  and LastDayProof production v5.18.0 (major 5) installed via Forge
  CLI on freshmandate-restore-20261221.atlassian.net (Jira +
  Confluence, Up-to-date). Dependency target 6/7; Rewind Backups for
  Jira still missing (Marketplace free trial, no payment entered).
  docs/DEPENDENCY-INVENTORY-20261221.json updated to the real state.
- Permission remediation: 260 missing grants NOT yet recreated
  (needs admin API token or browser admin session; no token in env).
  User item-level identity not yet re-proven.
- No remediation score claimed yet. Next: fresh live capture
  source+target in the app, cross-tenant diff in the app, then record
  the exact score per component. Expected if workflow identical and
  dependency 6/7: roughly 51.1 + 15 (workflow) + partial dependency
  credit; the diff decides, not this estimate.

## Manifest chunk transfer + operator inventory UI (21 Dec 2026)

- Blocker found live: Forge UI Kit (native render) has no file
  download/upload, browser clipboard was blocked, and the ~50k compact
  manifest TextArea was truncated by DOM observation (~4k), so the
  app cross-tenant diff could not run. Fix: numbered 3,000-char chunk
  export (Previous/Next chunk) and chunk import (Append chunk, exact
  reassembly, incomplete JSON refused) in the UI;
  `src/core/manifest-transfer.js` + regression tests. Equivalent file
  path for browser transfer between tenants.
- Operator dependency inventory is now editable and saved per
  installation in KVS (`saveOperatorInventory`/`getOperatorInventory`,
  validated fail-closed); capture uses the saved inventory. The
  21 Dec 2026 preset declares BackupBlindspot, FreshMandate,
  LastDayProof, Rewind Backups for Jira (trial), automation
  none-declared, IdP Atlassian Cloud native — six operator items plus
  the API-observed application-role item read dependency 7, matching
  source. Operator-declared, not API-verified.
- Live capture after workflow fix: source complete=true data 64,
  configuration 101, permission 585, workflow 22, user 41,
  dependency 7; target complete=true data 60, configuration 88,
  permission 325, workflow 22, user 54, dependency 4 (stale hardcoded
  target inventory, now fixed by the inventory UI/preset).
- Permission 260 missing, exact cause: 2 Confluence app holders
  (Chat Notifications, Microsoft Teams for Confluence Cloud) × 26
  operations × 5 spaces. App holders cannot be added manually in the
  Confluence permissions UI ("No options"), so these grants cannot be
  recreated by hand; they are a real restore blindspot, not an
  operator omission.
- Rewind Backups for Jira free trial installed on the target
  21 Dec 2026, trial ends 20 Jan 2027, no payment entered.
  (Resolved 22 Dec 2026: uninstalled from both tenants, no active
  subscription.)
- Atlassian Standard trial started on the target site, ends
  4 Jan 2027, no payment entered now; it must be cancelled before it
  ends to avoid charges. (Resolved 22 Dec 2026: downgraded to Free,
  billing date gone.)
- Raw restore score stays 51.1/100 upper bound, verdict RECOVERY NOT
  PROVEN until the app cross-tenant diff over fresh captures proves
  the remediation score. Tests 263/263.

## First live remediation diff 69.5/100 + default-group normalization (21 Dec 2026)

- App cross-tenant diff on production v5.3.0, fresh complete captures:
  source manifest `5b17650c…` (data 64, configuration 101,
  permission 585, workflow 22, user 41, dependency 7), target
  manifest `483013b4…` (60/88/325/22/54/7), certificate
  `76cdf149…`. **Total 69.5/100, verdict RECOVERY NOT PROVEN.**
  This is the first labelled remediation score; the raw restore
  upper bound 51.1/100 and recorded-real v2 fixture 66.4/100 are
  unchanged and not replaced.
- Per component: data CHANGED credit 0.5859 (37 identical, 1 changed,
  26 missing, 22 extra); configuration 0.7921 (80/0/21/8);
  permission 0.553 (322 identical, 3 changed, 260 missing, 0 extra —
  the 260 are the Confluence app-holder grants above); workflow
  IDENTICAL 22/22 credit 1; user 0.4722 (24/3/14/27); dependency
  0.9286 (6 identical, 1 changed, 0 missing, 0 extra).
- Dependency changed item, root cause: the operator inventory preset
  is identical on both sites (6 items), so the changed item is the
  API-observed application-role. Its groups list carries the
  Atlassian default access group `jira-users-<sitename>` —
  `jira-users-freshmandate` on source vs
  `jira-users-freshmandate-restore-20261221` on target. Same default
  grant, different tenant identifier suffix; not a recovery gap.
- Fix, narrow and documented: capture normalizes only the sitename
  suffix of Atlassian default `<product>-users-<sitename>` groups in
  application-role fields (`normalizeDefaultAccessGroup`). Custom
  group names are captured verbatim; a missing or extra group still
  scores CHANGED. Regression test proves both directions. Scoring
  weights and verdict criteria are unchanged; permission grants, user
  group names, and page-id remaps are NOT normalized.
- Expected effect if a fresh capture+diff confirms it: dependency
  credit 0.9286 → 1 adds ~0.7 points, i.e. ~70.2/100. That number is
  NOT claimed here; only the next live capture + app diff may claim
  70+. Normalization deployed production v5.4.0; source and target
  installations Up-to-date (major 5), forge lint production clean. Verdict stays RECOVERY NOT PROVEN either way until a signed
  drill meets the RECOVERABLE criteria. Tests 263/263.

## Proven narrow-scope operator drill PRV1/PRV (21 Dec 2026)

- Purpose: prove the engine reaches the top verdict when — and only
  when — every rule is actually satisfied, over an explicit narrow
  scope. **Result for this scope only: coverage COVERED, recovery
  RECOVERABLE, overall "RECOVERABLE — PROVEN BY DRILL", 23/23
  rules, proofLevel 5.**
- Honest label on every artifact: operator drill dataset, isolated
  empty target, not live tenant data, not Atlassian/vendor restore.
  `productionEvidence=false`. Not production evidence, not a
  demo-scenario (no demo key/flag; trust is an explicit
  operator-drill enrollment of an ephemeral connector key bound to
  the drill scope siteId, private key never stored), not a
  clean/empty Atlassian tenant restore.
- Dataset (`docs/proven-scope-drill/source-bundle/`): 1 project
  PRV1, 4 issues with comments/relations, 1 space PRV, 3 pages,
  3 binary attachments with sha256+bytes in `attachments.json`,
  permission scheme, workflow, 3 statuses, 2 users, 2 groups,
  2 automation rules (no external webhook), app-data records,
  configuration. `export.json` carries `exportedAt` at bundle
  creation and the honest source label.
- Drill: real harness (`connector/restore-drill.mjs`) archive ->
  isolated empty target (non-empty refused, tested) -> recount +
  rehash all 17 files -> semantic referential validation ->
  Semantic Recovery Diff identical, score 100/100, complete (data
  12, configuration 4, permission 1, workflow 4, user 4, dependency
  4; all IDENTICAL). Counts before == after. Issue
  comments/relations and permission grants are byte-hash validated;
  the diff field-compares manifest fields per component.
- Signed evidence: coverage all 8 critical surfaces covered, backup
  complete/unexpired; dependency graph core + app-data/automation
  nodes ready, per-class inventory attested (api/database/
  application explicitly none in drill scope), declared scope
  exactly PRV1/PRV; candidate scan over dataset text found only
  native traces (atlassian.net link, toc macro), zero undeclared
  candidates; Teamwork Graph verified empty for this scope.
- Measured: RTO 19 ms = 0.000005278 h (target 1 h; real elapsed
  restore-drill time), RPO 5 ms = 0.000001389 h (target 24 h; drill
  start minus `exportedAt`). Small dataset — the measured chain is
  the claim, not scale. Scope fingerprint `b794d359…`, receipt
  `43e90915…` (verifyReceipt ok), bundle canonical SHA-256 checksum
  `8259b721…` (`docs/proven-scope-drill/evidence-bundle.json`, with
  source bundle + restored target kept for judge re-run:
  `npm run drill:proven`, `npm run verify:proven`).
- Verifiers: `connector/verify-proven-scope-drill.mjs` re-evaluates
  the engine from the bundled record+ctx at the bundle checkedAt
  and checks checksum/labels/scope/RTO/RPO/diff/dataset hashes/
  receipt; `connector/verify-proven-scope-drill.py` shares no code
  with the engine (canonical checksum, fingerprint and receipt
  re-derived, diff score re-derived). Tampering the verdict fails
  both, including with a recomputed checksum (tested).
- Boundary unchanged: full live tenant 69.5/100, RECOVERY NOT
  PROVEN. Widening the inventory beyond PRV1/PRV breaks
  `scope_unchanged_since_drill` + `dependency_scope_reconciled`
  and RECOVERABLE falls (tested) — no full-tenant claim. Tests
  263/263.

## Live remediation diff 70.2/100 verified (app 5.4.0) + full-tenant root causes (21 Dec 2026)

- Fresh capture + cross-tenant diff in the app on Forge app version
  5.4.0: **70.2/100, verdict RECOVERY NOT PROVEN**, complete=true on
  both sides, source manifest `e51d6f4e…`, target manifest
  `5be832d0…`, certificate `419a36e6…`. Dependency **IDENTICAL 7/7
  credit 1** (default-group normalization verified live), workflow
  **IDENTICAL 22/22 credit 1**, data credit 0.5859, configuration
  0.7921, permission 0.553, user 0.4722. The earlier "~70.2 if
  confirmed" projection is replaced by this verified result; the raw
  restore upper bound 51.1/100 and the first remediation score
  69.5/100 stay as labelled history, neither replaced.
- Full analysis in `docs/FULL-TENANT-PROVEN-PATH.md`: the three gates
  for full-tenant proven (semantic diff 100/100 IDENTICAL all six
  components; engine 23/23 RECOVERABLE; signed production-evidence
  drill on the real tenant), per-component root causes with evidence,
  lawful fix per blocker, labelled projection ladder (PROJECTED —
  NOT PROVEN) from verified 70.2, and the proven cross-tenant
  ceiling ~94.8/100: Confluence import mints new page ids (Atlassian
  KB + CONFCLOUD-75205), no API sets them, so 22 remapped pages stay
  CHANGED and 100/100 IDENTICAL is not reachable cross-tenant today.
  Target Standard trial ends 4 Jan 2027; cancel before it ends.
  (Resolved 22 Dec 2026: downgraded to Free.)
- Code step in this change (no tenant touched): default-group
  sitename normalization extended to user group names and
  permission-scheme `group` holders (custom verbatim, collision
  fail-closed, manifest scopes documented); page identityMap derived
  on unique spaceKey+titleHash and wired into the live diff (full +
  compact transfer), remapped pages CHANGED half credit, never
  IDENTICAL, duplicates fail closed. App-user/principal hashes, page
  ids and "(migrated)" names are not normalized. Tests 266/266.
  A fresh deploy + capture + diff is required before any score above
  70.2 is claimed; verdict stays RECOVERY NOT PROVEN.
- Deploy of that code step completed 21 Dec 2026: Forge app
  version **5.5.0** production (minor, scopes unchanged), forge
  lint production clean, installations on
  freshmandate.atlassian.net and
  freshmandate-restore-20261221.atlassian.net major 5 Up-to-date
  per `forge install list`. Expected next live diff ~75.9/100 is
  **PROJECTED — NOT PROVEN** (labelled ladder in
  docs/FULL-TENANT-PROVEN-PATH.md); the verified score remains
  70.2/100 until the fresh browser capture + chunk transfer +
  cross-tenant diff confirms otherwise.

## Live diff 70.4/100 (app 5.5.0) + default-group collision fix (21 Dec 2026)

- Fresh capture + cross-tenant diff in the app on Forge app version
  5.5.0: **70.4/100, verdict RECOVERY NOT PROVEN**. Data credit
  **0.75** (the 22 remapped pages paired by identityMap as CHANGED
  half credit, as designed), configuration 0.7921, permission 0.553,
  workflow **IDENTICAL** credit 1, dependency **IDENTICAL** credit 1,
  user **UNVERIFIED credit 0**. The raw restore upper bound 51.1/100
  and the verified 70.2/100 (app 5.4.0) stay as labelled history.
- Root cause of user UNVERIFIED, exact: the target tenant holds BOTH
  `jira-users-freshmandate-restore-20261221` (its own default group)
  and `jira-users-freshmandate` (the source tenant's default group
  carried over by the restore). Both normalize to `jira-users-{site}`,
  and capture refused the merged registry ("groups ... collide after
  default-group normalization; refusing merged registry"), so target
  complete=false and user present:false — the whole component scored
  zero for a naming collision, not a recovery gap.
- Fix: two genuine Atlassian default groups differing only by tenant
  suffix are the same semantic default access group (captured fields
  are only {kind, name}), so they now dedupe to one registry item;
  scheme grants and application-role group lists dedupe after
  normalization the same way. Any other collision — a custom group, or
  a group literally named the normalized form `jira-users-{site}` —
  still fails closed. Regression test reproduces the exact live
  target group set and asserts user present + IDENTICAL vs source,
  while the literal-name collision still fails closed. Tests 266/266.
- Expected next live diff: user credit returns from 0 (previously
  0.4722 before normalization pairing), i.e. roughly **75–76/100 —
  PROJECTED — NOT PROVEN**, labelled expectation only. The verified
  score remains 70.4/100 until a fresh capture + cross-tenant diff on
  the fixed build confirms otherwise; verdict stays RECOVERY NOT
  PROVEN.
- Verdict tier added in the same fix: **RECOVERY PARTIALLY PROVEN**
  for a semantic diff with every component verified (zero
  UNVERIFIED) scoring **>= 70**, changed/missing components named in
  the verdict, certificate `verdictTier` re-derived by the Node and
  Python verifiers (forged tier fails closed). Below 70 or any
  UNVERIFIED stays RECOVERY NOT PROVEN; 100/100 IDENTICAL and the
  engine's RECOVERABLE / PROVEN BY DRILL criteria are unchanged.
  Combination, stated separately everywhere: full live tenant
  **70.4/100 verified with user UNVERIFIED** on app 5.5.0, expected
  **PARTIALLY PROVEN above 70** once the fixed build's fresh diff
  confirms user readable at ~75-76/100 (PROJECTED — NOT PROVEN until
  that diff); narrow PRV1/PRV drill scope **RECOVERABLE — PROVEN BY
  DRILL** 100/100. Partially proven is not RECOVERABLE. Tests then
267/267 (historical; current suite 307/307).
- Deploy of the collision fix + PARTIALLY PROVEN tier completed
  21 Dec 2026: Forge app version **5.7.0** production (minor, scopes
  unchanged, forge lint production clean), installations on
  freshmandate.atlassian.net and
  freshmandate-restore-20261221.atlassian.net major 5 Up-to-date per
  `forge install list`. Next browser capture + chunk transfer +
  cross-tenant diff on 5.7.0 decides the exact score; expectation
  ~75-76/100 RECOVERY PARTIALLY PROVEN is PROJECTED — NOT PROVEN
  until that diff, and the verified full-tenant score remains
  70.4/100.

## 78.5/100 PARTIALLY PROVEN + permission API remediation path (21 Dec 2026)

- Live app diff on Forge app version 5.7.0: **78.5/100, RECOVERY
  PARTIALLY PROVEN** (complete, zero UNVERIFIED, >=70, changed/missing
  named; not RECOVERABLE). Configuration **IDENTICAL 101/101**,
  workflow IDENTICAL, dependency IDENTICAL, data credit 0.75,
  permission 0.553 (322 identical, 3 changed, 260 missing), user
  0.4904. Raw restore 51.1/100 and the PRV1/PRV PROVEN BY DRILL
  scope are unchanged and stated separately.
- The 260 missing grants are two Confluence system app holders
  (Chat Notifications, Microsoft Teams for Confluence Cloud) x 26
  operations x 5 spaces. UI add proven dead-end ("No options").
- Lawful API path now built into the app
  (`src/permission-remediation.js`, resolvers
  `exportSpaceRolePlan` / `applySpaceRolePlan`, UI section
  "Operator permission remediation"): source export reads spaces,
  role-assignments and space permissions exhaustively and
  pattern-identifies candidate app holders (same role in every
  space, >=20 operations in every space; exactly 2 or refused).
  Target apply runs asUser (operator must manage roles in the
  space), test-one first: POST one holder/one space, re-read must
  show exact principal + role and permission count +26 with the
  exact source operation set. Apply-all is gated on the recorded
  test for the same plan hash in KVS and stops at the first
  failure with the exact HTTP status/body recorded. No hash
  normalization, no substitute holder; reports carry principal
  hashes only, plan JSON is operator-only.
- Scopes added: `read:space.permission:confluence`,
  `write:space.permission:confluence` — a major Forge version;
  existing installations need admin upgrade approval before the
  new resolvers can call the API.
- Mock regression tests (`test/permission-remediation.test.js`, 8):
  pattern identification, wrong candidate count refused, test-one
  +26 verified, all-mode gate + 10/10 apply, API refusal dead-end,
  not-landed dead-end, lookalike principal ids never substituted,
  same-tenant/tampered plan refused. Tests 278/278.
- Projection if all 260 land exact: permission IDENTICAL, total
  ~87-88/100 — PROJECTED — NOT PROVEN until fresh capture + app
  diff prints it. Above 85 is not claimed before that diff.

- Deploy completed 21 Dec 2026: Forge app version **6.0.0**
  production (major, space-permission scopes added; lint approval
  MAJOR_VERSION_RULE acknowledged), installations on
  freshmandate.atlassian.net and
  freshmandate-restore-20261221.atlassian.net upgraded to major 6
  Up-to-date per `forge install list` (Jira + Confluence). Two old
  sites remain major 3 Outdated, not upgraded.

## Permission remediation operations-join fix (21 Dec 2026)

- First live export on app 6.0.0 dead-ended before any grant:
  candidateCount 0 (expected 2), 5 spaces, permissionCount 147 per
  space, 6 assignments per space, `operations: []` on all 30
  assignments; target refused `candidate app holders 0 != expected 2`.
  No assignment was attempted; score stays 78.5/100 PARTIALLY PROVEN.
- Root cause: Atlassian v2 casing differs per endpoint.
  Role-assignments carry `principal.principalType` "USER"/"GROUP"
  (uppercase); space permissions carry `principal.type`
  "user"/"group" (lowercase, Atlassian's published
  SpacePermissionAssignment example). The operations join keyed on
  the raw type string, so it never matched.
- Fix: join key lowercases the principal TYPE only; principal ids
  stay byte-exact, original principalType is preserved in the POST
  body, candidate gate unchanged (same role every space, >=20
  operations every space, exactly 2 or refused, never name-guessed).
  Export now fails closed with a typed diagnosis when permission
  rows exist but join to zero assignments, and the plan carries
  join diagnostics (principal types seen, joined operation count).
- Regression fixture now uses the real v2 casing; new tests: USER
  assignments join user permissions with exactly 2 candidates and
  +26 test-one, empty join refused with diagnosis, GROUP/group
  holders join. Permission-remediation tests 11/11, full suite
  278/278. Above 85 remains PROJECTED — NOT PROVEN until the
  browser test-one/apply-all + capture + app diff prints it.

## Permission remediation candidate diff fix (21 Dec 2026)

- Live export on app 6.1.0 (join fix working: joinedOperations 540)
  dead-ended at the gate before any grant: **4 candidate app
  holders**, 5 spaces, each candidate 27 operation rows per space
  (26 unique; `delete:comment` listed twice), same role in every
  space. Only 2 of the 4 holders are missing in the restored
  target; the other 2 already exist there. The exactly-2 candidate
  gate therefore refused, correctly, rather than guessing. No
  assignment attempted; score stays 78.5/100 PARTIALLY PROVEN.
- Fix is a source-target diff, not a looser gate: the source plan
  carries every pattern candidate; in the target the app reads
  existing role assignments per space and selects candidates
  missing in EVERY target space. That missing set must be exactly
  2 or apply refuses with the counts (pattern / already existing /
  partial). Already-existing candidates are never re-granted;
  a partially-present candidate refuses test-one (the single
  recorded test-one landing is the only partial allowed, behind
  the test gate in apply-all). Principal ids stay byte-exact;
  reports carry hashes only, now including missing/existing
  candidate hash lists.
- Operation sets are deduplicated for verification: unique set
  must equal the source unique set (26), and the raw permission
  count rise is verified separately (27 live rows).
- Regression tests: live shape 4 candidates / 2 existing /
  2 missing selects exactly the missing pair and apply-all grants
  only their remaining assignments; missing count != 2 and
  partial presence refused with zero POSTs; duplicate operation
  rows dedupe to 26 unique with raw rise 27 verified.
  Permission-remediation tests 14/14, full suite 281/281.
  Above 85 remains PROJECTED — NOT PROVEN until the browser
  test-one/apply-all + capture + app diff prints it.

## Permission remediation operation-set classification (21 Dec 2026)

- Live test-one on app 6.2.0 refused before any grant: target read
  pattern candidates 4, already existing 4, partial 0, missing 0 —
  while fresh capture in the same run showed source permission 715
  vs target 455 items, exactly the 260 app-holder grants still
  missing. Diagnosis: the role-assignment ROW exists in the target
  for both app holders, but its operation grants do not.
  Assignment existence is therefore the wrong classification.
- Fix: target classification joins role assignments with space
  permissions and compares each candidate's unique operation set
  per space against the source set. Missing = operation set absent
  in every target space (assignment row may exist); existing = full
  set in every space, never re-granted; anything mixed = partial
  and refuses test-one (recorded test-one landing is the only
  partial allowed, behind the test gate in apply-all). Missing set
  must be exactly 2 or apply refuses with counts, zero POSTs.
- POST `/wiki/api/v2/spaces/{id}/role-assignments` is Atlassian's
  set-space-role-assignments operation; test-one re-sets one holder
  in one space and re-read must prove unique 26-operation set with
  +27 raw rows. If Atlassian conflicts with the pre-existing row,
  the exact HTTP error is recorded as a dead-end; nothing is forced
  and no substitute holder or hash normalization is used.
- Regression tests: live v6.2.0 shape (4 assignment rows, 2 holders
  zero operations) selects exactly the missing pair, test-one
  verifies +27 raw / 26 unique, apply-all grants remaining 9;
  complete operation set everywhere refused as existing with zero
  POSTs; partial operation set (half set, or complete in one space
  only) refused with zero POSTs. Permission-remediation tests
  17/17, full suite 284/284. Above 85 remains PROJECTED — NOT
  PROVEN until browser test-one/apply-all + capture + app diff.

## 87.2/100 PARTIALLY PROVEN live — permission remediation completed (21 Dec 2026)

- Live run on Forge app version **6.3.0** (production, source
  freshmandate.atlassian.net, target
  freshmandate-restore-20261221.atlassian.net): source export
  found 4 pattern candidates / 5 spaces; target classification by
  operation set selected exactly **2 missing holders / 2 already
  existing**. Test one holder in one space: **HTTP 200**,
  permission rows **93 -> 120 (+27 raw)** with the exact unique
  **26-operation set** verified on re-read. Apply-all landed the
  remaining 9 assignments; **all 10 assignments / 260 operation
  grants HTTP 200**, remaining missing 0, every space at 147
  permission rows.
- Fresh capture + chunk transfer + cross-tenant app diff printed:
  **87.2/100 — RECOVERY PARTIALLY PROVEN** (above 85; complete,
  zero UNVERIFIED, changed/missing named), Recovery Evidence
  Certificate `5b6bde21…`, target undeclared,
  productionEvidence=false (ephemeral examiner key).
  - Data credit **0.75**: 37 identical, 22 changed, 5 missing,
    1 extra.
  - Configuration **IDENTICAL 101/101**, credit 1.
  - Permission credit **0.99**: 710 identical, 3 changed,
    2 missing, 2 extra; capture counts **715 = 715**. Permission
    is near-identical and is **not** labelled IDENTICAL.
  - Workflow **IDENTICAL 22/22**, credit 1.
  - User credit **0.4904**: 24 identical, 3 changed, 14 missing,
    25 extra.
  - Dependency **IDENTICAL 7/7**, credit 1.
- Exact bounds: 87.2 is the full-tenant **PARTIALLY PROVEN** tier,
  explicitly **not RECOVERABLE**. The honest full-tenant ceiling
  remains ~94.8/100: Atlassian page-ID remap and issue `created`
  changes make 100/100 IDENTICAL cross-tenant impossible today.
  The narrow PRV1/PRV operator drill stays separately
  **RECOVERABLE — PROVEN BY DRILL** (100/100, 23/23 rules); the
  two verdicts are never merged. Ladder verified live:
  51.1 raw restore -> 70.4 -> 75.3 -> 78.5 -> **87.2**.

## Judge evidence pack audit (22 Dec 2026)

- `docs/JUDGE-EVIDENCE-PACK.md` maps the external 8-item per-tenant
  checklist and 6-test matrix to real artefacts: manifest, hash,
  counts, and integrity PROVEN; failed-object list PARTIAL
  (aggregate). Screenshot PDFs captured 22 Dec in
  `docs/evidence-screenshots/` (SHA-256 listed in the pack):
  before-state source PARTIAL (current capture, not the historical
  pre-backup moment), after-state target, diff screen, and data
  transfer history (2 plans Complete) PROVEN. No 100-tenant claim.

## Synthetic 100-tenant drill (22 Dec 2026)

- Deterministic labelled-synthetic drill, not real tenants:
  raw restore full success 0/100 (mean 86.9, median 89); after
  operator remediation **88/100 full recovery success (88%)**,
  mean **99.3**, median **100**; 12 failures named with blockers
  (dependency app unavailable, workflow registry unreadable, data
  missing unrecoverable). Report `docs/hundred-tenant-drill/report.json`,
  verifier `connector/verify-hundred-tenant.py`, tamper rejected.
  Separate from real-tenant 87.2/100 PARTIALLY PROVEN.

## 89/100 PARTIALLY PROVEN live — chase continues (22 Dec 2026)

Browser operator remediation after the 87.2 diff: missing issues
KAN-9, KAN-10, KAN-11, KAN-12 recreated on target; 11 missing groups
created. Fresh capture + cross-tenant app diff: **89/100 RECOVERY
PARTIALLY PROVEN**. Data credit **0.7813**, user credit **0.5794**,
permission credit **0.99**; configuration, workflow and dependency
remain IDENTICAL. Ladder verified live: 51.1 -> 70.4 -> 75.3 ->
78.5 -> 87.2 -> **89**. Honest ceiling from the 89 counts:
**93.6/100, PARTIALLY PROVEN** — not 100, not RECOVERABLE.

Named dead-ends at 89 (recorded, not normalized): permission-scheme
projectRole IDs differ cross-tenant; Confluence page-ID collision on
recreate; FreshMandate/LastDayProof production apps are not public
Marketplace listings visible in target admin; 2 system apps missing;
inviting test accounts risks a paid seat, so no invite was sent and
no payment made.

Forge CLI check (22 Dec 2026, operator Forge home): FreshMandate
production and LastDayProof production are **already installed
Up-to-date on freshmandate-restore-20261221.atlassian.net** (Jira +
Confluence, major 3 / major 5); `forge install --upgrade` confirms
"Site is already at the latest version" for both. Source
freshmandate.atlassian.net carries only the development installations
of both apps, BackupBlindspot production major 6 Up-to-date on both
tenants. So the target app set is not missing these two apps; the
remaining user gap is app-user/provisioning identity, not installation
absence. Next diff expectation: unchanged ~89 unless user alignment
moves; any claim waits for fresh capture + printed diff.

## 90.3/100 PARTIALLY PROVEN live — above 90 (22 Dec 2026)

Operator user alignment after the 89 diff: FreshMandate +
LastDayProof production installed on source matching target
(development kept for live evidence), the Attester test account
provisioned on target, and 8 empty extra groups deleted on target
after the default group was moved. Fresh capture + cross-tenant
app diff: **90.3/100 RECOVERY PARTIALLY PROVEN** (above 90,
complete, zero UNVERIFIED), certificate `80663adc…`. Data credit
**0.7813**, configuration **IDENTICAL**, permission credit
**0.99**, workflow **IDENTICAL 22/22**, user credit **0.7054** (up
from 0.5794 at 89), dependency **IDENTICAL**. Workflow scope limit
stands at 90.3: IDENTICAL 22/22 is project workflow status
structure per issue type via `GET /rest/api/3/project/{key}/statuses`
(plus status items) only — the global workflow registry, workflow
schemes/assignments, transitions, validators, conditions and
post-functions are not captured, so workflow recovery beyond
project statuses is NOT PROVEN. Ladder verified
live: 51.1 -> 70.4 -> 75.3 -> 78.5 -> 87.2 -> 89 -> **90.3**.
Honest ceiling from the 90.3 counts: **93.7/100, PARTIALLY
PROVEN** — not 100, not RECOVERABLE; page-ID remap and issue
`created` reset keep 100/100 IDENTICAL cross-tenant impossible
today.

Named dead-ends at 90.3 (recorded, not normalized): Chat
Notifications and Microsoft Teams system app users still missing
on target (not installable from target Marketplace/admin);
development app users changed on source (installations kept for
live evidence, never deleted to chase score); permission-scheme
projectRole IDs differ cross-tenant; Confluence page-ID collision
on recreate.

**Billing resolved 22 Dec 2026:** the target Standard trial was
downgraded to **Free** without payment; the 4 Jan 2027 billing
date is gone and no payment information exists. Rewind Backups
for Jira was uninstalled from both source and target tenants the
same day; billing shows only a Reactivate option, no active
subscription, plan, price, cycle, or next bill date.

## Item-level verification report export (22 Dec 2026, historical production v6.7.0; current production v6.8.0)

Gap analysis and diff export expanded from aggregates to item level:
all six components (data, configuration, permission, workflow, user,
dependency) export their full changed/missing/extra item lists with
id/name/hash and field-level diffs for changed items. Permission
residuals are structured (permission-scheme name; space-permission
space + operation + target type + principal type/hash). The user
registry of the exporting installation is merged into the report;
app/system users stay hash-only (display name redacted), human
display names come only from the operator test-tenant registry, and
email addresses are never exported.

The export is a timestamped, copyable plain-text report in the app UI
("Item-level verification report export" section under both the live
capture diff and the recorded-real fixture diff), schema
`backupblindspot.item-level-verification-report/v1`
(`src/item-level-export.js`). Diff item lists are uncapped for the
export (`fullItemLists`); `itemListsComplete` is true only when list
lengths match the exact diff counts, and a capped diff warns it is
not exhaustive. Score, credit, and verdict criteria are unchanged:
live full tenant remains **90.3/100 RECOVERY PARTIALLY PROVEN**,
ceiling 93.7. Regression tests `test/item-level-export.test.js`
(5 tests: uncapped >50 lists with identical score, all-six-component
residuals, structured permission naming, registry merge with app
hash-only privacy, capped-export warning); suite then **303/303** (historical;
current suite 307/307 after the recorded-live verifier tests).
Historical production **v6.7.0** was then deployed (forge lint clean), source and target
installations major 6 Up-to-date; current production is **v6.8.0**
(deployed 22 Dec 2026, installations major 6 Up-to-date). Checklist scenario 9 (compare
source and target, every difference identified) moves PARTIAL ->
PROVEN on this export; see `docs/VERIFICATION-CHECKLIST-20261222.md`.

## Recorded live 90.3 export bundle — judge recomputation (22 Dec 2026)

The live item-level verification report export was recorded at
`2026-12-21T23:55:16.618Z` with `itemListsComplete=true` and
certificate `437aca17…` (prefix recorded; full hash/signature not
shipped). It supersedes the first 90.3 print (certificate
`80663adc…`) as the latest recorded diff; score and verdict are
unchanged: **90.3/100 RECOVERY PARTIALLY PROVEN**, honest ceiling
**93.7**. Exact recorded components: data credit **0.7813**
(37 identical, 26 changed, 1 missing, 1 extra), configuration
**IDENTICAL 101/101**, permission credit **0.99** (712 identical,
3 changed, 0 missing, 0 extra; changed residuals named: KAN, SAM1
and SRT2 Simplified Permission Scheme — superseding the earlier
710/4/1/1 judge-pack wording), workflow **IDENTICAL 22/22**
(project workflow status structure per issue type only; global
workflow registry, schemes/assignments, transitions, validators,
conditions and post-functions not captured), user credit **0.7054**
(38/3/2/15), dependency **IDENTICAL 7/7**.

Shipped for judge recomputation as
`docs/recorded-live-90-3/bundle.json`, source label
**recorded-live-export**, canonical SHA-256 `c918f8eb…`, with two
independent verifiers (`connector/verify-recorded-live-90-3.mjs`,
`connector/verify-recorded-live-90-3.py`, wired into
`npm run verify:evidence`) that re-derive credits, score, ceiling
and verdict from the exact counts and reject tampering even when the
checksum is recomputed (recorded facts are pinned in each verifier;
`test/recorded-live-90-3.test.js`, suite **307/307**). Guide:
`docs/recorded-live-90-3/README.md`.

Manifest reconciliation: the `d1c71d59…` source / `89713b4a…`
restored fingerprints and the data 64→60, user 41→52 counts quoted
in the judge pack belong to the **87.2 rung**; the `2dbad318…`
permission-585 source capture (21 Dec 14:22–14:23 WIB) is earlier
still. The recorded 90.3 counts are source data 64, configuration
101, permission 715, workflow 22, user 43, dependency 7 → restored
64 / 101 / 715 / 22 / 56 / 7. **Raw source/restored manifests for
the recorded export are not in this repo and are not fabricated**;
the full item-list text is likewise not shipped, so manifest hashes
and data/user residual item names are not re-derivable from the repo
alone. **Screenshot 90.3: pending-browser-video** (the shipped
target screenshot PDF shows the 87.2 rung and predates 90.3).

Deploy completed (22 Dec 2026): the workflow-boundary wording in the
UI source (commit `490d751`) is **now deployed** — production
**v6.8.0** was deployed 22 Dec 2026, installations major 6 Up-to-date
(same major as historical v6.7.0). The production UI shows that exact
text; the boundary is also stated in README/docs/manifest and source.
Suite remains **307/307**, score **90.3/100 RECOVERY PARTIALLY
PROVEN**, ceiling **93.7**, certificate `437aca17…`,
`itemListsComplete=true`, screenshot 90.3 pending-browser-video.

## Final demo video (22 Dec 2026 — current state)

Demo video (public, 3:03): https://youtu.be/EsVnLO6ZqGs — the final video,
published 22 Dec 2026, superseding the 19 Dec 2026 v3 video link in
the dated pre-submit audit entry above (kept as labelled history).
It shows the recorded live 90.3/100 RECOVERY PARTIALLY PROVEN diff,
ceiling 93.7, item-level residuals, the workflow-boundary scope, the
23/23 proven-scope drill (labelled), and `npm run
verify:recorded-live` / `npm test` 307/307. No deploy or score change
accompanied this video sync; production remains v6.8.0.
