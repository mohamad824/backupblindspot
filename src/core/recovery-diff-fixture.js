// Recorded-real Semantic Recovery Diff fixture (20 Dec 2026 observations).
//
// HONEST LABEL: this is a composite fixture assembled ONLY from blindspots
// already documented in this repo (docs/REAL-EXPORT-RESTORE-BLINDSPOT.md,
// docs/EMPTY-TENANT-DRILL.md) so the diff surface can be exercised end to
// end. It is NOT one live restore run and NOT new live evidence:
//   - KAN-7 → KAN-8: ONE issue backed up, permanently deleted, restored via
//     Rewind as KAN-8 (summary/status/priority/reporter preserved; key NOT
//     preserved, Created reset to restore time).
//   - SRT2-1..3 / SVS2-1..3: Data-transfer restore verified 7/7 by JQL
//     (presence only here).
//   - SVS2-4: priority Low -> "Low (migrated)", status Done with Resolution
//     Unresolved after transfer. The source resolution value was not
//     recorded, so the fixture encodes resolution absent-before /
//     Unresolved-after and the diff flags it for adjudication; it does not
//     claim a specific lost resolution value.
//   - Confluence checklist page id 851971 -> 5439504 (identity remapped).
//   - Permission/workflow registries absent from the export files;
//     configuration, user identity mapping and dependencies (Marketplace
//     apps, automation, IdP) untested/not carried => UNVERIFIED.
// Pure clean/empty Atlassian tenant restore remains NOT PROVEN.
import { semanticRecoveryDiff } from './semantic-recovery-diff.js';

export const RECORDED_REAL_LABEL =
  'recorded-real fixture (documented 20 Dec 2026 blindspots; composite, not a live run, not new evidence)';

const presence = id => ({ id, fields: { presence: 'verified' },
  provenance: 'documented present after restore (presence only)' });

export function recordedRealManifests() {
  const source = {
    label: `before — source scope (${RECORDED_REAL_LABEL})`,
    origin: 'recorded-real-fixture',
    components: {
      data: { present: true, items: [
        { id: 'KAN-7', fields: { presence: 'verified', created: 'original' },
          provenance: 'issue backed up then permanently deleted before Rewind restore' },
        presence('SRT2-1'), presence('SRT2-2'), presence('SRT2-3'),
        presence('SVS2-1'), presence('SVS2-2'), presence('SVS2-3'),
        { id: 'SVS2-4', fields: { priority: 'Low', status: 'Done' },
          provenance: 'seed Task Low Done (INDIA-0502); source resolution not recorded' },
        { id: '851971', fields: { title: 'checklist page', spaceKey: 'SVS2' },
          provenance: 'Confluence checklist page id before transfer' },
      ] },
      // configuration / permission / workflow / user / dependency registries
      // were not carried by the export files and were not proven restored:
      // absent here on purpose => UNVERIFIED, never identical.
    },
  };
  const restored = {
    label: `after — restored scope (${RECORDED_REAL_LABEL})`,
    origin: 'recorded-real-fixture',
    targetKind: 'isolated-empty',
    components: {
      data: { present: true, items: [
        { id: 'KAN-8', restoredFrom: 'KAN-7',
          fields: { presence: 'verified', created: 'reset-to-restore-time' },
          provenance: 'Rewind restored deleted KAN-7 as KAN-8; key not preserved, Created reset' },
        presence('SRT2-1'), presence('SRT2-2'), presence('SRT2-3'),
        presence('SVS2-1'), presence('SVS2-2'), presence('SVS2-3'),
        { id: 'SVS2-4', fields: { priority: 'Low (migrated)', status: 'Done',
            resolution: 'Unresolved' },
          provenance: 'documented after Data transfer: Low (migrated), Done/Resolution Unresolved' },
        { id: '5439504', restoredFrom: '851971',
          fields: { title: 'checklist page', spaceKey: 'SVS2' },
          provenance: 'documented Confluence page id after transfer' },
      ] },
    },
  };
  return { source, restored };
}

export function recordedRealDiff() {
  const { source, restored } = recordedRealManifests();
  return { source, restored, diff: semanticRecoveryDiff(source, restored) };
}
