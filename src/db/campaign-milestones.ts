import { query } from './index.js';

export interface MilestoneState {
  campaign_id: string;
  count: number;
  fired: Record<string, boolean>;
}

/**
 * Atomically +1 the campaign's approved-sale counter and return the fresh
 * count. Upserts the state row on first sale.
 */
export async function recordSale(campaignId: string): Promise<number> {
  const r = await query<{ count: number }>(
    `INSERT INTO campaign_milestone_state (campaign_id, count)
     VALUES ($1, 1)
     ON CONFLICT (campaign_id)
       DO UPDATE SET count = campaign_milestone_state.count + 1, updated_at = now()
     RETURNING count`,
    [campaignId],
  );
  return r.rows[0]?.count ?? 0;
}

/**
 * Claim a milestone (keyed by its target count) so it fires exactly once.
 * Returns true for the ONE caller that flips it from unfired to fired, false
 * if it was already fired (or claimed concurrently).
 */
export async function claim(campaignId: string, key: string): Promise<boolean> {
  const r = await query(
    `UPDATE campaign_milestone_state
       SET fired = jsonb_set(fired, ARRAY[$2], 'true'::jsonb), updated_at = now()
     WHERE campaign_id = $1 AND NOT (fired ? $2)`,
    [campaignId, key],
  );
  return (r.rowCount ?? 0) > 0;
}

/**
 * Release a previously-claimed milestone key (drop it from `fired`), so a later
 * sale re-fires it. Used when a post reached no group — the claim must not
 * permanently swallow a message that never actually went out.
 */
export async function release(campaignId: string, key: string): Promise<void> {
  await query(
    `UPDATE campaign_milestone_state SET fired = fired - $2, updated_at = now() WHERE campaign_id = $1`,
    [campaignId, key],
  );
}

/** Read the current state (null when no sale has been recorded yet). */
export async function get(campaignId: string): Promise<MilestoneState | null> {
  const r = await query<MilestoneState>(
    `SELECT campaign_id, count, fired FROM campaign_milestone_state WHERE campaign_id = $1`,
    [campaignId],
  );
  return r.rows[0] ?? null;
}

/**
 * Seed the counter and fired set — used to initialize a campaign that already
 * has sales before milestones were turned on, so only FUTURE crossings fire.
 * `firedKeys` marks milestones already passed at seed time.
 */
export async function seed(campaignId: string, count: number, firedKeys: string[] = []): Promise<MilestoneState> {
  const fired: Record<string, boolean> = {};
  for (const k of firedKeys) fired[k] = true;
  const r = await query<MilestoneState>(
    `INSERT INTO campaign_milestone_state (campaign_id, count, fired)
     VALUES ($1, $2, $3::jsonb)
     ON CONFLICT (campaign_id)
       DO UPDATE SET count = $2, fired = $3::jsonb, updated_at = now()
     RETURNING campaign_id, count, fired`,
    [campaignId, count, JSON.stringify(fired)],
  );
  return r.rows[0]!;
}
