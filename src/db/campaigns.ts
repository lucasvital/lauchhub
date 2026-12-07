import { query } from './index.js';
import type {
  ChatwootEventConfig,
  EventId,
  MauticEventConfig,
  MetaTemplateConfig,
  SendflowBroadcast,
  SendflowEventConfig,
  SendflowTarget,
  WorkerId,
} from '../types/job.js';

export interface CampaignRow {
  id: string;
  name: string;
  campaign_token: string;
  product_id: string | null;
  product_name: string | null;
  expert_name: string | null;
  sheets_id: string | null;
  sheets_tab: string | null;
  /** Per-campaign label written to the trailing "Aquisição" sheet column. */
  sheets_acquisition: string | null;
  // FK references — when null, the worker for that channel is effectively disabled
  chatwoot_instance_id: string | null;
  mautic_instance_id: string | null;
  // Per-campaign config
  chatwoot_inbox_id: number | null;
  chatwoot_event_config: Partial<Record<EventId, ChatwootEventConfig>>;
  mautic_event_config: Partial<Record<EventId, MauticEventConfig>>;
  // Meta worker now sends WhatsApp templates via Chatwoot's official WhatsApp
  // inbox — using the same chatwoot_instance_id + chatwoot_inbox_id as the
  // Chatwoot worker. No separate meta_instance needed.
  meta_templates: Partial<Record<EventId, MetaTemplateConfig>>;
  enabled_workers: Record<string, WorkerId[]>;
  /** When true, only process a webhook matching this campaign's offer. */
  match_by_product: boolean;
  /** Kiwify checkout codes that belong to this campaign (offer matching). */
  checkout_links: string[];
  /**
   * Funnel discriminator: when set, only process a webhook whose utm_term
   * contains this substring (e.g. "bbe-a2"). Disambiguates funnels that share
   * checkout links (order bumps), where checkout_link can't tell them apart.
   */
  utm_term_match: string | null;
  /** Discount coupon appended to the checkout URL ({{checkout_url}}). */
  coupon: string | null;
  /** UTM query fragment appended to {{checkout_url}} for tracking. */
  checkout_utm: string | null;
  /** SendFlow release (campaign) id + group ids to remove buyers from. */
  sendflow_release_id: string | null;
  sendflow_group_ids: string[];
  /** SendFlow connected account that sends direct messages. */
  sendflow_account_id: string | null;
  /**
   * Multi-release targets: groups across several SendFlow releases, each with
   * its own account. When non-empty this supersedes the single fields above
   * (which stay for back-compat). Post + remove run for every target.
   */
  sendflow_targets: SendflowTarget[];
  /** Per-event direct WhatsApp text messages sent via SendFlow. */
  sendflow_messages: Partial<Record<EventId, SendflowEventConfig>>;
  /** Minutes to wait after the welcome message before removing the buyer. */
  sendflow_remove_delay_minutes: number;
  /** Recurring scheduled group broadcasts (message + optional video). */
  sendflow_broadcasts: SendflowBroadcast[];
  /** Tally form integration: when enabled, form responses tag/segment in Mautic. */
  tally_enabled: boolean;
  /** Mautic ops (tags/segments) applied to whoever submits the Tally form. */
  tally_mautic: MauticEventConfig | null;
  /** Black Friday coupon ladder this campaign feeds (FK → coupon_ladders). */
  coupon_ladder_id: string | null;
  /** Sale-count milestones: post copy to groups at the Nth approved purchase. */
  sales_milestones: SaleMilestone[];
  active: boolean;
  created_at: Date;
  updated_at: Date;
}

export interface CampaignCreateInput {
  name: string;
  campaign_token: string;
  product_id?: string | null;
  product_name?: string | null;
  expert_name?: string | null;
  sheets_id?: string | null;
  sheets_tab?: string | null;
  sheets_acquisition?: string | null;
  chatwoot_instance_id?: string | null;
  mautic_instance_id?: string | null;
  chatwoot_inbox_id?: number | null;
  chatwoot_event_config?: Partial<Record<EventId, ChatwootEventConfig>>;
  mautic_event_config?: Partial<Record<EventId, MauticEventConfig>>;
  meta_templates?: Partial<Record<EventId, MetaTemplateConfig>>;
  enabled_workers?: Record<string, WorkerId[]>;
  match_by_product?: boolean;
  checkout_links?: string[];
  utm_term_match?: string | null;
  coupon?: string | null;
  checkout_utm?: string | null;
  sendflow_release_id?: string | null;
  sendflow_group_ids?: string[];
  sendflow_account_id?: string | null;
  sendflow_targets?: SendflowTarget[];
  sendflow_messages?: Partial<Record<EventId, SendflowEventConfig>>;
  sendflow_remove_delay_minutes?: number;
  sendflow_broadcasts?: SendflowBroadcast[];
  tally_enabled?: boolean;
  tally_mautic?: MauticEventConfig | null;
  coupon_ladder_id?: string | null;
  active?: boolean;
}

export interface CampaignUpdateInput {
  name?: string;
  product_id?: string | null;
  product_name?: string | null;
  expert_name?: string | null;
  sheets_id?: string | null;
  sheets_tab?: string | null;
  sheets_acquisition?: string | null;
  chatwoot_instance_id?: string | null;
  mautic_instance_id?: string | null;
  chatwoot_inbox_id?: number | null;
  chatwoot_event_config?: Partial<Record<EventId, ChatwootEventConfig>>;
  mautic_event_config?: Partial<Record<EventId, MauticEventConfig>>;
  meta_templates?: Partial<Record<EventId, MetaTemplateConfig>>;
  enabled_workers?: Record<string, WorkerId[]>;
  match_by_product?: boolean;
  checkout_links?: string[];
  utm_term_match?: string | null;
  coupon?: string | null;
  checkout_utm?: string | null;
  sendflow_release_id?: string | null;
  sendflow_group_ids?: string[];
  sendflow_account_id?: string | null;
  sendflow_targets?: SendflowTarget[];
  sendflow_messages?: Partial<Record<EventId, SendflowEventConfig>>;
  sendflow_remove_delay_minutes?: number;
  sendflow_broadcasts?: SendflowBroadcast[];
  tally_enabled?: boolean;
  tally_mautic?: MauticEventConfig | null;
  coupon_ladder_id?: string | null;
  sales_milestones?: SaleMilestone[];
}

/** One sale-count milestone: when the Nth approved sale lands, post `text`. */
export interface SaleMilestone {
  count: number;
  text: string;
  label?: string;
}

const ALL_COLS = `
  id, name, campaign_token, product_id, product_name, expert_name,
  sheets_id, sheets_tab, sheets_acquisition,
  chatwoot_instance_id, chatwoot_inbox_id, chatwoot_event_config,
  mautic_instance_id, mautic_event_config,
  meta_templates,
  enabled_workers, match_by_product, checkout_links, utm_term_match, coupon, checkout_utm,
  sendflow_release_id, sendflow_group_ids, sendflow_account_id, sendflow_targets, sendflow_messages,
  sendflow_remove_delay_minutes, sendflow_broadcasts,
  tally_enabled, tally_mautic,
  coupon_ladder_id, sales_milestones,
  active, created_at, updated_at
`;

export async function findByToken(token: string): Promise<CampaignRow | null> {
  const r = await query<CampaignRow>(
    `SELECT ${ALL_COLS} FROM campaigns WHERE campaign_token = $1`,
    [token],
  );
  return r.rows[0] ?? null;
}

export async function findById(id: string): Promise<CampaignRow | null> {
  const r = await query<CampaignRow>(`SELECT ${ALL_COLS} FROM campaigns WHERE id = $1`, [id]);
  return r.rows[0] ?? null;
}

export interface ListOptions {
  active?: boolean;
  query?: string;
  limit?: number;
  offset?: number;
}

export async function list(opts: ListOptions = {}): Promise<CampaignRow[]> {
  const where: string[] = [];
  const params: unknown[] = [];

  if (opts.active !== undefined) {
    params.push(opts.active);
    where.push(`active = $${params.length}`);
  }

  if (opts.query) {
    params.push(`%${opts.query.toLowerCase()}%`);
    where.push(
      `(LOWER(name) LIKE $${params.length} OR LOWER(campaign_token) LIKE $${params.length} OR LOWER(COALESCE(product_name,'')) LIKE $${params.length} OR LOWER(COALESCE(expert_name,'')) LIKE $${params.length})`,
    );
  }

  const whereClause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const limit = opts.limit ?? 100;
  const offset = opts.offset ?? 0;
  params.push(limit, offset);

  const r = await query<CampaignRow>(
    `SELECT ${ALL_COLS} FROM campaigns ${whereClause} ORDER BY created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return r.rows;
}

export async function create(input: CampaignCreateInput): Promise<CampaignRow> {
  const r = await query<CampaignRow>(
    `INSERT INTO campaigns
       (name, campaign_token, product_id, product_name, expert_name,
        sheets_id, sheets_tab,
        chatwoot_instance_id, chatwoot_inbox_id, chatwoot_event_config,
        mautic_instance_id, mautic_event_config,
        meta_templates,
        enabled_workers, match_by_product, checkout_links, coupon,
        sendflow_release_id, sendflow_group_ids, sendflow_account_id, sendflow_messages,
        sendflow_broadcasts, sheets_acquisition, sendflow_remove_delay_minutes,
        utm_term_match, checkout_utm, active, tally_enabled, tally_mautic, coupon_ladder_id,
        sendflow_targets)
     VALUES ($1,$2,$3,$4,$5,
             $6,$7,
             $8,$9,$10::jsonb,
             $11,$12::jsonb,
             $13::jsonb,
             $14::jsonb,$15,$16::jsonb,$17,
             $18,$19::jsonb,$20,$21::jsonb,$22::jsonb,$23,$24,$25,$26,$27,$28,$29::jsonb,$30,
             $31::jsonb)
     RETURNING ${ALL_COLS}`,
    [
      input.name,
      input.campaign_token,
      input.product_id ?? null,
      input.product_name ?? null,
      input.expert_name ?? null,
      input.sheets_id ?? null,
      input.sheets_tab ?? null,
      input.chatwoot_instance_id ?? null,
      input.chatwoot_inbox_id ?? null,
      JSON.stringify(input.chatwoot_event_config ?? {}),
      input.mautic_instance_id ?? null,
      JSON.stringify(input.mautic_event_config ?? {}),
      JSON.stringify(input.meta_templates ?? {}),
      JSON.stringify(input.enabled_workers ?? {}),
      input.match_by_product ?? false,
      JSON.stringify(input.checkout_links ?? []),
      input.coupon ?? null,
      input.sendflow_release_id ?? null,
      JSON.stringify(input.sendflow_group_ids ?? []),
      input.sendflow_account_id ?? null,
      JSON.stringify(input.sendflow_messages ?? {}),
      JSON.stringify(input.sendflow_broadcasts ?? []),
      input.sheets_acquisition ?? null,
      input.sendflow_remove_delay_minutes ?? 0,
      input.utm_term_match ?? null,
      input.checkout_utm ?? null,
      input.active ?? true,
      input.tally_enabled ?? false,
      input.tally_mautic ? JSON.stringify(input.tally_mautic) : null,
      input.coupon_ladder_id ?? null,
      JSON.stringify(input.sendflow_targets ?? []),
    ],
  );
  const row = r.rows[0];
  if (!row) throw new Error('Insert returned no row');
  return row;
}

export async function update(id: string, patch: CampaignUpdateInput): Promise<CampaignRow | null> {
  const fields: string[] = [];
  const params: unknown[] = [];

  const setField = (col: string, value: unknown, jsonb = false) => {
    params.push(jsonb ? JSON.stringify(value) : value);
    fields.push(`${col} = $${params.length}${jsonb ? '::jsonb' : ''}`);
  };

  if (patch.name !== undefined) setField('name', patch.name);
  if (patch.product_id !== undefined) setField('product_id', patch.product_id);
  if (patch.product_name !== undefined) setField('product_name', patch.product_name);
  if (patch.expert_name !== undefined) setField('expert_name', patch.expert_name);
  if (patch.sheets_id !== undefined) setField('sheets_id', patch.sheets_id);
  if (patch.sheets_tab !== undefined) setField('sheets_tab', patch.sheets_tab);
  if (patch.sheets_acquisition !== undefined) setField('sheets_acquisition', patch.sheets_acquisition);
  if (patch.chatwoot_instance_id !== undefined) setField('chatwoot_instance_id', patch.chatwoot_instance_id);
  if (patch.chatwoot_inbox_id !== undefined) setField('chatwoot_inbox_id', patch.chatwoot_inbox_id);
  if (patch.chatwoot_event_config !== undefined) setField('chatwoot_event_config', patch.chatwoot_event_config, true);
  if (patch.mautic_instance_id !== undefined) setField('mautic_instance_id', patch.mautic_instance_id);
  if (patch.mautic_event_config !== undefined) setField('mautic_event_config', patch.mautic_event_config, true);
  if (patch.meta_templates !== undefined) setField('meta_templates', patch.meta_templates, true);
  if (patch.enabled_workers !== undefined) setField('enabled_workers', patch.enabled_workers, true);
  if (patch.match_by_product !== undefined) setField('match_by_product', patch.match_by_product);
  if (patch.checkout_links !== undefined) setField('checkout_links', patch.checkout_links, true);
  if (patch.utm_term_match !== undefined) setField('utm_term_match', patch.utm_term_match);
  if (patch.coupon !== undefined) setField('coupon', patch.coupon);
  if (patch.checkout_utm !== undefined) setField('checkout_utm', patch.checkout_utm);
  if (patch.sendflow_release_id !== undefined) setField('sendflow_release_id', patch.sendflow_release_id);
  if (patch.sendflow_group_ids !== undefined) setField('sendflow_group_ids', patch.sendflow_group_ids, true);
  if (patch.sendflow_account_id !== undefined) setField('sendflow_account_id', patch.sendflow_account_id);
  if (patch.sendflow_targets !== undefined) setField('sendflow_targets', patch.sendflow_targets, true);
  if (patch.sendflow_messages !== undefined) setField('sendflow_messages', patch.sendflow_messages, true);
  if (patch.sendflow_remove_delay_minutes !== undefined)
    setField('sendflow_remove_delay_minutes', patch.sendflow_remove_delay_minutes);
  if (patch.sendflow_broadcasts !== undefined) setField('sendflow_broadcasts', patch.sendflow_broadcasts, true);
  if (patch.tally_enabled !== undefined) setField('tally_enabled', patch.tally_enabled);
  if (patch.tally_mautic !== undefined) setField('tally_mautic', patch.tally_mautic, true);
  if (patch.coupon_ladder_id !== undefined) setField('coupon_ladder_id', patch.coupon_ladder_id);
  if (patch.sales_milestones !== undefined) setField('sales_milestones', patch.sales_milestones, true);

  if (fields.length === 0) {
    return findById(id);
  }

  params.push(id);
  const r = await query<CampaignRow>(
    `UPDATE campaigns SET ${fields.join(', ')} WHERE id = $${params.length} RETURNING ${ALL_COLS}`,
    params,
  );
  return r.rows[0] ?? null;
}

export async function setActive(id: string, active: boolean): Promise<CampaignRow | null> {
  const r = await query<CampaignRow>(
    `UPDATE campaigns SET active = $1 WHERE id = $2 RETURNING ${ALL_COLS}`,
    [active, id],
  );
  return r.rows[0] ?? null;
}

export async function setEnabledWorkers(
  id: string,
  eventId: EventId,
  workers: WorkerId[],
): Promise<CampaignRow | null> {
  const r = await query<CampaignRow>(
    `UPDATE campaigns
       SET enabled_workers = jsonb_set(enabled_workers, $1::text[], $2::jsonb, true)
     WHERE id = $3
     RETURNING ${ALL_COLS}`,
    [`{${eventId}}`, JSON.stringify(workers), id],
  );
  return r.rows[0] ?? null;
}
