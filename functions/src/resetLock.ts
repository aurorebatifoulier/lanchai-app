import * as admin from 'firebase-admin';
import * as logger from 'firebase-functions/logger';

// Pre-launch reset lock — config/resetLock { active, startedAt, expiresAtMs, previousEmailLive }.
// Written ONLY by functions/scripts/prelaunch-reset.ts (--run) and removed at its end, even
// when the run fails. While it is active, NOTHING goes out:
//   • sendEmail() sends nothing (security and owner alerts included) → 'paused';
//   • every scheduled job (trackJob) is skipped, without writing jobHealth;
//   • every Firestore trigger returns at once (first line `if (await resetInProgress()) return;`
//     — tests/unit/resetLock.test.ts fails while one doesn't) → no in-app notification,
//     loyalty change, audit entry, occupancy / hold rewrite or email from a trigger.
// The lock expires on its own after `expiresAtMs` (a crashed script never mutes the shop
// for good); the script extends it while it runs.

export const RESET_LOCK_DOC = 'resetLock'; // in `config`
const CACHE_MS = 10_000;
/** The script waits this long after locking, so every warm instance sees the lock. */
export const RESET_LOCK_SETTLE_MS = CACHE_MS + 5_000;

export interface ResetLockData { active?: unknown; expiresAtMs?: unknown }

export function resetLockActive(data: ResetLockData | null | undefined, nowMs: number): boolean {
  return data?.active === true && typeof data.expiresAtMs === 'number' && data.expiresAtMs > nowMs;
}

let cache: { at: number; on: boolean } | null = null;

/** True while a pre-launch reset is running (cached 10 s per instance; fail-open on a read error). */
export async function resetInProgress(): Promise<boolean> {
  const now = Date.now();
  if (cache && now - cache.at < CACHE_MS) return cache.on;
  let on = false;
  try {
    const snap = await admin.firestore().collection('config').doc(RESET_LOCK_DOC).get();
    on = resetLockActive(snap.data(), now);
  } catch (err) {
    logger.warn('[resetLock] read failed', { err: String(err) });
  }
  cache = { at: now, on };
  if (on) logger.info('[resetLock] pre-launch reset in progress — paused');
  return on;
}

/** Tests only. */
export function clearResetLockCache(): void {
  cache = null;
}
