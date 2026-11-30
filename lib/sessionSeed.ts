import { useSyncExternalStore } from 'react';

// The renter-side product rotation seed (utils/seededShuffle.ts) — ONE per app session,
// in memory only: drawn when this module loads (every app open), replaced by the Home
// pull-to-refresh (newSessionSeed). Home rails and Explore "Recommended" share it, so the
// order stays stable while scrolling, going back or filtering.

const draw = () => (Math.floor(Math.random() * 0x100000000) >>> 0);

let seed = draw();
const listeners = new Set<() => void>();

export function getSessionSeed(): number {
  return seed;
}

/** A new rotation (Home pull-to-refresh). */
export function newSessionSeed(): number {
  seed = draw();
  listeners.forEach(l => l());
  return seed;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useSessionSeed(): number {
  return useSyncExternalStore(subscribe, getSessionSeed, getSessionSeed);
}
