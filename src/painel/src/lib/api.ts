const BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');
const TOKEN_KEY = 'lh_token';

export interface ApiError extends Error {
  status: number;
  code?: string;
}

class HttpError extends Error implements ApiError {
  constructor(
    message: string,
    public status: number,
    public code?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/**
 * Auth token storage.
 * Safari (and any browser with ITP blocking 3rd-party cookies) needs the JWT
 * sent as `Authorization: Bearer`. We keep it in localStorage and always send
 * the header when present; the backend also accepts the HttpOnly cookie set
 * by /api/login as fallback.
 */
export const auth = {
  getToken(): string | null {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  },
  setToken(t: string | null): void {
    try {
      if (t) localStorage.setItem(TOKEN_KEY, t);
      else localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* ignore */
    }
  },
};

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = auth.getToken();
  const headers: Record<string, string> = {
    ...((init.headers as Record<string, string>) ?? {}),
  };
  // Only set Content-Type when we actually have a body — Fastify rejects
  // empty bodies sent with `Content-Type: application/json`.
  if (init.body !== undefined && init.body !== null && init.body !== '') {
    headers['Content-Type'] = headers['Content-Type'] ?? 'application/json';
  }
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${BASE}${path}`, {
    credentials: 'include',
    ...init,
    headers,
  });

  if (res.status === 401) {
    throw new HttpError('unauthorized', 401, 'unauthorized');
  }

  const text = await res.text();
  const body = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  if (!res.ok) {
    throw new HttpError(
      (body.error as string | undefined) ?? `HTTP ${res.status}`,
      res.status,
      body.error as string | undefined,
    );
  }
  return body as T;
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) }),
  patch: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'PATCH', body: body === undefined ? undefined : JSON.stringify(body) }),
  put: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'PUT', body: body === undefined ? undefined : JSON.stringify(body) }),
  del: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
};

export type WorkerId = 'sheets' | 'chatwoot' | 'mautic' | 'meta' | 'sendflow';

export type EventId =
  | 'compra_aprovada'
  | 'carrinho_abandonado'
  | 'pix_gerado'
  | 'boleto_gerado'
  | 'compra_recusada'
  | 'compra_reembolsada'
  | 'subscription_canceled'
  | 'subscription_renewed';

/** One SendFlow destination: a release, its sending account, and its groups. */
export interface SendflowTarget {
  releaseId: string;
  accountId: string | null;
  groupIds: string[];
}

export interface MauticEventConfig {
  segments_add: number[];
  segments_remove: number[];
  tags_add: string[];
  tags_remove: string[];
  custom_fields: Record<string, string>;
  skip_if_has_tag: string[];
}

export interface ChatwootEventConfig {
  labels_add: string[];
  labels_remove: string[];
  skip_if_has_label: string[];
}

export interface MetaTemplateConfig {
  template_name: string;
  template_params: Record<string, string>;
  language?: string;
  button_url_param?: string;
  /** Per-event UTM params that override the campaign checkout_utm for this
   *  template's {{checkout_url}}/{{checkout_suffix}}. Keys: utm_source,
   *  utm_medium, utm_campaign, utm_term, utm_content. */
  utm?: Record<string, string> | null;
}

export interface Campaign {
  id: string;
  name: string;
  campaign_token: string;
  product_id: string | null;
  product_name: string | null;
  expert_name: string | null;
  sheets_id: string | null;
  sheets_tab: string | null;
  sheets_acquisition: string | null;
  chatwoot_instance_id: string | null;
  mautic_instance_id: string | null;
  chatwoot_inbox_id: number | null;
  chatwoot_event_config: Partial<Record<EventId, ChatwootEventConfig>>;
  mautic_event_config: Partial<Record<EventId, MauticEventConfig>>;
  meta_templates: Partial<Record<EventId, MetaTemplateConfig>>;
  enabled_workers: Record<string, WorkerId[]>;
  match_by_product: boolean;
  checkout_links: string[];
  utm_term_match: string | null;
  coupon: string | null;
  checkout_utm: string | null;
  sendflow_release_id: string | null;
  sendflow_group_ids: string[];
  sendflow_account_id: string | null;
  sendflow_targets: SendflowTarget[];
  sendflow_messages: Partial<Record<EventId, SendflowEventConfig>>;
  sendflow_remove_delay_minutes: number;
  sendflow_broadcasts: SendflowBroadcast[];
  tally_enabled: boolean;
  tally_mautic: MauticEventConfig | null;
  coupon_ladder_id: string | null;
  sales_milestones: SaleMilestone[];
  active: boolean;
  created_at: string;
  updated_at: string;
}

/** Post copy to the campaign's groups when the Nth approved sale lands. */
export interface SaleMilestone {
  count: number;
  text: string;
  label?: string;
}

export interface InstanceSummary {
  id: string;
  name: string;
}

export interface MauticTagOption {
  id: number;
  tag: string;
}

export interface MauticSegmentOption {
  id: number;
  name: string;
  alias: string | null;
}

export interface MauticFieldOption {
  id: number;
  alias: string;
  label: string;
  type: string;
}

export interface ChatwootInboxOption {
  id: number;
  name: string;
  channel_type: string;
}

export interface ChatwootLabelOption {
  id: number;
  title: string;
  description?: string;
  color?: string;
}

export interface SheetTabOption {
  id: number;
  title: string;
}

export interface ChatwootTemplateOption {
  name: string;
  language: string;
  category?: string;
  status?: string;
  components: { type: string; text?: string }[];
}

export interface SendflowReleaseOption {
  id: string;
  name: string;
  accountIds: string[];
}

export interface SendflowTextMessage {
  text: string;
  /** Per-message UTM params that override the campaign checkout_utm for this
   *  message's {{checkout_url}}. Keys: utm_source, utm_medium, utm_campaign,
   *  utm_term, utm_content. */
  utm?: Record<string, string> | null;
}

export type SendflowSendMode = 'all' | 'random';

export interface SendflowEventConfig {
  messages: SendflowTextMessage[];
  /** 'all' = post every message in order (default); 'random' = post ONE random
   *  message from the list (variations). */
  send_mode?: SendflowSendMode;
}

export interface TierRemainingMessage {
  percent: number;
  text: string;
}

export interface BfTier {
  coupon: string;
  quota: number;
  until?: string | null;
  label?: string;
  /** Message posted when this tier becomes active (the "virada"). */
  announce_text?: string;
  /** Messages posted as this tier's quota depletes (50% / 25% / 10% remaining). */
  remaining_messages?: TierRemainingMessage[];
}

export interface CouponLadder {
  id: string;
  name: string;
  enabled: boolean;
  announce_every: number;
  tiers: BfTier[];
  switchy_links: { domain: string; slug: string }[];
  announce_targets: { releaseId: string; accountId: string; groupIds: string[] }[];
  total_sold: number;
  tier_index: number;
  last_announce: number;
  /** Per-coupon use counts: { "CPDF10": 86, "CPDF9": 4 }. */
  coupon_counts?: Record<string, number>;
  /** Per-tier count of "cupom acabando" messages already fired. */
  remaining_fired?: Record<string, number>;
}

export type SendflowBroadcastKind = 'template' | 'names';
export type SendflowNamesOrder = 'recent' | 'first';

export interface SendflowBroadcast {
  id: string;
  enabled: boolean;
  /** 'template' (default) replays a SendFlow template; 'names' posts a text with
   *  the buyers' first-name list read from the campaign Sheet. */
  kind?: SendflowBroadcastKind;
  template_id?: string;
  label?: string;
  times: string[];
  // 'names' kind:
  messages?: string[];
  send_mode?: SendflowSendMode;
  names_limit?: number;
  names_order?: SendflowNamesOrder;
}

export interface SendflowTemplateMessage {
  type: 'text' | 'image' | 'video' | 'audio' | 'unknown';
  text?: string;
  url?: string;
  caption?: string;
  ptt?: boolean;
}

export interface SendflowTemplateOption {
  id: string;
  title: string;
  messages: SendflowTemplateMessage[];
}

export interface SendflowGroupOption {
  id: string;
  name: string;
  participantsAmount: number | null;
  full: boolean;
  docId: string;
}

export interface SendflowListResponse<T> {
  ok: boolean;
  items: T[];
  stale?: boolean;
  fetched_at?: number;
  error?: string;
  message?: string;
}

export interface StatusCheck {
  id: string;
  label: string;
  group: 'infra' | 'sheets' | 'sendflow' | 'chatwoot' | 'mautic';
  ok: boolean;
  configured: boolean;
  detail?: string;
  latency_ms?: number;
}

export interface StatusResponse {
  ok: true;
  checked_at: string;
  problems: number;
  checks: StatusCheck[];
}

export interface DashboardSummary {
  ok: true;
  byWorker: Record<WorkerId, { waiting: number; active: number; failed: number; completed: number; delayed: number }>;
  totals: { waiting: number; active: number; failed: number; completed: number; delayed: number };
}

export const EVENTS: { id: EventId; label: string; sub: string; color: string }[] = [
  { id: 'compra_aprovada', label: 'Compra Aprovada', sub: 'paid', color: 'green' },
  { id: 'carrinho_abandonado', label: 'Carrinho Abandonado', sub: 'abandoned_cart', color: 'amber' },
  { id: 'pix_gerado', label: 'Pix Gerado', sub: 'pix.generated', color: 'cyan' },
  { id: 'boleto_gerado', label: 'Boleto Gerado', sub: 'billet.generated', color: 'cyan' },
  { id: 'compra_recusada', label: 'Compra Recusada', sub: 'refused', color: 'red' },
  { id: 'compra_reembolsada', label: 'Compra Reembolsada', sub: 'refunded', color: 'red' },
  { id: 'subscription_canceled', label: 'Subscription Canceled', sub: 'sub.canceled', color: 'red' },
  { id: 'subscription_renewed', label: 'Subscription Renewed', sub: 'sub.renewed', color: 'green' },
];

export const WORKERS: { id: WorkerId; label: string; color: string; glyph: string }[] = [
  { id: 'sheets', label: 'Sheets', color: 'green', glyph: 'S' },
  { id: 'chatwoot', label: 'Chatwoot', color: 'cyan', glyph: 'C' },
  { id: 'mautic', label: 'Mautic', color: 'purple', glyph: 'M' },
  { id: 'meta', label: 'Meta', color: 'amber', glyph: 'W' },
  { id: 'sendflow', label: 'SendFlow', color: 'red', glyph: 'F' },
];
