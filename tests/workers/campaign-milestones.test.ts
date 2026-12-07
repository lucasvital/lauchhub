import { describe, it, expect } from 'vitest';
import { dueMilestones } from '../../src/workers/campaign-milestones.js';
import type { SaleMilestone } from '../../src/db/campaigns.js';

const M: SaleMilestone[] = [
  { count: 12, text: 'a' },
  { count: 23, text: 'b' },
  { count: 45, text: 'c' },
  { count: 0, text: 'ignored (count 0)' },
  { count: 30, text: '   ' }, // blank text → never fires
];

describe('dueMilestones', () => {
  it('fires nothing below the first target', () => {
    expect(dueMilestones(M, 11)).toEqual([]);
  });
  it('fires the milestone exactly at its count', () => {
    expect(dueMilestones(M, 12).map((m) => m.count)).toEqual([12]);
  });
  it('returns all reached milestones in ascending order, skipping count<=0 and blank text', () => {
    expect(dueMilestones(M, 45).map((m) => m.count)).toEqual([12, 23, 45]);
  });
  it('skips already-fired counts', () => {
    expect(dueMilestones(M, 45, new Set(['12', '23'])).map((m) => m.count)).toEqual([45]);
  });
});
