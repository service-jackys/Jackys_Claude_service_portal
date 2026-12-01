import { createHash } from 'node:crypto';

// Fingerprint of everything that decides the stored revenue figures (modification #339). When it differs
// from the one saved at the last recalculation, the dashboard recalculates once by itself.

export const FINGERPRINT_PARTS = [
  'release',
  'masters',
  'fridge',
  'rates',
  'transport',
  'salesmen',
] as const;
export type FingerprintPart = (typeof FINGERPRINT_PARTS)[number];

export interface Fingerprint {
  hash: string;
  parts: Record<FingerprintPart, string>;
}

/** Same value, same text: object keys are sorted so key order never changes the hash. */
export function stableText(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map(stableText).join(',')}]`;
  const o = value as Record<string, unknown>;
  return `{${Object.keys(o)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableText(o[k])}`)
    .join(',')}}`;
}

const sha = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 16);

export function buildFingerprint(inputs: Record<FingerprintPart, unknown>): Fingerprint {
  const parts = Object.fromEntries(
    FINGERPRINT_PARTS.map((p) => [p, sha(stableText(inputs[p]))]),
  ) as Record<FingerprintPart, string>;
  return { hash: sha(FINGERPRINT_PARTS.map((p) => parts[p]).join('|')), parts };
}

export const PART_LABELS: Record<FingerprintPart, string> = {
  release: 'a new portal release',
  masters: 'Pricing Masters (tiers or flat rates)',
  fridge: 'fridge or re-price settings',
  rates: 'locked custom rates',
  transport: 'transport rules',
  salesmen: 'the Salesmen list or its spellings',
};

/** Which parts differ. A missing saved fingerprint (never recalculated since this feature) counts as everything. */
export function changedParts(saved: Fingerprint | null | undefined, now: Fingerprint) {
  if (!saved?.parts) return [...FINGERPRINT_PARTS];
  return FINGERPRINT_PARTS.filter((p) => saved.parts[p] !== now.parts[p]);
}

export function describeChange(parts: readonly FingerprintPart[]): string {
  return parts.map((p) => PART_LABELS[p]).join(', ');
}
