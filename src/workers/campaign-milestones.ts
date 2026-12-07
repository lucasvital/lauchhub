import type { CampaignRow, SaleMilestone } from '../db/campaigns.js';
import * as milestonesDb from '../db/campaign-milestones.js';
import { resolveSendflowTargets } from '../shared/sendflow-targets.js';
import { sendGroupTextMessage } from '../integrations/sendflow/client.js';
import { logger } from '../shared/logger.js';

const log = logger.child({ component: 'campaign-milestones' });

export interface MilestoneDeps {
  /** Record one approved sale and return the fresh cumulative count. */
  recordSale?: (campaignId: string) => Promise<number>;
  /** Claim a milestone key so it fires once. */
  claim?: (campaignId: string, key: string) => Promise<boolean>;
  /** Post a text to one SendFlow group. */
  sendGroup?: (text: string, t: { releaseId: string; accountId: string; groupId: string }) => Promise<void>;
  /** Delay between per-group sends / inline retries (ms). */
  sleepMs?: number;
}

/**
 * Pure: milestones whose target count has been reached at `count`, ordered by
 * count ascending so they fire in sequence. `firedKeys` are already-fired
 * counts (as strings) to skip — the DB claim is still the real guard, this just
 * avoids obviously-redundant work.
 */
export function dueMilestones(
  milestones: SaleMilestone[],
  count: number,
  firedKeys: ReadonlySet<string> = new Set(),
): SaleMilestone[] {
  return milestones
    .filter((m) => Number.isFinite(m.count) && m.count > 0 && m.count <= count)
    .filter((m) => !firedKeys.has(String(m.count)))
    .filter((m) => (m.text ?? '').trim() !== '')
    .sort((a, b) => a.count - b.count);
}

async function sleep(ms: number): Promise<void> {
  if (ms > 0) await new Promise<void>((r) => setTimeout(r, ms));
}

async function defaultSendGroup(
  text: string,
  t: { releaseId: string; accountId: string; groupId: string },
): Promise<void> {
  await sendGroupTextMessage({
    releaseId: t.releaseId,
    accountId: t.accountId,
    groupIds: [t.groupId],
    messageText: text,
  });
}

/** Post one milestone text to every configured group, one send per group. */
async function announce(campaign: CampaignRow, text: string, deps: MilestoneDeps): Promise<void> {
  const sendGroup = deps.sendGroup ?? defaultSendGroup;
  const sleepMs = deps.sleepMs ?? 500;
  const groups: { releaseId: string; accountId: string; groupId: string }[] = [];
  for (const t of resolveSendflowTargets(campaign)) {
    if (!t.accountId) continue;
    for (const gid of t.groupIds ?? []) if (gid) groups.push({ releaseId: t.releaseId, accountId: t.accountId, groupId: gid });
  }
  for (let i = 0; i < groups.length; i += 1) {
    const g = groups[i]!;
    let ok = false;
    for (let attempt = 1; attempt <= 3 && !ok; attempt += 1) {
      try {
        await sendGroup(text, g);
        ok = true;
      } catch (err) {
        log.warn({ err, campaign: campaign.id, group: g.groupId, attempt }, 'milestone_post_failed');
        if (attempt < 3) await sleep(sleepMs);
      }
    }
    if (ok) log.info({ campaign: campaign.id, group: g.groupId }, 'milestone_posted');
    if (i < groups.length - 1) await sleep(sleepMs);
  }
}

/**
 * Register one approved sale for a campaign and fire any milestone message(s)
 * whose target count was just reached. Coupon-independent: counts every
 * approved purchase that reaches this point in the webhook. Each milestone is
 * claimed atomically so it posts exactly once, even under concurrent webhooks.
 */
export async function onCampaignSale(campaign: CampaignRow, deps: MilestoneDeps = {}): Promise<void> {
  const milestones = campaign.sales_milestones ?? [];
  if (milestones.length === 0) return;

  const recordSale = deps.recordSale ?? milestonesDb.recordSale;
  const claim = deps.claim ?? milestonesDb.claim;

  const count = await recordSale(campaign.id);
  for (const m of dueMilestones(milestones, count)) {
    const key = String(m.count);
    if (await claim(campaign.id, key)) {
      log.info({ campaign: campaign.id, milestone: key, count }, 'milestone_due');
      await announce(campaign, m.text, deps);
    }
  }
}
