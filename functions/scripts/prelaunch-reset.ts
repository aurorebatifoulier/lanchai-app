// Pre-launch reset (logic: ./prelaunchReset.ts) — ONE-TIME, owner only.
//   cd functions
//   npm run reset:prelaunch                   → DRY RUN: inventory (DELETE / KEEP per collection
//                                               and Storage folder, blockers); writes / completes
//                                               scripts/reset-choices.json (gitignored)
//   (edit scripts/reset-choices.json: "keep": true / false for every product, collection /
//    pack, home slide and promo code; "keepAccounts": ["email or uid", …])
//   npm run reset:prelaunch -- --run --backup-done=gs://lanchai-app-backups/firestore-2026-11-30
//                                             → checks the Firestore export, asks you to TYPE the
//                                               project id, then resets
//   npm run reset:prelaunch -- --unlock       → only if a run was killed: restores the email
//                                               setting and removes config/resetLock
// BACKUP FIRST (see CLAUDE.md "Pre-launch reset"): gcloud firestore export + gcloud storage cp
// + firebase auth:export. During --run NOTHING is sent: config/resetLock pauses every trigger,
// scheduled job and email (the deployed functions must include functions/src/resetLock.ts),
// and email test mode is forced; both are restored at the end, even after a failure / Ctrl+C.
// Credentials: your own Google account (`gcloud auth application-default login`). Refuses the
// emulators and a non-interactive shell (--run).
import * as admin from 'firebase-admin';
import { createInterface } from 'node:readline/promises';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import {
  planReset, runReset, describeReset, blockers, choicesTemplate, lockAndRun, unlock, checkBackup, leftToDelete,
  type ResetChoices,
} from './prelaunchReset';

const CHOICES = path.join(__dirname, 'reset-choices.json');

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

function readChoices(): ResetChoices {
  if (!existsSync(CHOICES)) return {};
  try {
    return JSON.parse(readFileSync(CHOICES, 'utf8')) as ResetChoices;
  } catch (err) {
    throw new Error(`${CHOICES} is not valid JSON: ${(err as Error).message}`);
  }
}

async function main() {
  const run = process.argv.includes('--run');
  const project = projectId();
  if (process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_AUTH_EMULATOR_HOST || process.env.FIREBASE_STORAGE_EMULATOR_HOST) {
    throw new Error('Emulator variables are set — unset them to target the real project (tests call the logic directly).');
  }
  admin.initializeApp({ projectId: project, storageBucket: arg('bucket') ?? `${project}.firebasestorage.app` });

  if (process.argv.includes('--unlock')) {
    const done = await unlock(line => console.log(`• ${line}`));
    console.log(done ? '✓ Unlocked.' : 'No reset lock — nothing to do.');
    return;
  }

  const choices = readChoices();
  const plan = await planReset(choices);
  console.log(`\n${describeReset(plan)}\n`);

  if (!run) {
    writeFileSync(CHOICES, `${JSON.stringify(choicesTemplate(plan, choices), null, 2)}\n`);
    console.log(`Choices file: ${CHOICES}\n  Review EVERY entry ("keep": true / false — suggestions only, from the flags) and add the renter accounts to keep in "keepAccounts".`);
    console.log('DRY RUN — nothing was changed. Back up, then add `-- --run --backup-done=gs://…`.');
    return;
  }

  const blocks = blockers(plan);
  if (blocks.length) throw new Error(`Not starting — ${blocks.length} blocker(s) above.`);
  const backup = arg('backup-done');
  if (!backup) throw new Error('Back up first, then pass --backup-done=gs://lanchai-app-backups/firestore-YYYY-MM-DD (see the commands in CLAUDE.md).');
  const backupProblem = await checkBackup(backup);
  if (backupProblem) throw new Error(backupProblem);
  console.log(`Backup found: ${backup}`);
  if (!process.stdin.isTTY || process.env.CI) throw new Error('Run it yourself in a terminal.');

  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const typed = (await rl.question(`This DELETES everything listed above, for good. Type the project id "${project}" to continue: `)).trim();
  rl.close();
  if (typed !== project) { console.log('Cancelled — nothing was changed.'); return; }

  let aborted = false;
  process.on('SIGINT', () => {
    if (aborted) process.exit(130);
    aborted = true;
    console.log('\nStopping after the current step (restoring the email setting)… Ctrl+C again to quit at once (then run --unlock).');
  });
  const log = (line: string) => console.log(`• ${line}`);
  const summary = await lockAndRun(touch => runReset(plan, {
    log,
    checkpoint: async () => { if (aborted) throw new Error('Interrupted — run again to finish (it is safe to repeat).'); await touch(); },
  }), { log });

  console.log('\n✓ Reset done.');
  for (const [k, v] of Object.entries(summary)) console.log(`  ${k.padEnd(26)} ${v}`);
  const after = await planReset(readChoices());
  console.log(`\nWHAT'S LEFT\n${describeReset(after)}\n`);
  const left = leftToDelete(after);
  console.log(left === 0 ? '✓ Nothing left to delete — only what you kept.' : `${left} item(s) still to delete — run again.`);
}

main().catch(err => { console.error(`\n✗ ${(err as Error).message}`); process.exit(1); });
