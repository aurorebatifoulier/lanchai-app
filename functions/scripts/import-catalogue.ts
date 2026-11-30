// Catalogue import (logic: ./catalogueImport.ts, renter copy: ./catalogueCopy.ts) — owner only.
//   cd functions
//   npm run import:catalogue                  → DRY RUN: reads ../catalogue (sheets, photos,
//                                               xlsx), lists what would be created / filled and
//                                               what is skipped, writes catalogue/import-review.csv
//   npm run import:catalogue -- --run         → asks you to TYPE the project id, then creates
//                                               the NEW products as DRAFTS + uploads photos; on
//                                               existing ones only fills an empty perfectFor /
//                                               keyFeatures (never overwrites an admin edit)
//   --dir=<folder>   another catalogue folder · --project=<id> · --bucket=<name>
// Re-running is safe: same doc ids (from the LOC ids); an existing product is never
// overwritten. Never publishes anything.
// Credentials: your own Google account (`gcloud auth application-default login`).
import * as admin from 'firebase-admin';
import { createInterface } from 'node:readline/promises';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { planImport, runImport, describeImport, reviewCsv } from './catalogueImport';

function arg(name: string): string | null {
  const a = process.argv.find(x => x.startsWith(`--${name}=`));
  return a ? a.slice(name.length + 3) : null;
}

function projectId(): string {
  const p = arg('project');
  if (p) return p;
  try {
    const rc = JSON.parse(readFileSync('../.firebaserc', 'utf8')) as { projects?: { default?: string } };
    if (rc.projects?.default) return rc.projects.default;
  } catch { /* no .firebaserc */ }
  throw new Error('No project: pass --project=<id>');
}

async function main() {
  const run = process.argv.includes('--run');
  const dir = path.resolve(arg('dir') ?? path.join(__dirname, '..', '..', 'catalogue'));
  const project = projectId();
  if (process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_STORAGE_EMULATOR_HOST) {
    throw new Error('Emulator variables are set — unset them to target the real project (tests call the logic directly).');
  }
  admin.initializeApp({ projectId: project, storageBucket: arg('bucket') ?? `${project}.firebasestorage.app` });

  const plan = await planImport(dir, { withFirestore: true });
  console.log(`\n${describeImport(plan)}\n`);
  const csv = path.join(dir, 'import-review.csv');
  writeFileSync(csv, reviewCsv(plan));
  console.log(`Review file: ${csv}`);

  if (!run) {
    console.log('DRY RUN — nothing was written. Review the CSV, then add `-- --run`.');
    return;
  }
  if (plan.blockers.length) throw new Error(`Not importing — ${plan.blockers.length} blocker(s) above.`);
  if (!process.stdin.isTTY || process.env.CI) throw new Error('Run it yourself in a terminal.');
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const typed = (await rl.question(`This creates ${plan.products.filter(p => !p.exists).length} DRAFT product(s) with their photos and fills empty fields on ${plan.products.filter(p => p.exists && p.fill.length).length}. Type the project id "${project}" to continue: `)).trim();
  rl.close();
  if (typed !== project) { console.log('Cancelled — nothing was written.'); return; }

  const res = await runImport(plan, line => console.log(`• ${line}`));
  for (const w of res.warnings) console.log(`  ⚠ ${w}`);
  console.log(`\n✓ ${res.created} created (drafts), ${res.filled} filled, ${res.unchanged} unchanged, ${res.photos} photos uploaded. Check them in Admin → Products before publishing.`);
}

main().catch(err => { console.error(`\n✗ ${(err as Error).message}`); process.exit(1); });
