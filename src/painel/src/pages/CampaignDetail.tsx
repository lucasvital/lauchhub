import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  api,
  type Campaign,
  type ChatwootEventConfig,
  type ChatwootInboxOption,
  type ChatwootLabelOption,
  type ChatwootTemplateOption,
  type EventId,
  type InstanceSummary,
  type MauticEventConfig,
  type MauticFieldOption,
  type MauticSegmentOption,
  type MauticTagOption,
  type MetaTemplateConfig,
  type SaleMilestone,
  type SendflowBroadcast,
  type SendflowNamesOrder,
  type SendflowEventConfig,
  type CouponLadder,
  type BfTier,
  type TierRemainingMessage,
  type SendflowGroupOption,
  type SendflowListResponse,
  type SendflowReleaseOption,
  type SendflowSendMode,
  type SendflowTarget,
  type SendflowTemplateOption,
  type SheetTabOption,
  type WorkerId,
  EVENTS,
  WORKERS,
} from '../lib/api';
import { Card, Button, Callout, WorkerChip } from '../components/ui';

function emptyMauticEventConfig(): MauticEventConfig {
  return {
    segments_add: [],
    segments_remove: [],
    tags_add: [],
    tags_remove: [],
    custom_fields: {},
    skip_if_has_tag: [],
  };
}

function emptyChatwootEventConfig(): ChatwootEventConfig {
  return { labels_add: [], labels_remove: [], skip_if_has_label: [] };
}

function emptyMetaTemplateConfig(): MetaTemplateConfig {
  return { template_name: '', template_params: {}, language: 'pt_BR' };
}

function emptySendflowEventConfig(): SendflowEventConfig {
  return { messages: [] };
}

type SaveStatus = 'idle' | 'dirty' | 'saving' | 'saved';

/**
 * Debounced auto-save for per-event config editors.
 *
 * Every time `draft` changes (via `setDraft`), a 800ms timer schedules a
 * `patch()` call. While the user keeps typing the timer resets. Saving while
 * a mutation is in flight is naturally suppressed (we only patch when the
 * draft differs from the latest known config).
 *
 * The hook returns a `status` for UI feedback: idle | dirty | saving | saved.
 */
function useAutoSavedEvent<T>(opts: {
  selectedEvent: EventId;
  config: Partial<Record<EventId, T>>;
  emptyDraft: () => T;
  patch: (next: Partial<Record<EventId, T>>) => void;
  saving: boolean;
}) {
  const { selectedEvent, config, emptyDraft, patch, saving } = opts;
  const initial = useMemo(
    () => config[selectedEvent] ?? emptyDraft(),
    // emptyDraft is a stable function but deps must include selectedEvent + config
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [config, selectedEvent],
  );
  const [draft, setDraft] = useState<T>(initial);
  const [showSaved, setShowSaved] = useState(false);

  // Reset draft when switching event or when external config refetches with new data
  const externalKey = `${selectedEvent}:${JSON.stringify(initial)}`;
  const lastKeyRef = useRef(externalKey);
  if (externalKey !== lastKeyRef.current) {
    lastKeyRef.current = externalKey;
    setDraft(initial);
  }

  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);

  // Debounce save 800ms after the last edit
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!dirty || saving) return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      patch({ ...config, [selectedEvent]: draft });
      setShowSaved(true);
      setTimeout(() => setShowSaved(false), 1500);
    }, 800);
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, dirty]);

  const status: SaveStatus = saving ? 'saving' : dirty ? 'dirty' : showSaved ? 'saved' : 'idle';

  return { draft, setDraft, status };
}

function SaveStatusBadge({ status }: { status: SaveStatus }) {
  if (status === 'idle') return null;
  const text =
    status === 'saving' ? 'salvando…' : status === 'saved' ? '✓ salvo' : 'alterações pendentes';
  const color =
    status === 'saved' ? 'text-accent-3' : status === 'saving' ? 'text-muted' : 'text-accent-4';
  return <span className={`text-[11px] ${color}`}>{text}</span>;
}

export function CampaignDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [copied, setCopied] = useState(false);
  const [copiedTmb, setCopiedTmb] = useState(false);
  const [copiedTally, setCopiedTally] = useState(false);

  const q = useQuery({
    queryKey: ['campaigns', id],
    queryFn: () => api.get<{ ok: true; campaign: Campaign }>(`/api/campaigns/${id}`),
  });

  const toggleActive = useMutation({
    mutationFn: () => api.post<{ ok: true; campaign: Campaign }>(`/api/campaigns/${id}/toggle-active`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['campaigns', id] }),
  });

  const updateWorkers = useMutation({
    mutationFn: (vars: { event: EventId; workers: WorkerId[] }) =>
      api.put<{ ok: true; campaign: Campaign }>(`/api/campaigns/${id}/workers/${vars.event}`, {
        workers: vars.workers,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['campaigns', id] }),
  });

  const patchCampaign = useMutation({
    mutationFn: (patch: Partial<Campaign>) =>
      api.patch<{ ok: true; campaign: Campaign }>(`/api/campaigns/${id}`, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['campaigns', id] }),
  });

  const mauticInstances = useQuery({
    queryKey: ['instances', 'mautic'],
    queryFn: () => api.get<{ ok: true; items: InstanceSummary[] }>('/api/instances/mautic'),
    select: (r) => r.items,
  });
  const chatwootInstances = useQuery({
    queryKey: ['instances', 'chatwoot'],
    queryFn: () => api.get<{ ok: true; items: InstanceSummary[] }>('/api/instances/chatwoot'),
    select: (r) => r.items,
  });
  if (q.isLoading) return <div className="py-16 text-center text-xs text-muted">carregando...</div>;
  if (q.error || !q.data) {
    return (
      <div className="py-16 text-center">
        <div className="font-display text-3xl text-muted-2">404</div>
        <div className="mt-3 text-xs text-muted">Campanha não encontrada</div>
        <div className="mt-5">
          <Button variant="ghost" onClick={() => navigate('/campaigns')}>
            ← Voltar
          </Button>
        </div>
      </div>
    );
  }

  const c = q.data.campaign;
  const webhookUrl = `${location.origin.replace('://launchhub', '://launches')}/webhook/${c.campaign_token}`;
  const apiUrl = `${import.meta.env.VITE_API_BASE_URL ?? location.origin}/webhook/${c.campaign_token}`;
  const tmbUrl = `${import.meta.env.VITE_API_BASE_URL ?? location.origin}/webhook/tmb/${c.campaign_token}`;
  const tallyUrl = `${import.meta.env.VITE_API_BASE_URL ?? location.origin}/webhook/tally/${c.campaign_token}`;

  async function copyText(text: string, mark: (v: boolean) => void) {
    try {
      await navigator.clipboard.writeText(text);
      mark(true);
      setTimeout(() => mark(false), 1600);
    } catch {
      /* ignore */
    }
  }
  const copyWebhook = () => copyText(apiUrl, setCopied);
  const copyTmb = () => copyText(tmbUrl, setCopiedTmb);
  const copyTally = () => copyText(tallyUrl, setCopiedTally);

  function toggleWorker(event: EventId, worker: WorkerId) {
    const currentSet = new Set(c.enabled_workers[event] ?? []);
    if (currentSet.has(worker)) currentSet.delete(worker);
    else currentSet.add(worker);
    updateWorkers.mutate({ event, workers: [...currentSet] });
  }

  return (
    <div>
      <div className="mb-8 flex flex-wrap items-end justify-between gap-6">
        <div>
          <div className="mb-2 flex items-center gap-2 text-[11px] uppercase tracking-[0.08em]">
            <Link to="/campaigns" className="text-muted hover:text-text">
              ← campanhas
            </Link>
            <span className="text-muted-2">/</span>
            <span className="rounded-[3px] bg-accent/15 px-2 py-0.5 text-[11px] font-semibold text-accent">
              {c.campaign_token}
            </span>
          </div>
          <h1>{c.name}</h1>
          <div className="mt-2.5 flex items-center gap-3 text-[11px] text-muted">
            <span>{c.product_name ?? '—'}</span>
            <span className="text-muted-2">·</span>
            <span>criada em {new Date(c.created_at).toLocaleDateString('pt-BR')}</span>
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          <Button
            variant={c.active ? 'ghost' : 'primary'}
            onClick={() => toggleActive.mutate()}
            disabled={toggleActive.isPending}
          >
            {c.active ? 'Pausar' : 'Ativar'}
          </Button>
        </div>
      </div>

      <Card className="mb-6">
        <h3 className="mb-3">// Webhook URL</h3>
        <div className="mb-1.5 text-[10px] uppercase tracking-[0.08em] text-muted-2">Kiwify</div>
        <div className="flex items-center gap-2.5 overflow-x-auto rounded border border-dashed border-border-2 bg-dim px-3 py-2.5 font-mono text-[11px]">
          <span className="text-[11px] uppercase tracking-[0.08em] text-muted">POST</span>
          <code className="whitespace-nowrap text-accent-2">{apiUrl || webhookUrl}</code>
          <button
            onClick={copyWebhook}
            className="ml-auto rounded-sm border border-border px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted transition-colors hover:border-accent hover:text-accent"
          >
            {copied ? '✓ copiado' : 'copiar'}
          </button>
        </div>
        <div className="mb-1.5 mt-3 text-[10px] uppercase tracking-[0.08em] text-muted-2">
          TMB — Webhook de Vendas
        </div>
        <div className="flex items-center gap-2.5 overflow-x-auto rounded border border-dashed border-border-2 bg-dim px-3 py-2.5 font-mono text-[11px]">
          <span className="text-[11px] uppercase tracking-[0.08em] text-muted">POST</span>
          <code className="whitespace-nowrap text-accent-2">{tmbUrl}</code>
          <button
            onClick={copyTmb}
            className="ml-auto rounded-sm border border-border px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted transition-colors hover:border-accent hover:text-accent"
          >
            {copiedTmb ? '✓ copiado' : 'copiar'}
          </button>
        </div>
        <p className="mt-2 text-[10px] leading-relaxed text-muted-2">
          Cole a URL da TMB no cadastro do produto → Integrações → Webhook Vendas. Só o evento{' '}
          <strong>Efetivado</strong> é processado (vira Compra Aprovada); Cancelado é ignorado.
        </p>
        {c.tally_enabled && (
          <>
            <div className="mb-1.5 mt-3 text-[10px] uppercase tracking-[0.08em] text-muted-2">
              Tally — respostas do formulário
            </div>
            <div className="flex items-center gap-2.5 overflow-x-auto rounded border border-dashed border-border-2 bg-dim px-3 py-2.5 font-mono text-[11px]">
              <span className="text-[11px] uppercase tracking-[0.08em] text-muted">POST</span>
              <code className="whitespace-nowrap text-accent-2">{tallyUrl}</code>
              <button
                onClick={copyTally}
                className="ml-auto rounded-sm border border-border px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted transition-colors hover:border-accent hover:text-accent"
              >
                {copiedTally ? '✓ copiado' : 'copiar'}
              </button>
            </div>
            <p className="mt-2 text-[10px] leading-relaxed text-muted-2">
              No Tally: form → Integrations → Webhooks → cole essa URL. Quem responder é marcado no
              Mautic com as tags/segmentos configurados no bloco "Tally → Mautic" abaixo.
            </p>
          </>
        )}
      </Card>

      <Card className="mb-6">
        <h3 className="mb-4">// Integrações desta campanha</h3>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              Expert / produto
            </span>
            <input
              defaultValue={c.expert_name ?? ''}
              onBlur={(e) => {
                if (e.target.value !== (c.expert_name ?? ''))
                  patchCampaign.mutate({ expert_name: e.target.value || null });
              }}
              placeholder="ex: João Silva"
            />
          </label>
          <InstanceSelect
            label="Mautic instance"
            value={c.mautic_instance_id}
            options={mauticInstances.data ?? []}
            onChange={(v) => patchCampaign.mutate({ mautic_instance_id: v })}
          />
          <InstanceSelect
            label="Chatwoot instance"
            value={c.chatwoot_instance_id}
            options={chatwootInstances.data ?? []}
            onChange={(v) => patchCampaign.mutate({ chatwoot_instance_id: v })}
          />
          <label className="block">
            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              Chatwoot inbox ID
            </span>
            <input
              type="number"
              defaultValue={c.chatwoot_inbox_id ?? ''}
              onBlur={(e) => {
                const v = e.target.value ? Number(e.target.value) : null;
                if (v !== c.chatwoot_inbox_id)
                  patchCampaign.mutate({ chatwoot_inbox_id: v });
              }}
              placeholder="14"
            />
          </label>
          <SheetsPicker
            sheetsId={c.sheets_id}
            sheetsTab={c.sheets_tab}
            onChangeId={(v) => patchCampaign.mutate({ sheets_id: v })}
            onChangeTab={(v) => patchCampaign.mutate({ sheets_tab: v })}
          />
          <label className="block sm:col-span-2">
            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              Aquisição (planilha)
            </span>
            <input
              defaultValue={c.sheets_acquisition ?? ''}
              onBlur={(e) => {
                const v = e.target.value.trim() || null;
                if (v !== (c.sheets_acquisition ?? null))
                  patchCampaign.mutate({ sheets_acquisition: v });
              }}
              placeholder="ex: A1"
            />
            <span className="mt-1 block text-[10px] leading-relaxed text-muted-2">
              Vai na última coluna <code>Aquisição</code> da planilha, em toda linha desta campanha —
              serve pra distinguir os funis que caem na mesma planilha.
            </span>
          </label>
          <label className="block sm:col-span-2">
            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              Checkout(s) da oferta
            </span>
            <input
              defaultValue={(c.checkout_links ?? []).join(', ')}
              onBlur={(e) => {
                const list = e.target.value
                  .split(/[\s,]+/)
                  .map((s) => s.trim())
                  .filter(Boolean);
                if (JSON.stringify(list) !== JSON.stringify(c.checkout_links ?? []))
                  patchCampaign.mutate({ checkout_links: list });
              }}
              placeholder="ex: eoGZFJ4, OMGTOhC  (código do checkout_link, separado por vírgula)"
            />
          </label>
          <label className="block sm:col-span-2">
            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              Filtrar por utm_term (funil)
            </span>
            <input
              defaultValue={c.utm_term_match ?? ''}
              onBlur={(e) => {
                const v = e.target.value.trim() || null;
                if (v !== (c.utm_term_match ?? null)) patchCampaign.mutate({ utm_term_match: v });
              }}
              placeholder="ex: bbe-a2"
            />
            <span className="mt-1 block text-[10px] leading-relaxed text-muted-2">
              Quando preenchido, a campanha só processa a venda se o <code>utm_term</code> contém esse
              texto. Serve pra separar funis que <strong>compartilham checkout</strong> (order bump):
              o funil errado rejeita a venda. Deixe vazio pra não filtrar.
            </span>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              Cupom de desconto
            </span>
            <input
              defaultValue={c.coupon ?? ''}
              onBlur={(e) => {
                if (e.target.value !== (c.coupon ?? ''))
                  patchCampaign.mutate({ coupon: e.target.value || null });
              }}
              placeholder="ex: VOLTA10"
            />
            <span className="mt-1 block text-[10px] leading-relaxed text-muted-2">
              Usado em <code>{'{{checkout_url}}'}</code> nos templates de WhatsApp — monta{' '}
              <code>pay.kiwify.com.br/&#123;checkout&#125;?coupon=CUPOM</code> e abre o checkout já com
              desconto.
            </span>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              UTM do checkout
            </span>
            <input
              defaultValue={c.checkout_utm ?? ''}
              onBlur={(e) => {
                if (e.target.value !== (c.checkout_utm ?? ''))
                  patchCampaign.mutate({ checkout_utm: e.target.value || null });
              }}
              placeholder="ex: utm_source=whatsapp&utm_campaign=bbe-h"
            />
            <span className="mt-1 block text-[10px] leading-relaxed text-muted-2">
              Acrescentado no fim de <code>{'{{checkout_url}}'}</code> (depois do cupom, se houver),
              pra rastrear vendas vindas do link de recuperação/boas-vindas. Cole só os parâmetros{' '}
              <code>utm_*</code> (sem <code>?</code> inicial).
            </span>
          </label>
          <SendflowTargetsEditor
            targets={
              c.sendflow_targets && c.sendflow_targets.length > 0
                ? c.sendflow_targets
                : c.sendflow_release_id && (c.sendflow_group_ids ?? []).length > 0
                  ? [
                      {
                        releaseId: c.sendflow_release_id,
                        accountId: c.sendflow_account_id,
                        groupIds: c.sendflow_group_ids ?? [],
                      },
                    ]
                  : []
            }
            removeDelayMinutes={c.sendflow_remove_delay_minutes ?? 0}
            onChangeTargets={(next) =>
              patchCampaign.mutate({
                sendflow_targets: next,
                // The multi-release editor is now the source of truth — clear
                // the legacy single fields so they don't shadow it.
                sendflow_release_id: null,
                sendflow_group_ids: [],
                sendflow_account_id: null,
              })
            }
            onChangeRemoveDelay={(v) => patchCampaign.mutate({ sendflow_remove_delay_minutes: v })}
          />
        </div>

        <div className="mt-4 flex items-start justify-between gap-4 rounded border border-border bg-dim px-4 py-3">
          <div className="min-w-0">
            <div className="text-[12px] font-semibold text-text">Validar pela oferta</div>
            <div className="mt-0.5 text-[11px] leading-relaxed text-muted-2">
              Só processa o webhook cujo <code>checkout_link</code> estiver na lista de{' '}
              <strong>checkout(s)</strong> acima. Cadastre todos os checkouts do funil (o principal e
              o de cada order-bump). Use quando o mesmo produto aparece como order-bump em outro funil
              — evita que a venda de um caia no outro. Lista vazia = não filtra nada.
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={c.match_by_product}
            disabled={patchCampaign.isPending}
            onClick={() => patchCampaign.mutate({ match_by_product: !c.match_by_product })}
            className={`relative mt-0.5 h-[18px] w-8 flex-shrink-0 rounded-[10px] border transition-colors ${
              c.match_by_product ? 'border-accent bg-accent/15' : 'border-border bg-surface'
            } disabled:opacity-50`}
          >
            <span
              className={`absolute top-0.5 left-0.5 h-3.5 w-3.5 rounded-full transition-transform ${
                c.match_by_product ? 'bg-accent translate-x-3.5' : 'bg-muted'
              }`}
            />
          </button>
        </div>
        <Callout kind="tip">
          Quando o dropdown está em "— fallback global —", as credenciais vêm do <code>.env</code> do
          servidor. Cadastre instâncias em <Link to="/instances" className="underline">Integrações</Link>{' '}
          pra dar credencial diferente por campanha.
        </Callout>
      </Card>

      <Callout kind="tip">
        Toggle por evento × worker. As alterações salvam imediatamente.
      </Callout>

      <Card className="!p-0 overflow-hidden">
        <div
          className="grid border-b border-border bg-dim"
          style={{ gridTemplateColumns: '220px repeat(4, 1fr)' }}
        >
          <div className="px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
            Evento
          </div>
          {WORKERS.map((w) => (
            <div
              key={w.id}
              className="flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted"
            >
              <WorkerChip workerId={w.id} glyph={w.glyph} />
              <span>{w.label}</span>
            </div>
          ))}
        </div>

        {EVENTS.map((ev) => {
          const enabled = c.enabled_workers[ev.id] ?? [];
          return (
            <div
              key={ev.id}
              className="grid border-b border-border last:border-0 transition-colors hover:bg-white/[0.01]"
              style={{ gridTemplateColumns: '220px repeat(4, 1fr)' }}
            >
              <div className="px-3.5 py-3">
                <div className="text-xs font-medium text-text">{ev.label}</div>
                <div className="text-[10px] uppercase tracking-[0.06em] text-muted-2">{ev.sub}</div>
              </div>
              {WORKERS.map((w) => {
                const on = enabled.includes(w.id);
                return (
                  <div key={w.id} className="flex items-center justify-center px-3.5 py-3">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={on}
                      disabled={updateWorkers.isPending}
                      onClick={() => toggleWorker(ev.id, w.id)}
                      className={`relative h-[18px] w-8 rounded-[10px] border transition-colors ${
                        on ? 'border-accent bg-accent/15' : 'border-border bg-dim'
                      } disabled:opacity-50`}
                    >
                      <span
                        className={`absolute top-0.5 left-0.5 h-3.5 w-3.5 rounded-full transition-transform ${
                          on ? 'bg-accent translate-x-3.5' : 'bg-muted'
                        }`}
                      />
                    </button>
                  </div>
                );
              })}
            </div>
          );
        })}
      </Card>

      <ChatwootEventEditor
        chatwootInstanceId={c.chatwoot_instance_id}
        config={c.chatwoot_event_config}
        onSave={(next) => patchCampaign.mutate({ chatwoot_event_config: next })}
        saving={patchCampaign.isPending}
      />

      <MauticEventEditor
        mauticInstanceId={c.mautic_instance_id}
        config={c.mautic_event_config}
        onSave={(next) => patchCampaign.mutate({ mautic_event_config: next })}
        saving={patchCampaign.isPending}
      />

      <TallyEditor
        mauticInstanceId={c.mautic_instance_id}
        enabled={c.tally_enabled}
        config={c.tally_mautic}
        onToggle={(v) => patchCampaign.mutate({ tally_enabled: v })}
        onSave={(next) => patchCampaign.mutate({ tally_mautic: next })}
      />

      <MetaTemplatesEditor
        chatwootInstanceId={c.chatwoot_instance_id}
        chatwootInboxId={c.chatwoot_inbox_id}
        config={c.meta_templates}
        coupon={c.coupon}
        campaignUtm={c.checkout_utm}
        exampleCode={c.checkout_links?.[0] ?? ''}
        onSave={(next) => patchCampaign.mutate({ meta_templates: next })}
        saving={patchCampaign.isPending}
      />

      <SendflowMessagesEditor
        config={c.sendflow_messages}
        accountId={c.sendflow_account_id}
        coupon={c.coupon}
        campaignUtm={c.checkout_utm}
        exampleCode={c.checkout_links?.[0] ?? ''}
        onSave={(next) => patchCampaign.mutate({ sendflow_messages: next })}
        saving={patchCampaign.isPending}
      />

      <BroadcastsEditor
        campaignId={c.id}
        broadcasts={c.sendflow_broadcasts ?? []}
        hasTarget={
          (c.sendflow_targets ?? []).some(
            (t) => t.releaseId && t.accountId && (t.groupIds ?? []).length > 0,
          ) ||
          Boolean(
            c.sendflow_release_id &&
              c.sendflow_account_id &&
              (c.sendflow_group_ids ?? []).length > 0,
          )
        }
        onSave={(next) => patchCampaign.mutate({ sendflow_broadcasts: next })}
      />

      <SalesMilestonesEditor
        campaignId={c.id}
        milestones={c.sales_milestones ?? []}
        hasTarget={
          (c.sendflow_targets ?? []).some(
            (t) => t.releaseId && t.accountId && (t.groupIds ?? []).length > 0,
          ) ||
          Boolean(
            c.sendflow_release_id &&
              c.sendflow_account_id &&
              (c.sendflow_group_ids ?? []).length > 0,
          )
        }
        onSave={(next) => patchCampaign.mutate({ sales_milestones: next })}
      />

      <BlackFridayLadderEditor
        ladderId={c.coupon_ladder_id}
        onAttach={(id) => patchCampaign.mutate({ coupon_ladder_id: id })}
      />

      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Card accent="cyan">
          <h3>// Chatwoot — resumo</h3>
          <div className="mt-3 space-y-2 text-[11px]">
            <div>
              <span className="text-muted">Inbox ID:</span>{' '}
              <span className="text-text">{c.chatwoot_inbox_id ?? '—'}</span>
            </div>
            {Object.entries(c.chatwoot_event_config ?? {}).length === 0 && (
              <div className="text-muted-2">— nenhum evento configurado</div>
            )}
            {Object.entries(c.chatwoot_event_config ?? {}).map(([ev, cfg]) => (
              <div key={ev}>
                <code className="text-accent-2">{ev}</code>
                <div className="mt-1 text-[11px] text-muted">
                  {(cfg?.labels_add?.length ?? 0) > 0 && <>label+ {cfg!.labels_add.length} </>}
                  {(cfg?.labels_remove?.length ?? 0) > 0 && <>label- {cfg!.labels_remove.length} </>}
                  {(cfg?.skip_if_has_label?.length ?? 0) > 0 && <>skip {cfg!.skip_if_has_label.length} </>}
                </div>
              </div>
            ))}
          </div>
        </Card>
        <Card accent="purple">
          <h3>// Mautic — resumo</h3>
          <div className="mt-3 space-y-2 text-[11px]">
            {Object.entries(c.mautic_event_config ?? {}).length === 0 && (
              <div className="text-muted-2">— nenhum evento configurado</div>
            )}
            {Object.entries(c.mautic_event_config ?? {}).map(([ev, cfg]) => (
              <div key={ev}>
                <code className="text-accent-2">{ev}</code>
                <div className="mt-1 text-[11px] text-muted">
                  {(cfg?.segments_add?.length ?? 0) > 0 && <>seg+ [{cfg!.segments_add.join(', ')}] </>}
                  {(cfg?.segments_remove?.length ?? 0) > 0 && <>seg- [{cfg!.segments_remove.join(', ')}] </>}
                  {(cfg?.tags_add?.length ?? 0) > 0 && <>tag+ {cfg!.tags_add.length} </>}
                  {(cfg?.tags_remove?.length ?? 0) > 0 && <>tag- {cfg!.tags_remove.length} </>}
                </div>
              </div>
            ))}
          </div>
        </Card>
        <Card accent="green">
          <h3>// Google Sheets — resumo</h3>
          <div className="mt-3 space-y-1.5 text-[11px]">
            <div>
              <span className="text-muted">Spreadsheet ID:</span>{' '}
              <code className="text-accent-3">{c.sheets_id ?? '—'}</code>
            </div>
            <div>
              <span className="text-muted">Aba:</span>{' '}
              <code className="text-accent-3">{c.sheets_tab ?? '— (default "vendas")'}</code>
            </div>
            <div className="mt-2 text-[10px] text-muted-2">
              33 colunas fixas: ID, Data Criação, Evento, Nome, E-mail, Telefone, Instagram, Cidade,
              Moeda, Valor oferta, ID produto, Transaction, Preço, Order Bump?, Produto, Líquido,
              sck, s=, m=, c=, co=, t=, utm_id=, Campaign Name*, Adset Name*, Ad Name*,
              Moeda Produto, Moeda Original, Moeda recebimento, Preço Original, Tipo Pagamento,
              execution, Aquisição. (*) computado por fórmula na própria planilha.
            </div>
          </div>
        </Card>
        <Card accent="amber">
          <h3>// WhatsApp Templates — resumo</h3>
          <div className="mt-3 space-y-1.5 text-[11px]">
            {Object.entries(c.meta_templates ?? {}).map(([ev, tpl]) => (
              <div key={ev}>
                <code className="text-accent-2">{ev}</code>{' '}
                <span className="text-muted">→</span>{' '}
                <code className="text-accent-4">{tpl?.template_name ?? '—'}</code>
                {tpl && Object.keys(tpl.template_params ?? {}).length > 0 && (
                  <span className="ml-1 text-[10px] text-muted-2">
                    ({Object.keys(tpl.template_params).length} params)
                  </span>
                )}
              </div>
            ))}
            {Object.keys(c.meta_templates ?? {}).length === 0 && (
              <div className="text-muted-2">— nenhum evento configurado</div>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}

function InstanceSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string | null;
  options: InstanceSummary[];
  onChange: (v: string | null) => void;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
        {label}
      </span>
      <select
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value || null)}
      >
        <option value="">— fallback global —</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </label>
  );
}

// ─── Mautic Event Editor ─────────────────────────────────────────────────────

function MauticEventEditor({
  mauticInstanceId,
  config,
  onSave,
  saving,
}: {
  mauticInstanceId: string | null;
  config: Partial<Record<EventId, MauticEventConfig>>;
  onSave: (next: Partial<Record<EventId, MauticEventConfig>>) => void;
  saving: boolean;
}) {
  const [selectedEvent, setSelectedEvent] = useState<EventId>(EVENTS[0].id);
  const { draft, setDraft, status } = useAutoSavedEvent<MauticEventConfig>({
    selectedEvent,
    config,
    emptyDraft: emptyMauticEventConfig,
    patch: onSave,
    saving,
  });

  function update<K extends keyof MauticEventConfig>(field: K, value: MauticEventConfig[K]) {
    setDraft((d) => ({ ...d, [field]: value }));
  }

  return (
    <Card accent="purple" className="mt-6">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3>// Mautic — config por evento</h3>
          <p className="mt-1.5 text-[11px] text-muted">
            Define o que fazer no Mautic quando esse evento chega. UTMs são enviados automaticamente
            (utmsource, utmmedium, utmcampaign, utmcontent, utmterm). Salva automaticamente.
          </p>
        </div>
        <div className="flex items-end gap-3">
          <SaveStatusBadge status={status} />
          <label className="block min-w-[220px]">
            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              Evento
            </span>
            <select
              value={selectedEvent}
              onChange={(e) => setSelectedEvent(e.target.value as EventId)}
            >
              {EVENTS.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {!mauticInstanceId && (
        <Callout kind="warn">
          Selecione uma instância Mautic acima pra carregar os tags e segmentos disponíveis.
        </Callout>
      )}

      <div className="space-y-4">
        <MauticSegmentPicker
          mauticInstanceId={mauticInstanceId}
          label="Segmentos — adicionar a"
          hint="Onde o contato vai ser inserido quando esse evento chega"
          values={draft.segments_add}
          onChange={(v) => update('segments_add', v)}
        />
        <MauticSegmentPicker
          mauticInstanceId={mauticInstanceId}
          label="Segmentos — remover de"
          hint="Onde o contato vai sair (limpar estados antigos: abandono, ghost, etc.)"
          values={draft.segments_remove}
          onChange={(v) => update('segments_remove', v)}
        />
        <MauticTagPicker
          mauticInstanceId={mauticInstanceId}
          label="Tags — adicionar"
          hint="Tags já cadastradas no Mautic. Templates {{order.product_name}} suportados."
          values={draft.tags_add}
          onChange={(v) => update('tags_add', v)}
        />
        <MauticTagPicker
          mauticInstanceId={mauticInstanceId}
          label="Tags — remover"
          hint="Mautic usa prefixo -tag pra remover; nós formatamos automaticamente"
          values={draft.tags_remove}
          onChange={(v) => update('tags_remove', v)}
        />
        <MauticCustomFieldsEditor
          mauticInstanceId={mauticInstanceId}
          values={draft.custom_fields}
          onChange={(v) => update('custom_fields', v)}
        />
        <MauticTagPicker
          mauticInstanceId={mauticInstanceId}
          label="Skip se contato já tem tag"
          hint="Se o contato já tem qualquer dessas tags, o evento é ignorado (ex: skip abandono se já é comprador)"
          values={draft.skip_if_has_tag}
          onChange={(v) => update('skip_if_has_tag', v)}
        />
      </div>
    </Card>
  );
}

function TallyEditor({
  mauticInstanceId,
  enabled,
  config,
  onToggle,
  onSave,
}: {
  mauticInstanceId: string | null;
  enabled: boolean;
  config: MauticEventConfig | null;
  onToggle: (v: boolean) => void;
  onSave: (next: MauticEventConfig) => void;
}) {
  const cfg = { ...emptyMauticEventConfig(), ...(config ?? {}) };
  const update = <K extends keyof MauticEventConfig>(field: K, value: MauticEventConfig[K]): void => {
    onSave({ ...cfg, [field]: value });
  };

  return (
    <Card accent="purple" className="mt-6">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3>// Tally → Mautic</h3>
          <p className="mt-1.5 max-w-2xl text-[11px] text-muted">
            Quando ligado, quem responde o formulário do Tally é criado/atualizado no Mautic (busca
            por e-mail) e recebe a tag e o segmento escolhidos aqui. Usa a mesma instância Mautic da
            campanha. A URL do webhook aparece no bloco <strong>Webhook URL</strong> (topo) quando
            ligado — cole ela no Tally em Integrations → Webhooks.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          onClick={() => onToggle(!enabled)}
          className={`relative mt-1 h-[18px] w-8 shrink-0 rounded-[10px] border transition-colors ${
            enabled ? 'border-accent bg-accent/15' : 'border-border bg-surface'
          }`}
          title={enabled ? 'ligado' : 'desligado'}
        >
          <span
            className={`absolute top-0.5 left-0.5 h-3.5 w-3.5 rounded-full transition-transform ${
              enabled ? 'bg-accent translate-x-3.5' : 'bg-muted'
            }`}
          />
        </button>
      </div>

      {enabled && !mauticInstanceId && (
        <Callout kind="warn">
          Selecione uma instância Mautic no bloco "Integrações desta campanha" acima — o Tally grava
          nela.
        </Callout>
      )}

      {enabled && (
        <div className="space-y-4">
          <MauticTagPicker
            mauticInstanceId={mauticInstanceId}
            label="Tags — adicionar"
            hint="Aplicadas a quem responde o formulário"
            values={cfg.tags_add}
            onChange={(v) => update('tags_add', v)}
          />
          <MauticSegmentPicker
            mauticInstanceId={mauticInstanceId}
            label="Segmento — adicionar a"
            hint="Onde o respondente entra no Mautic"
            values={cfg.segments_add}
            onChange={(v) => update('segments_add', v)}
          />
          <MauticSegmentPicker
            mauticInstanceId={mauticInstanceId}
            label="Segmento — remover de"
            hint="De onde o respondente sai (limpar estados antigos: lead frio, lista anterior, etc.)"
            values={cfg.segments_remove}
            onChange={(v) => update('segments_remove', v)}
          />
          <MauticTagPicker
            mauticInstanceId={mauticInstanceId}
            label="Tags — remover"
            hint="Tags a tirar de quem responde (prefixo -tag é aplicado automaticamente)"
            values={cfg.tags_remove}
            onChange={(v) => update('tags_remove', v)}
          />
        </div>
      )}
    </Card>
  );
}

// ─── Mautic discovery pickers ────────────────────────────────────────────────
function useMauticTags(mauticInstanceId: string | null) {
  return useQuery({
    queryKey: ['mautic-discovery', mauticInstanceId, 'tags'],
    enabled: Boolean(mauticInstanceId),
    staleTime: 5 * 60_000,
    queryFn: () =>
      api.get<{ ok: true; items: MauticTagOption[] }>(
        `/api/instances/mautic/${mauticInstanceId}/tags`,
      ),
  });
}

function useMauticSegments(mauticInstanceId: string | null) {
  return useQuery({
    queryKey: ['mautic-discovery', mauticInstanceId, 'segments'],
    enabled: Boolean(mauticInstanceId),
    staleTime: 5 * 60_000,
    queryFn: () =>
      api.get<{ ok: true; items: MauticSegmentOption[] }>(
        `/api/instances/mautic/${mauticInstanceId}/segments`,
      ),
  });
}

function useMauticContactFields(mauticInstanceId: string | null) {
  return useQuery({
    queryKey: ['mautic-discovery', mauticInstanceId, 'contact-fields'],
    enabled: Boolean(mauticInstanceId),
    staleTime: 30 * 60_000,
    queryFn: () =>
      api.get<{ ok: true; items: MauticFieldOption[] }>(
        `/api/instances/mautic/${mauticInstanceId}/contact-fields`,
      ),
  });
}

function PickerStatus({
  isLoading,
  isError,
  count,
  onRefetch,
}: {
  isLoading: boolean;
  isError: boolean;
  count: number;
  onRefetch: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onRefetch}
      className="text-[11px] text-muted-2 hover:text-accent"
      title="atualizar lista do Mautic"
    >
      {isLoading ? '↻ carregando…' : isError ? '✕ falhou — clique pra tentar' : `↻ ${count} itens`}
    </button>
  );
}

function MauticSegmentPicker({
  mauticInstanceId,
  label,
  hint,
  values,
  onChange,
}: {
  mauticInstanceId: string | null;
  label: string;
  hint?: string;
  values: number[];
  onChange: (v: number[]) => void;
}) {
  const q = useMauticSegments(mauticInstanceId);
  const segments = q.data?.items ?? [];
  const byId = useMemo(() => new Map(segments.map((s) => [s.id, s.name])), [segments]);
  const [selectValue, setSelectValue] = useState('');

  const available = segments.filter((s) => !values.includes(s.id));

  function add(id: number) {
    if (Number.isFinite(id) && !values.includes(id)) onChange([...values, id]);
    setSelectValue('');
  }

  return (
    <div>
      <div className="flex items-center justify-between">
        <ChipListHeader label={label} hint={hint} />
        <PickerStatus
          isLoading={q.isLoading}
          isError={q.isError}
          count={segments.length}
          onRefetch={() => q.refetch()}
        />
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        {values.map((id) => (
          <Chip key={id} onRemove={() => onChange(values.filter((x) => x !== id))}>
            {byId.get(id) ?? `#${id}`} <span className="text-accent/60">· {id}</span>
          </Chip>
        ))}
        <select
          value={selectValue}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (Number.isFinite(v) && v > 0) add(v);
          }}
          disabled={!mauticInstanceId || q.isLoading || available.length === 0}
          className="!w-auto !py-1.5 !px-2.5 !text-[12px] min-w-[200px]"
        >
          <option value="">+ adicionar segmento…</option>
          {available.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} (id: {s.id})
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

function MauticTagPicker({
  mauticInstanceId,
  label,
  hint,
  values,
  onChange,
}: {
  mauticInstanceId: string | null;
  label: string;
  hint?: string;
  values: string[];
  onChange: (v: string[]) => void;
}) {
  const q = useMauticTags(mauticInstanceId);
  const tags = q.data?.items ?? [];
  const [selectValue, setSelectValue] = useState('');

  const available = tags.map((t) => t.tag).filter((t) => !values.includes(t));

  function add(tag: string) {
    const v = tag.trim();
    if (!v || values.includes(v)) return;
    onChange([...values, v]);
    setSelectValue('');
  }

  return (
    <div>
      <div className="flex items-center justify-between">
        <ChipListHeader label={label} hint={hint} />
        <PickerStatus
          isLoading={q.isLoading}
          isError={q.isError}
          count={tags.length}
          onRefetch={() => q.refetch()}
        />
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        {values.map((t) => (
          <Chip key={t} onRemove={() => onChange(values.filter((x) => x !== t))}>
            {t}
          </Chip>
        ))}
        <select
          value={selectValue}
          onChange={(e) => {
            if (e.target.value) add(e.target.value);
          }}
          disabled={!mauticInstanceId || q.isLoading || available.length === 0}
          className="!w-auto !py-1.5 !px-2.5 !text-[12px] min-w-[260px]"
        >
          <option value="">+ adicionar tag…</option>
          {available.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

function MauticCustomFieldsEditor({
  mauticInstanceId,
  values,
  onChange,
}: {
  mauticInstanceId: string | null;
  values: Record<string, string>;
  onChange: (v: Record<string, string>) => void;
}) {
  const q = useMauticContactFields(mauticInstanceId);
  const fields = q.data?.items ?? [];
  const byAlias = useMemo(() => new Map(fields.map((f) => [f.alias, f.label])), [fields]);

  const [selectedAlias, setSelectedAlias] = useState('');
  const [v, setV] = useState('');
  const entries = Object.entries(values);
  const available = fields.filter((f) => !(f.alias in values));

  function add(e: FormEvent) {
    e.preventDefault();
    if (!selectedAlias) return;
    onChange({ ...values, [selectedAlias]: v });
    setSelectedAlias('');
    setV('');
  }
  function remove(alias: string) {
    const next = { ...values };
    delete next[alias];
    onChange(next);
  }

  return (
    <div>
      <div className="flex items-center justify-between">
        <ChipListHeader
          label="Custom fields"
          hint="Valores suportam templates: {{order.product_name}}, {{utm.utm_source}}, etc."
        />
        <PickerStatus
          isLoading={q.isLoading}
          isError={q.isError}
          count={fields.length}
          onRefetch={() => q.refetch()}
        />
      </div>
      <div className="mt-1.5 space-y-1.5">
        {entries.map(([alias, val]) => (
          <div
            key={alias}
            className="flex items-center gap-2 rounded-sm border border-border bg-dim px-2.5 py-1.5"
          >
            <code className="text-[11px] text-accent-2" title={byAlias.get(alias) ?? alias}>
              {alias}
            </code>
            <span className="text-muted-2">=</span>
            <code className="flex-1 text-[11px] text-text">{val}</code>
            <button
              type="button"
              onClick={() => remove(alias)}
              className="text-[11px] text-muted hover:text-accent-5"
              aria-label={`remover ${alias}`}
            >
              ✕
            </button>
          </div>
        ))}
        <form onSubmit={add} className="flex flex-wrap items-center gap-1.5">
          <select
            value={selectedAlias}
            onChange={(e) => setSelectedAlias(e.target.value)}
            disabled={!mauticInstanceId || q.isLoading || available.length === 0}
            className="!w-auto !py-1.5 !px-2.5 !text-[12px] min-w-[200px]"
          >
            <option value="">campo Mautic…</option>
            {available.map((f) => (
              <option key={f.alias} value={f.alias}>
                {f.label} ({f.alias})
              </option>
            ))}
          </select>
          <span className="text-muted-2">=</span>
          <input
            type="text"
            value={v}
            onChange={(e) => setV(e.target.value)}
            placeholder="valor (ex: 3 ou {{order.product_name}})"
            className="!py-1.5 !px-2.5 !text-[12px] flex-1 min-w-[200px]"
          />
          <Button type="submit" variant="ghost" size="sm" disabled={!selectedAlias}>
            +
          </Button>
        </form>
      </div>
    </div>
  );
}

function ChipListHeader({ label, hint }: { label: string; hint?: string }) {
  return (
    <div>
      <span className="block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
        {label}
      </span>
      {hint && <span className="block text-[11px] text-muted-2">{hint}</span>}
    </div>
  );
}

function Chip({
  children,
  onRemove,
}: {
  children: React.ReactNode;
  onRemove: () => void;
}) {
  return (
    <span className="inline-flex items-center gap-1 rounded-sm border border-accent/40 bg-accent/10 px-2 py-1 text-[11px] text-accent">
      {children}
      <button
        type="button"
        onClick={onRemove}
        className="text-accent/60 hover:text-accent-5"
        aria-label="remover"
      >
        ✕
      </button>
    </span>
  );
}

// ─── WhatsApp template editor (via Chatwoot) ─────────────────────────────────

/** Extracts {{1}}, {{2}}, … placeholders from the template BODY component. */
function extractTemplatePlaceholders(template: ChatwootTemplateOption): string[] {
  const body = template.components.find(
    (c) => c.type === 'BODY' || c.type === 'body',
  );
  if (!body?.text) return [];
  const matches = body.text.match(/\{\{\s*(\d+)\s*\}\}/g) ?? [];
  const keys = new Set<string>();
  for (const m of matches) {
    const k = m.replace(/[{}\s]/g, '');
    keys.add(k);
  }
  return [...keys].sort((a, b) => Number(a) - Number(b));
}

function useChatwootInboxes(chatwootInstanceId: string | null) {
  return useQuery({
    queryKey: ['chatwoot-discovery', chatwootInstanceId, 'inboxes'],
    enabled: Boolean(chatwootInstanceId),
    staleTime: 30 * 60_000,
    queryFn: () =>
      api.get<{ ok: true; items: ChatwootInboxOption[] }>(
        `/api/instances/chatwoot/${chatwootInstanceId}/inboxes`,
      ),
  });
}

function useChatwootInboxTemplates(
  chatwootInstanceId: string | null,
  inboxId: number | null,
) {
  return useQuery({
    queryKey: ['chatwoot-discovery', chatwootInstanceId, 'templates', inboxId],
    enabled: Boolean(chatwootInstanceId && inboxId),
    staleTime: 5 * 60_000,
    queryFn: () =>
      api.get<{ ok: true; items: ChatwootTemplateOption[] }>(
        `/api/instances/chatwoot/${chatwootInstanceId}/inboxes/${inboxId}/templates`,
      ),
  });
}

function MetaTemplatesEditor({
  chatwootInstanceId,
  chatwootInboxId,
  config,
  coupon,
  campaignUtm,
  exampleCode,
  onSave,
  saving,
}: {
  chatwootInstanceId: string | null;
  chatwootInboxId: number | null;
  config: Partial<Record<EventId, MetaTemplateConfig>>;
  coupon: string | null;
  campaignUtm: string | null;
  exampleCode: string;
  onSave: (next: Partial<Record<EventId, MetaTemplateConfig>>) => void;
  saving: boolean;
}) {
  const [selectedEvent, setSelectedEvent] = useState<EventId>(EVENTS[0].id);
  const { draft, setDraft, status } = useAutoSavedEvent<MetaTemplateConfig>({
    selectedEvent,
    config,
    emptyDraft: emptyMetaTemplateConfig,
    patch: onSave,
    saving,
  });

  const inboxesQuery = useChatwootInboxes(chatwootInstanceId);
  const templatesQuery = useChatwootInboxTemplates(chatwootInstanceId, chatwootInboxId);

  const inbox = (inboxesQuery.data?.items ?? []).find((i) => i.id === chatwootInboxId);
  const templates = templatesQuery.data?.items ?? [];
  const selectedTemplate = templates.find(
    (t) => t.name === draft.template_name && t.language === (draft.language ?? 'pt_BR'),
  );
  const placeholders = selectedTemplate ? extractTemplatePlaceholders(selectedTemplate) : [];

  function updateName(name: string, language: string) {
    setDraft((d) => {
      const isSwitch = name !== d.template_name || language !== (d.language ?? 'pt_BR');
      return {
        template_name: name,
        language,
        template_params: isSwitch ? {} : d.template_params,
        button_url_param: isSwitch ? undefined : d.button_url_param,
      };
    });
  }
  function updateParam(key: string, value: string) {
    setDraft((d) => ({ ...d, template_params: { ...d.template_params, [key]: value } }));
  }
  function updateUtm(key: string, value: string) {
    setDraft((d) => {
      const utm = { ...(d.utm ?? {}) };
      if (value.trim()) utm[key] = value;
      else delete utm[key];
      return { ...d, utm: Object.keys(utm).length ? utm : null };
    });
  }
  function clearEvent() {
    setDraft(emptyMetaTemplateConfig());
  }

  const metaFrag = assembleUtmFragment(draft.utm);
  const usingCampaignUtm = !metaFrag;
  const effectiveFrag = metaFrag || (campaignUtm ?? '');
  const previewFull = buildCheckoutPreview(exampleCode || 'SEU_CODIGO', coupon, effectiveFrag);
  // The button carries only the base-less suffix (base is fixed in the Meta template).
  const previewSuffix = previewFull.replace('https://pay.kiwify.com.br/', '');

  return (
    <Card accent="amber" className="mt-6">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3>// WhatsApp templates — config por evento</h3>
          <p className="mt-1.5 text-[11px] text-muted">
            Templates aprovados na inbox WhatsApp do Chatwoot. Envio pela inbox
            <code className="mx-1 text-accent-2">{chatwootInboxId ?? '?'}</code>
            ({inbox?.name ?? 'inbox não selecionada'}). Salva automaticamente.
          </p>
        </div>
        <div className="flex items-end gap-3">
          <SaveStatusBadge status={status} />
          <label className="block min-w-[220px]">
            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              Evento
            </span>
            <select
              value={selectedEvent}
              onChange={(e) => setSelectedEvent(e.target.value as EventId)}
            >
              {EVENTS.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {!chatwootInstanceId && (
        <Callout kind="warn">
          Selecione uma instância Chatwoot acima — o envio de WhatsApp usa a inbox dela.
        </Callout>
      )}
      {chatwootInstanceId && !chatwootInboxId && (
        <Callout kind="warn">
          Defina o "Chatwoot inbox ID" da campanha acima pra carregar os templates dessa inbox.
        </Callout>
      )}

      <div className="space-y-4">
        <div>
          <div className="flex items-center justify-between">
            <ChipListHeader
              label="Template"
              hint="Templates APPROVED na inbox WhatsApp"
            />
            <PickerStatus
              isLoading={templatesQuery.isLoading}
              isError={templatesQuery.isError}
              count={templates.length}
              onRefetch={() => templatesQuery.refetch()}
            />
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <select
              value={
                draft.template_name
                  ? `${draft.template_name}::${draft.language ?? 'pt_BR'}`
                  : ''
              }
              onChange={(e) => {
                if (!e.target.value) {
                  updateName('', 'pt_BR');
                  return;
                }
                const [name, language] = e.target.value.split('::');
                updateName(name, language);
              }}
              disabled={!chatwootInboxId || templatesQuery.isLoading}
              className="!w-auto min-w-[280px]"
            >
              <option value="">— sem template (evento ignorado) —</option>
              {templates.map((t) => (
                <option key={`${t.name}-${t.language}`} value={`${t.name}::${t.language}`}>
                  {t.name} ({t.language}) {t.category ? `· ${t.category}` : ''}
                </option>
              ))}
            </select>
            {draft.template_name && (
              <Button variant="ghost" size="sm" onClick={clearEvent}>
                limpar
              </Button>
            )}
          </div>
        </div>

        {selectedTemplate && (
          <div>
            <ChipListHeader
              label="Preview do corpo"
              hint="Placeholders {{N}} são substituídos pelos params abaixo"
            />
            <pre className="mt-1.5 whitespace-pre-wrap rounded-sm border border-border bg-dim px-3 py-2 text-[12px] text-text">
              {selectedTemplate.components.find((c) => c.type === 'BODY' || c.type === 'body')?.text ?? '(template sem BODY)'}
            </pre>
          </div>
        )}

        {selectedTemplate && placeholders.length > 0 && (
          <div>
            <ChipListHeader
              label="Parâmetros do template"
              hint="Suportam templating: {{contact.first_name}}, {{order.product_name}}, {{utm.utm_source}}, etc."
            />
            <div className="mt-1.5 space-y-1.5">
              {placeholders.map((key) => (
                <div key={key} className="flex items-center gap-2">
                  <code className="w-12 shrink-0 text-[12px] text-accent-2">{`{{${key}}}`}</code>
                  <span className="text-muted-2">=</span>
                  <input
                    type="text"
                    value={draft.template_params[key] ?? ''}
                    onChange={(e) => updateParam(key, e.target.value)}
                    placeholder="ex: {{contact.first_name}}"
                    className="!py-1.5 !px-2.5 !text-[12px] flex-1"
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {selectedTemplate && placeholders.length === 0 && (
          <Callout kind="tip">Esse template não tem variáveis — nada pra preencher.</Callout>
        )}

        {draft.template_name && (
          <div className="mt-4 rounded-md border border-border bg-dim/40 p-3">
            <ChipListHeader
              label="UTM do link"
              hint="Rastreio aplicado ao {{checkout_url}} do corpo e ao {{checkout_suffix}} do botão"
            />
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {UTM_FIELDS.map((f) => (
                <label key={f.key} className="block">
                  <span className="mb-1 block text-[10px] lowercase tracking-[0.04em] text-muted-2">
                    {f.label}
                  </span>
                  <input
                    value={draft.utm?.[f.key] ?? ''}
                    onChange={(e) => updateUtm(f.key, e.target.value)}
                    placeholder={f.placeholder}
                    spellCheck={false}
                    autoComplete="off"
                    className="!py-1.5 !px-2.5 !text-[12px]"
                  />
                </label>
              ))}
            </div>
            <div className="mt-3 space-y-2">
              <div>
                <span className="mb-1 block text-[9px] uppercase tracking-[0.12em] text-muted-2">
                  Link completo (corpo · {'{{checkout_url}}'})
                  {usingCampaignUtm && campaignUtm ? ' — UTM da campanha' : ''}
                </span>
                <a
                  href={previewFull}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block break-all rounded-sm border border-border bg-bg px-3 py-2 text-[11.5px] text-accent-2 hover:border-accent-2"
                >
                  {previewFull}
                </a>
              </div>
              <div>
                <span className="mb-1 block text-[9px] uppercase tracking-[0.12em] text-muted-2">
                  Sufixo do botão ({'{{checkout_suffix}}'})
                </span>
                <code className="block break-all rounded-sm border border-border bg-bg px-3 py-2 text-[11.5px] text-accent-3">
                  {previewSuffix}
                </code>
              </div>
            </div>
            <span className="mt-2 block text-[10px] leading-relaxed text-muted-2">
              {exampleCode
                ? 'Usando o primeiro checkout da campanha como exemplo.'
                : 'Cadastre um checkout no bloco acima pra ver o código real; aqui vai SEU_CODIGO.'}{' '}
              Vazio aqui = usa a "UTM do checkout" da campanha.
            </span>
          </div>
        )}

        {draft.template_name && (
          <label className="mt-4 block">
            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
              Botão de URL (opcional)
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={draft.button_url_param ?? ''}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, button_url_param: e.target.value || undefined }))
                }
                placeholder="ex: {{checkout_suffix}}  (só o sufixo — a base fica no template da Meta)"
                className="!py-1.5 !px-2.5 !text-[12px] flex-1 min-w-[240px]"
              />
              {draft.button_url_param !== '{{checkout_suffix}}' && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    setDraft((d) => ({ ...d, button_url_param: '{{checkout_suffix}}' }))
                  }
                >
                  usar {'{{checkout_suffix}}'}
                </Button>
              )}
            </div>
            <span className="mt-1 block text-[10px] leading-relaxed text-muted-2">
              Preenche a variável do botão de URL dinâmico com o sufixo (código + cupom + UTM acima).
              Deixe vazio se o link vai só no corpo ({'{{checkout_url}}'}). Requer template com botão de
              URL aprovado na Meta e Chatwoot com suporte a parâmetro de botão — teste antes de confiar.
            </span>
          </label>
        )}

        {draft.template_name && (
          <div className="flex items-center justify-end">
            <Button variant="ghost" size="sm" onClick={clearEvent}>
              limpar evento
            </Button>
          </div>
        )}
      </div>
    </Card>
  );
}

// ─── Chatwoot per-event editor ────────────────────────────────────────────────

function useChatwootLabels(chatwootInstanceId: string | null) {
  return useQuery({
    queryKey: ['chatwoot-discovery', chatwootInstanceId, 'labels'],
    enabled: Boolean(chatwootInstanceId),
    staleTime: 5 * 60_000,
    queryFn: () =>
      api.get<{ ok: true; items: ChatwootLabelOption[] }>(
        `/api/instances/chatwoot/${chatwootInstanceId}/labels`,
      ),
  });
}

function ChatwootLabelPicker({
  chatwootInstanceId,
  label,
  hint,
  values,
  onChange,
}: {
  chatwootInstanceId: string | null;
  label: string;
  hint?: string;
  values: string[];
  onChange: (v: string[]) => void;
}) {
  const q = useChatwootLabels(chatwootInstanceId);
  const labels = q.data?.items ?? [];
  const [selectValue, setSelectValue] = useState('');
  const available = labels.map((l) => l.title).filter((t) => !values.includes(t));

  function add(title: string) {
    const v = title.trim();
    if (!v || values.includes(v)) return;
    onChange([...values, v]);
    setSelectValue('');
  }

  return (
    <div>
      <div className="flex items-center justify-between">
        <ChipListHeader label={label} hint={hint} />
        <PickerStatus
          isLoading={q.isLoading}
          isError={q.isError}
          count={labels.length}
          onRefetch={() => q.refetch()}
        />
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        {values.map((t) => (
          <Chip key={t} onRemove={() => onChange(values.filter((x) => x !== t))}>
            {t}
          </Chip>
        ))}
        <select
          value={selectValue}
          onChange={(e) => {
            if (e.target.value) add(e.target.value);
          }}
          disabled={!chatwootInstanceId || q.isLoading || available.length === 0}
          className="!w-auto !py-1.5 !px-2.5 !text-[12px] min-w-[260px]"
        >
          <option value="">+ adicionar label…</option>
          {available.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

function ChatwootEventEditor({
  chatwootInstanceId,
  config,
  onSave,
  saving,
}: {
  chatwootInstanceId: string | null;
  config: Partial<Record<EventId, ChatwootEventConfig>>;
  onSave: (next: Partial<Record<EventId, ChatwootEventConfig>>) => void;
  saving: boolean;
}) {
  const [selectedEvent, setSelectedEvent] = useState<EventId>(EVENTS[0].id);
  const { draft, setDraft, status } = useAutoSavedEvent<ChatwootEventConfig>({
    selectedEvent,
    config,
    emptyDraft: emptyChatwootEventConfig,
    patch: onSave,
    saving,
  });

  function update<K extends keyof ChatwootEventConfig>(
    field: K,
    value: ChatwootEventConfig[K],
  ) {
    setDraft((d) => ({ ...d, [field]: value }));
  }

  return (
    <Card accent="cyan" className="mt-6">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3>// Chatwoot — config por evento</h3>
          <p className="mt-1.5 text-[11px] text-muted">
            Labels a aplicar / remover do contato. Skip pula o evento se o contato já tem alguma das labels (ex: já é comprador). Salva automaticamente.
          </p>
        </div>
        <div className="flex items-end gap-3">
          <SaveStatusBadge status={status} />
          <label className="block min-w-[220px]">
            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              Evento
            </span>
            <select
              value={selectedEvent}
              onChange={(e) => setSelectedEvent(e.target.value as EventId)}
            >
              {EVENTS.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {!chatwootInstanceId && (
        <Callout kind="warn">
          Selecione uma instância Chatwoot acima pra carregar as labels disponíveis.
        </Callout>
      )}

      <div className="space-y-4">
        <ChatwootLabelPicker
          chatwootInstanceId={chatwootInstanceId}
          label="Labels — adicionar"
          hint="Labels que vão ser anexadas ao contato (merge com as existentes)"
          values={draft.labels_add}
          onChange={(v) => update('labels_add', v)}
        />
        <ChatwootLabelPicker
          chatwootInstanceId={chatwootInstanceId}
          label="Labels — remover"
          hint="Limpar estados antigos (ex: tirar abandono quando virar comprador)"
          values={draft.labels_remove}
          onChange={(v) => update('labels_remove', v)}
        />
        <ChatwootLabelPicker
          chatwootInstanceId={chatwootInstanceId}
          label="Skip se contato já tem label"
          hint="Se o contato já tem qualquer dessas labels, o evento é ignorado"
          values={draft.skip_if_has_label}
          onChange={(v) => update('skip_if_has_label', v)}
        />
      </div>
    </Card>
  );
}

// ─── Sheets picker (spreadsheet id + tab dropdown) ───────────────────────────

function useSheetTabs(spreadsheetId: string | null) {
  return useQuery({
    queryKey: ['sheets-discovery', 'tabs', spreadsheetId],
    enabled: Boolean(spreadsheetId),
    staleTime: 5 * 60_000,
    queryFn: () =>
      api.get<{ ok: true; items: SheetTabOption[] }>(
        `/api/sheets/tabs?spreadsheet_id=${encodeURIComponent(spreadsheetId!)}`,
      ),
  });
}

function SheetsPicker({
  sheetsId,
  sheetsTab,
  onChangeId,
  onChangeTab,
}: {
  sheetsId: string | null;
  sheetsTab: string | null;
  onChangeId: (v: string | null) => void;
  onChangeTab: (v: string | null) => void;
}) {
  const q = useSheetTabs(sheetsId);
  const tabs = q.data?.items ?? [];

  return (
    <div className="block sm:col-span-2 grid grid-cols-1 gap-3 sm:grid-cols-[2fr_1fr]">
      <label className="block">
        <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
          Google Sheets — Spreadsheet ID
        </span>
        <input
          defaultValue={sheetsId ?? ''}
          onBlur={(e) => {
            const v = e.target.value.trim() || null;
            if (v !== sheetsId) onChangeId(v);
          }}
          placeholder="1a2B3cD4..."
        />
      </label>
      <label className="block">
        <div className="flex items-end justify-between">
          <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
            Aba (tab)
          </span>
          <PickerStatus
            isLoading={q.isLoading}
            isError={q.isError}
            count={tabs.length}
            onRefetch={() => q.refetch()}
          />
        </div>
        <select
          value={sheetsTab ?? ''}
          onChange={(e) => onChangeTab(e.target.value || null)}
          disabled={!sheetsId || q.isLoading}
        >
          <option value="">— escolha uma aba —</option>
          {tabs.map((t) => (
            <option key={t.id} value={t.title}>
              {t.title}
            </option>
          ))}
          {sheetsTab && !tabs.find((t) => t.title === sheetsTab) && (
            <option value={sheetsTab}>{sheetsTab} (não encontrada)</option>
          )}
        </select>
      </label>
    </div>
  );
}

const UTM_FIELDS = [
  { key: 'utm_source', label: 'utm_source', placeholder: 'ex: whatsapp' },
  { key: 'utm_medium', label: 'utm_medium', placeholder: 'ex: grupo' },
  { key: 'utm_campaign', label: 'utm_campaign', placeholder: 'ex: bbe-h' },
  { key: 'utm_term', label: 'utm_term', placeholder: 'ex: bbe-a2' },
  { key: 'utm_content', label: 'utm_content', placeholder: 'ex: msg01' },
] as const;

/** Assemble "utm_source=x&utm_campaign=y" from a params object (blank keys skipped). */
function assembleUtmFragment(utm: Record<string, string> | null | undefined): string {
  if (!utm) return '';
  return UTM_FIELDS.map((f) => {
    const v = (utm[f.key] ?? '').trim();
    return v ? `${f.key}=${encodeURIComponent(v)}` : '';
  })
    .filter(Boolean)
    .join('&');
}

/** Mirror of buildCheckoutLinks() for the panel preview: base + code + ?coupon&utm. */
function buildCheckoutPreview(code: string, coupon: string | null, utmFragment: string): string {
  if (!code) return '';
  const params: string[] = [];
  if (coupon) params.push(`coupon=${encodeURIComponent(coupon)}`);
  const clean = utmFragment.trim().replace(/^[?&]+/, '').replace(/&+$/, '');
  if (clean) params.push(clean);
  const suffix = params.length ? `${code}?${params.join('&')}` : code;
  return `https://pay.kiwify.com.br/${suffix}`;
}

function SendflowMessagesEditor({
  config,
  accountId,
  coupon,
  campaignUtm,
  exampleCode,
  onSave,
  saving,
}: {
  config: Partial<Record<EventId, SendflowEventConfig>>;
  accountId: string | null;
  coupon: string | null;
  campaignUtm: string | null;
  exampleCode: string;
  onSave: (next: Partial<Record<EventId, SendflowEventConfig>>) => void;
  saving: boolean;
}) {
  const [selectedEvent, setSelectedEvent] = useState<EventId>(EVENTS[0].id);
  const { draft, setDraft, status } = useAutoSavedEvent<SendflowEventConfig>({
    selectedEvent,
    config,
    emptyDraft: emptySendflowEventConfig,
    patch: onSave,
    saving,
  });

  const messages = draft.messages ?? [];
  const sendMode = draft.send_mode ?? 'all';
  const isRandom = sendMode === 'random';
  const noun = isRandom ? 'variação' : 'mensagem';

  function updateMessage(i: number, text: string) {
    setDraft((d) => {
      const next = [...(d.messages ?? [])];
      next[i] = { ...next[i], text };
      return { ...d, messages: next };
    });
  }
  function updateMessageUtm(i: number, key: string, value: string) {
    setDraft((d) => {
      const next = [...(d.messages ?? [])];
      const current = next[i] ?? { text: '' };
      const utm = { ...(current.utm ?? {}) };
      if (value.trim()) utm[key] = value;
      else delete utm[key];
      next[i] = { ...current, utm: Object.keys(utm).length ? utm : null };
      return { ...d, messages: next };
    });
  }
  function setSendMode(mode: SendflowSendMode) {
    setDraft((d) => ({ ...d, send_mode: mode }));
  }
  function addMessage() {
    setDraft((d) => ({ ...d, messages: [...(d.messages ?? []), { text: '' }] }));
  }
  function removeMessage(i: number) {
    setDraft((d) => ({ ...d, messages: (d.messages ?? []).filter((_, idx) => idx !== i) }));
  }

  return (
    <Card accent="red" className="mt-6">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3>// SendFlow — mensagens no grupo por evento</h3>
          <p className="mt-1.5 text-[11px] text-muted">
            Postadas <strong>no(s) grupo(s)</strong> selecionados no bloco acima (todos veem), antes
            de remover o comprador. Variáveis:{' '}
            <code className="text-accent-2">{'{{contact.first_name}}'}</code>,{' '}
            <code className="text-accent-2">{'{{contact.name}}'}</code>,{' '}
            <code className="text-accent-2">{'{{order.product_name}}'}</code>,{' '}
            <code className="text-accent-2">{'{{checkout_url}}'}</code>. Salva automaticamente.
          </p>
        </div>
        <div className="flex items-end gap-3">
          <SaveStatusBadge status={status} />
          <label className="block min-w-[220px]">
            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              Evento
            </span>
            <select value={selectedEvent} onChange={(e) => setSelectedEvent(e.target.value as EventId)}>
              {EVENTS.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {messages.length > 0 && !accountId && (
        <Callout kind="warn">
          Defina a "Conta que envia as mensagens" e selecione o(s) grupo(s) no bloco SendFlow acima —
          sem eles a mensagem não é postada no grupo.
        </Callout>
      )}

      <div className="mb-4">
        <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
          Como enviar
        </span>
        <div className="inline-flex overflow-hidden rounded-md border border-border">
          {(
            [
              { mode: 'all' as const, label: 'Todas em ordem' },
              { mode: 'random' as const, label: 'Sortear 1 aleatória' },
            ]
          ).map((opt) => (
            <button
              key={opt.mode}
              type="button"
              onClick={() => setSendMode(opt.mode)}
              className={`px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] transition-colors ${
                sendMode === opt.mode
                  ? 'bg-accent text-bg'
                  : 'bg-transparent text-muted-2 hover:text-text'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <span className="mt-1.5 block text-[10px] leading-relaxed text-muted-2">
          {isRandom ? (
            <>
              Cada compra recebe <strong className="text-text">uma</strong> das variações abaixo,
              sorteada na hora. Cadastre quantas quiser — quanto mais, menos repetição.
            </>
          ) : (
            <>
              Todas as mensagens abaixo são postadas, na ordem — use pra uma sequência (ex:
              boas-vindas + instrução).
            </>
          )}
        </span>
      </div>

      {isRandom && messages.length === 1 && (
        <Callout kind="tip">
          Só há 1 variação — todo mundo vai receber ela. Adicione mais pra o sorteio fazer efeito.
        </Callout>
      )}

      <div className="space-y-3">
        {messages.length === 0 && (
          <p className="text-[11px] text-muted-2">
            Nenhuma {noun} para este evento. Adicione uma abaixo.
          </p>
        )}
        {messages.map((m, i) => {
          const msgFrag = assembleUtmFragment(m.utm);
          const usingCampaign = !msgFrag;
          const effectiveFrag = msgFrag || (campaignUtm ?? '');
          const hasLink = m.text.includes('{{checkout_url}}') || m.text.includes('{{checkout_suffix}}');
          const preview = buildCheckoutPreview(exampleCode || 'SEU_CODIGO', coupon, effectiveFrag);
          return (
            <div key={i} className="rounded-md border border-border bg-dim/40 p-3">
              <div className="flex items-start gap-2">
                <span className="mt-2 w-5 text-right text-[11px] font-semibold text-muted-2">
                  {isRandom ? String.fromCharCode(65 + i) : `${i + 1}.`}
                </span>
                <textarea
                  rows={3}
                  value={m.text}
                  onChange={(e) => updateMessage(i, e.target.value)}
                  placeholder="Parabéns {{contact.first_name}}! Garanta sua próxima etapa 👉 {{checkout_url}}"
                  style={{ resize: 'vertical', fontFamily: '"JetBrains Mono", monospace' }}
                  className="flex-1"
                />
                <button
                  type="button"
                  onClick={() => removeMessage(i)}
                  className="mt-1 rounded-sm border border-accent-5/30 px-2 py-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-accent-5 hover:bg-accent-5/15"
                >
                  remover
                </button>
              </div>

              <details className="ml-7 mt-2 group">
                <summary className="cursor-pointer select-none text-[11px] font-semibold uppercase tracking-[0.08em] text-accent list-none">
                  <span className="inline-block transition-transform group-open:rotate-90">▸</span> UTM do
                  link {'{{checkout_url}}'}
                  {!usingCampaign && (
                    <span className="ml-2 rounded-sm bg-accent-glow px-1.5 py-0.5 text-[9px] tracking-[0.06em] text-accent">
                      próprio
                    </span>
                  )}
                  {usingCampaign && campaignUtm && (
                    <span className="ml-2 rounded-sm border border-border-2 px-1.5 py-0.5 text-[9px] tracking-[0.06em] text-muted-2">
                      usando da campanha
                    </span>
                  )}
                </summary>

                <div className="mt-3 space-y-3">
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {UTM_FIELDS.map((f) => (
                      <label key={f.key} className="block">
                        <span className="mb-1 block text-[10px] lowercase tracking-[0.04em] text-muted-2">
                          {f.label}
                        </span>
                        <input
                          value={m.utm?.[f.key] ?? ''}
                          onChange={(e) => updateMessageUtm(i, f.key, e.target.value)}
                          placeholder={f.placeholder}
                          spellCheck={false}
                          autoComplete="off"
                          className="text-[12px]"
                        />
                      </label>
                    ))}
                  </div>

                  <div>
                    <span className="mb-1 block text-[9px] uppercase tracking-[0.12em] text-muted-2">
                      Prévia do link {usingCampaign && campaignUtm ? '(UTM da campanha)' : ''}
                    </span>
                    <a
                      href={preview}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block break-all rounded-sm border border-border bg-bg px-3 py-2 text-[11.5px] text-accent-2 hover:border-accent-2"
                    >
                      {preview}
                    </a>
                    <span className="mt-1 block text-[10px] leading-relaxed text-muted-2">
                      {exampleCode
                        ? 'Usando o primeiro checkout da campanha como exemplo.'
                        : 'Cadastre um checkout no bloco acima pra ver o código real; aqui vai SEU_CODIGO.'}{' '}
                      {!hasLink && (
                        <span className="text-accent-4">
                          Esta mensagem ainda não usa {'{{checkout_url}}'} — adicione no texto pra o link
                          aparecer.
                        </span>
                      )}
                    </span>
                  </div>
                </div>
              </details>
            </div>
          );
        })}
        <Button variant="ghost" size="sm" onClick={addMessage}>
          + {noun}
        </Button>
      </div>
    </Card>
  );
}

function useSendflowTemplates() {
  return useQuery({
    queryKey: ['sendflow', 'templates'],
    staleTime: 90_000,
    queryFn: () =>
      api.get<SendflowListResponse<SendflowTemplateOption>>('/api/sendflow/templates'),
  });
}

function normalizeTimes(raw: string): string[] {
  return raw
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const m = /^(\d{1,2}):(\d{2})$/.exec(s);
      if (!m) return null;
      const h = Math.min(23, Number(m[1]));
      return `${String(h).padStart(2, '0')}:${m[2]}`;
    })
    .filter((v): v is string => v !== null);
}

interface BroadcastTestResult {
  ok: boolean;
  result?: {
    ok: boolean;
    reason?: 'no_target' | 'no_content' | 'no_names' | 'template_not_found';
    posted: number;
    namesCount?: number;
    preview?: string;
  };
  error?: string;
  message?: string;
}

const TEST_REASON_TEXT: Record<string, string> = {
  no_target: 'Falta a release, a conta ou o(s) grupo(s) no bloco SendFlow acima.',
  no_content: 'Nenhuma variação de texto preenchida.',
  no_names: 'A planilha não tem nenhuma compra aprovada ainda (ou a aba está errada).',
  template_not_found: 'O modelo do SendFlow não foi encontrado.',
};

function BroadcastTestFeedback({ res }: { res: BroadcastTestResult }) {
  // Network / server error (ok:false at the envelope level).
  if (!res.ok && !res.result) {
    return (
      <div className="ml-11 mt-2">
        <Callout kind="danger">Erro ao enviar: {res.message || res.error || 'desconhecido'}</Callout>
      </div>
    );
  }
  const r = res.result;
  if (!r) return null;
  if (!r.ok) {
    return (
      <div className="ml-11 mt-2">
        <Callout kind="warn">
          Não enviou — {r.reason ? TEST_REASON_TEXT[r.reason] ?? r.reason : 'nada foi postado'}
        </Callout>
      </div>
    );
  }
  return (
    <div className="ml-11 mt-2 space-y-2">
      <Callout kind="tip">
        Enviado ✓ {r.posted} mensagem(ns) postada(s) no grupo
        {typeof r.namesCount === 'number' ? ` · ${r.namesCount} nome(s) na lista` : ''}.
      </Callout>
      {r.preview && (
        <pre className="whitespace-pre-wrap rounded-sm border border-border bg-dim px-3 py-2 text-[12px] text-text">
          {r.preview}
        </pre>
      )}
    </div>
  );
}

function BroadcastsEditor({
  campaignId,
  broadcasts,
  hasTarget,
  onSave,
}: {
  campaignId: string;
  broadcasts: SendflowBroadcast[];
  hasTarget: boolean;
  onSave: (next: SendflowBroadcast[]) => void;
}) {
  const q = useSendflowTemplates();
  const templates = q.data?.items ?? [];
  const noApiKey = q.data?.ok === false && q.data?.error === 'no_api_key';

  const [testResults, setTestResults] = useState<Record<string, BroadcastTestResult>>({});
  const [testingId, setTestingId] = useState<string | null>(null);
  const testNow = useMutation({
    mutationFn: (broadcastId: string) =>
      api.post<BroadcastTestResult>(
        `/api/campaigns/${campaignId}/broadcasts/${broadcastId}/test`,
      ),
    onMutate: (broadcastId: string) => setTestingId(broadcastId),
    onSettled: () => setTestingId(null),
    onSuccess: (data, broadcastId) =>
      setTestResults((r) => ({ ...r, [broadcastId]: data })),
    onError: (err, broadcastId) =>
      setTestResults((r) => ({
        ...r,
        [broadcastId]: { ok: false, error: 'network', message: String(err) },
      })),
  });

  function update(i: number, patch: Partial<SendflowBroadcast>) {
    onSave(broadcasts.map((b, idx) => (idx === i ? { ...b, ...patch } : b)));
  }
  function add() {
    onSave([
      ...broadcasts,
      {
        id: crypto.randomUUID(),
        enabled: true,
        kind: 'template',
        template_id: '',
        label: '',
        times: ['09:00'],
      },
    ]);
  }
  function addNames() {
    onSave([
      ...broadcasts,
      {
        id: crypto.randomUUID(),
        enabled: true,
        kind: 'names',
        label: 'Lista de contemplados',
        times: ['09:00', '14:00', '20:00'],
        messages: [''],
        send_mode: 'random',
        names_limit: 30,
        names_order: 'recent',
      },
    ]);
  }
  function updateVariation(i: number, vi: number, text: string) {
    const b = broadcasts[i];
    if (!b) return;
    const messages = [...(b.messages ?? [])];
    messages[vi] = text;
    update(i, { messages });
  }
  function addVariation(i: number) {
    const b = broadcasts[i];
    if (!b) return;
    update(i, { messages: [...(b.messages ?? []), ''] });
  }
  function removeVariation(i: number, vi: number) {
    const b = broadcasts[i];
    if (!b) return;
    update(i, { messages: (b.messages ?? []).filter((_, idx) => idx !== vi) });
  }
  function remove(i: number) {
    onSave(broadcasts.filter((_, idx) => idx !== i));
  }

  function summarize(msgs: SendflowTemplateOption['messages']): string {
    const counts: Record<string, number> = {};
    for (const m of msgs) counts[m.type] = (counts[m.type] ?? 0) + 1;
    return Object.entries(counts)
      .map(([t, n]) => `${n} ${t}`)
      .join(' · ');
  }

  return (
    <Card accent="red" className="mt-6">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3>// SendFlow — reenvio agendado no grupo</h3>
          <p className="mt-1.5 text-[11px] text-muted">
            Postagens automáticas no(s) grupo(s) da campanha, nos horários definidos, todo dia (fuso
            São Paulo). Dois tipos: <strong>modelo</strong> (mensagem + vídeo hospedados no SendFlow) e{' '}
            <strong>lista de contemplados</strong> (texto com os nomes de quem já comprou, lidos da
            planilha).
          </p>
        </div>
        <PickerStatus
          isLoading={q.isLoading}
          isError={q.isError || q.data?.ok === false}
          count={templates.length}
          onRefetch={() => q.refetch()}
        />
      </div>

      {noApiKey && (
        <Callout kind="warn">
          Chave da API do SendFlow não configurada — cadastre em{' '}
          <Link to="/settings" className="underline">
            Configurações
          </Link>{' '}
          pra listar os modelos.
        </Callout>
      )}
      {!hasTarget && broadcasts.length > 0 && (
        <Callout kind="warn">
          Selecione a release, a conta e o(s) grupo(s) no bloco SendFlow acima — o reenvio usa esse
          mesmo alvo.
        </Callout>
      )}

      <div className="space-y-3">
        {broadcasts.length === 0 && (
          <p className="text-[11px] text-muted-2">Nenhum reenvio agendado. Adicione um abaixo.</p>
        )}
        {broadcasts.map((b, i) => {
          const kind = b.kind ?? 'template';
          const tpl = templates.find((t) => t.id === b.template_id);
          const variations = b.messages ?? [];
          return (
            <div key={b.id} className="rounded border border-border bg-dim p-3">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  role="switch"
                  aria-checked={b.enabled}
                  onClick={() => update(i, { enabled: !b.enabled })}
                  className={`relative h-[18px] w-8 shrink-0 rounded-[10px] border transition-colors ${
                    b.enabled ? 'border-accent bg-accent/15' : 'border-border bg-surface'
                  }`}
                  title={b.enabled ? 'ativo' : 'pausado'}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 h-3.5 w-3.5 rounded-full transition-transform ${
                      b.enabled ? 'bg-accent translate-x-3.5' : 'bg-muted'
                    }`}
                  />
                </button>
                <span
                  className={`shrink-0 rounded-sm px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.1em] ${
                    kind === 'names'
                      ? 'bg-accent-3/15 text-accent-3'
                      : 'bg-accent/15 text-accent'
                  }`}
                >
                  {kind === 'names' ? 'lista de nomes' : 'modelo'}
                </span>
                {kind === 'template' ? (
                  <select
                    value={b.template_id ?? ''}
                    onChange={(e) => {
                      const t = templates.find((x) => x.id === e.target.value);
                      update(i, { template_id: e.target.value, label: t?.title ?? '' });
                    }}
                    className="min-w-[200px] flex-1"
                    disabled={q.isLoading}
                  >
                    <option value="">— escolha o modelo —</option>
                    {templates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title}
                      </option>
                    ))}
                    {b.template_id && !templates.find((t) => t.id === b.template_id) && (
                      <option value={b.template_id}>{b.label || b.template_id} (fora da lista)</option>
                    )}
                  </select>
                ) : (
                  <input
                    defaultValue={b.label ?? ''}
                    key={`lbl-${b.id}`}
                    onBlur={(e) => {
                      if (e.target.value !== (b.label ?? '')) update(i, { label: e.target.value });
                    }}
                    placeholder="nome interno (ex: Lista de contemplados)"
                    className="min-w-[200px] flex-1"
                  />
                )}
                <input
                  defaultValue={b.times.join(', ')}
                  key={`t-${b.id}-${b.times.join(',')}`}
                  onBlur={(e) => {
                    const times = normalizeTimes(e.target.value);
                    if (JSON.stringify(times) !== JSON.stringify(b.times)) update(i, { times });
                  }}
                  placeholder="09:00, 14:00, 20:00"
                  className="w-[180px]"
                />
                <button
                  type="button"
                  onClick={() => testNow.mutate(b.id)}
                  disabled={testingId === b.id || !hasTarget}
                  title={!hasTarget ? 'Configure release/conta/grupo no bloco SendFlow acima' : ''}
                  className="rounded-sm border border-accent-3/40 px-2 py-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-accent-3 hover:bg-accent-3/15 disabled:opacity-40"
                >
                  {testingId === b.id ? 'enviando…' : 'enviar agora'}
                </button>
                <button
                  type="button"
                  onClick={() => remove(i)}
                  className="rounded-sm border border-accent-5/30 px-2 py-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-accent-5 hover:bg-accent-5/15"
                >
                  remover
                </button>
              </div>

              {testResults[b.id] && (
                <BroadcastTestFeedback res={testResults[b.id]!} />
              )}

              {kind === 'template' && (
                <div className="mt-1.5 pl-11 text-[10px] text-muted-2">
                  {tpl
                    ? `modelo: ${summarize(tpl.messages)} · ${b.times.length} horário(s)/dia`
                    : b.template_id
                      ? 'modelo fora da lista atual (verifique a chave/permissão)'
                      : 'escolha um modelo do SendFlow'}
                </div>
              )}

              {kind === 'names' && (
                <div className="mt-3 space-y-3 pl-11">
                  <p className="text-[10px] leading-relaxed text-muted-2">
                    Use <code className="text-accent-2">INSERIR NOMES</code> onde entra a lista de
                    quem já comprou (lida da planilha) e{' '}
                    <code className="text-accent-2">INSERIR LINK</code> onde entra o link de compra.
                    {variations.length > 1 && b.send_mode !== 'all'
                      ? ' Uma variação é sorteada a cada horário.'
                      : ''}
                  </p>

                  {variations.map((text, vi) => (
                    <div key={vi} className="flex items-start gap-2">
                      <span className="mt-2 w-5 text-right text-[11px] font-semibold text-muted-2">
                        {String.fromCharCode(65 + vi)}
                      </span>
                      <textarea
                        rows={5}
                        value={text}
                        onChange={(e) => updateVariation(i, vi, e.target.value)}
                        placeholder={
                          '📋 Famílias que já garantiram a bolsa até agora:\n\nINSERIR NOMES\n\nCada nome é uma vaga a menos.\n\n🔗 Garanta a sua: INSERIR LINK'
                        }
                        style={{ resize: 'vertical', fontFamily: '"JetBrains Mono", monospace' }}
                        className="flex-1 !text-[12px]"
                      />
                      <button
                        type="button"
                        onClick={() => removeVariation(i, vi)}
                        className="mt-1 rounded-sm border border-accent-5/30 px-2 py-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-accent-5 hover:bg-accent-5/15"
                      >
                        remover
                      </button>
                    </div>
                  ))}
                  <Button variant="ghost" size="sm" onClick={() => addVariation(i)}>
                    + variação
                  </Button>

                  <div className="flex flex-wrap items-end gap-4 pt-1">
                    <label className="block">
                      <span className="mb-1 block text-[10px] uppercase tracking-[0.06em] text-muted-2">
                        Quando há várias variações
                      </span>
                      <select
                        value={b.send_mode ?? 'random'}
                        onChange={(e) =>
                          update(i, { send_mode: e.target.value as 'all' | 'random' })
                        }
                        className="!w-auto !py-1.5 !px-2.5 !text-[12px]"
                      >
                        <option value="random">Sortear 1</option>
                        <option value="all">Enviar todas</option>
                      </select>
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-[10px] uppercase tracking-[0.06em] text-muted-2">
                        Máx. de nomes
                      </span>
                      <input
                        type="number"
                        min={1}
                        defaultValue={b.names_limit ?? 30}
                        key={`nl-${b.id}`}
                        onBlur={(e) => {
                          const n = Math.max(1, Number(e.target.value) || 30);
                          if (n !== (b.names_limit ?? 30)) update(i, { names_limit: n });
                        }}
                        className="!w-[90px] !py-1.5 !px-2.5 !text-[12px]"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-[10px] uppercase tracking-[0.06em] text-muted-2">
                        Ordem
                      </span>
                      <select
                        value={b.names_order ?? 'recent'}
                        onChange={(e) =>
                          update(i, { names_order: e.target.value as SendflowNamesOrder })
                        }
                        className="!w-auto !py-1.5 !px-2.5 !text-[12px]"
                      >
                        <option value="recent">Mais recentes primeiro</option>
                        <option value="first">Ordem de compra</option>
                      </select>
                    </label>
                  </div>
                </div>
              )}
            </div>
          );
        })}
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" size="sm" onClick={add}>
            + modelo (mensagem/vídeo)
          </Button>
          <Button variant="ghost" size="sm" onClick={addNames}>
            + lista de contemplados
          </Button>
        </div>
      </div>
    </Card>
  );
}

function useLadders() {
  return useQuery({
    queryKey: ['ladders'],
    queryFn: () => api.get<{ ok: true; ladders: CouponLadder[] }>('/api/ladders'),
  });
}

function parseSwitchyRef(line: string): { domain: string; slug: string } | null {
  const s = line.trim().replace(/^https?:\/\//, '').replace(/\/+$/, '');
  const m = /^([^/]+)\/(.+)$/.exec(s);
  return m ? { domain: m[1]!, slug: m[2]! } : null;
}

function SalesMilestonesEditor({
  campaignId,
  milestones,
  hasTarget,
  onSave,
}: {
  campaignId: string;
  milestones: SaleMilestone[];
  hasTarget: boolean;
  onSave: (next: SaleMilestone[]) => void;
}) {
  const qc = useQueryClient();
  const stateQ = useQuery({
    queryKey: ['milestone-state', campaignId],
    queryFn: () =>
      api.get<{ ok: true; state: { count: number; fired: Record<string, boolean> } | null }>(
        `/api/campaigns/${campaignId}/milestone-state`,
      ),
  });
  const current = stateQ.data?.state?.count ?? 0;
  const firedCount = Object.keys(stateQ.data?.state?.fired ?? {}).length;

  const [seedValue, setSeedValue] = useState('');
  const seed = useMutation({
    mutationFn: (count: number) =>
      api.post(`/api/campaigns/${campaignId}/milestone-state`, { count }),
    onSuccess: () => {
      setSeedValue('');
      void qc.invalidateQueries({ queryKey: ['milestone-state', campaignId] });
    },
  });

  function update(i: number, patch: Partial<SaleMilestone>) {
    onSave(milestones.map((m, idx) => (idx === i ? { ...m, ...patch } : m)));
  }
  function add() {
    const nextCount = milestones.reduce((mx, m) => Math.max(mx, m.count), 0) + 1;
    onSave([...milestones, { count: nextCount, text: '', label: '' }]);
  }
  function remove(i: number) {
    onSave(milestones.filter((_, idx) => idx !== i));
  }

  const sorted = [...milestones].sort((a, b) => a.count - b.count);

  return (
    <Card accent="green" className="mt-6">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3>// Marcos de venda — aviso por nº de compras</h3>
          <p className="mt-1.5 text-[11px] text-muted">
            Dispara uma mensagem no(s) grupo(s) da campanha quando o total de <strong>compras
            aprovadas</strong> atinge o número configurado (independe de cupom). Cada marco dispara{' '}
            <strong>uma única vez</strong>. A copy é enviada <strong>exatamente como está</strong> (sem
            substituição de variáveis).
          </p>
        </div>
        <div className="text-right text-[11px] text-muted">
          <div>
            Vendas contadas:{' '}
            <span className="font-semibold text-text">{stateQ.isLoading ? '…' : current}</span>
          </div>
          <div>
            Marcos disparados: <span className="font-semibold text-text">{firedCount}</span>
          </div>
          <button
            type="button"
            onClick={() => void stateQ.refetch()}
            className="mt-1 rounded-sm border border-border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted transition-colors hover:border-accent hover:text-accent"
          >
            Atualizar
          </button>
        </div>
      </div>

      {!hasTarget && (
        <Callout kind="warn">
          Nenhum grupo do SendFlow configurado nesta campanha — os marcos não têm pra onde postar.
          Configure os destinos do SendFlow primeiro.
        </Callout>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-2 rounded border border-dashed border-border-2 bg-dim px-3 py-2.5 text-[11px]">
        <span className="text-muted">Ajustar contador (ex.: alinhar com vendas já ocorridas):</span>
        <input
          type="number"
          min={0}
          value={seedValue}
          onChange={(e) => setSeedValue(e.target.value)}
          placeholder={String(current)}
          className="w-24 rounded-sm border border-border bg-surface px-2 py-1 text-[12px] text-text"
        />
        <Button
          variant="ghost"
          size="sm"
          disabled={seed.isPending || seedValue.trim() === '' || !Number.isInteger(Number(seedValue))}
          onClick={() => seed.mutate(Number(seedValue))}
        >
          {seed.isPending ? 'Salvando…' : 'Definir contador'}
        </Button>
        <span className="text-muted2">
          Marcos com nº ≤ o contador são marcados como já disparados (não reenviam).
        </span>
      </div>

      <div className="space-y-3">
        {sorted.length === 0 && (
          <p className="text-[12px] text-muted2">Nenhum marco configurado ainda.</p>
        )}
        {sorted.map((m) => {
          const i = milestones.indexOf(m);
          const done = m.count <= current;
          return (
            <div key={i} className="rounded border border-border bg-dim px-4 py-3">
              <div className="mb-2 flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 text-[11px] text-muted">
                  Na compra nº
                  <input
                    type="number"
                    min={1}
                    value={m.count}
                    onChange={(e) => update(i, { count: Number(e.target.value) })}
                    className="w-20 rounded-sm border border-border bg-surface px-2 py-1 text-[12px] font-semibold text-text"
                  />
                </label>
                <input
                  type="text"
                  value={m.label ?? ''}
                  placeholder="rótulo (opcional, ex.: 50% / restam 20)"
                  onChange={(e) => update(i, { label: e.target.value })}
                  className="min-w-[180px] flex-1 rounded-sm border border-border bg-surface px-2 py-1 text-[12px] text-text"
                />
                <span
                  className={`rounded-[3px] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] ${
                    done ? 'bg-accent-3/15 text-accent-3' : 'bg-border text-muted'
                  }`}
                >
                  {done ? 'já passou' : 'pendente'}
                </span>
                <button
                  type="button"
                  onClick={() => remove(i)}
                  className="ml-auto rounded-sm border border-accent-5/30 px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-accent-5 transition-colors hover:bg-accent-5/15"
                >
                  Remover
                </button>
              </div>
              <textarea
                value={m.text}
                placeholder="Mensagem que será postada no grupo quando atingir esse nº de compras"
                onChange={(e) => update(i, { text: e.target.value })}
                rows={4}
                className="w-full rounded-sm border border-border bg-surface px-3 py-2 text-[12px] leading-relaxed text-text"
              />
            </div>
          );
        })}
      </div>

      <div className="mt-4">
        <Button variant="ghost" size="sm" onClick={add}>
          + Adicionar marco
        </Button>
      </div>
    </Card>
  );
}

function BlackFridayLadderEditor({
  ladderId,
  onAttach,
}: {
  ladderId: string | null;
  onAttach: (id: string | null) => void;
}) {
  const qc = useQueryClient();
  const q = useLadders();
  const ladders = q.data?.ladders ?? [];
  const ladder = ladders.find((l) => l.id === ladderId) ?? null;

  const patch = useMutation({
    mutationFn: (body: Partial<CouponLadder>) =>
      api.patch<{ ladder: CouponLadder }>(`/api/ladders/${ladderId}`, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['ladders'] }),
  });
  const createLadder = useMutation({
    mutationFn: () => api.post<{ ladder: CouponLadder }>('/api/ladders', { name: 'Escada Black Friday' }),
    onSuccess: async (r) => {
      await qc.invalidateQueries({ queryKey: ['ladders'] });
      onAttach(r.ladder.id);
    },
  });

  const tiers = ladder?.tiers ?? [];

  function setTiers(next: BfTier[]) {
    patch.mutate({ tiers: next });
  }
  function updateTier(i: number, field: keyof BfTier, value: string | number | null) {
    const next = tiers.map((t, idx) => (idx === i ? { ...t, [field]: value } : t));
    setTiers(next);
  }

  return (
    <Card accent="amber" className="mt-6">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3>// Black Friday — escada de cupons</h3>
          <p className="mt-1.5 max-w-2xl text-[11px] text-muted">
            Conforme as vendas COM cupom (lido de <code className="text-accent-2">Discount.coupon_code</code>)
            somam, o cupom regride (CPDF10 → CPDF9 → …). Na virada, atualiza os links do Switchy e avisa
            no(s) grupo(s). Anexe as 2 campanhas da oferta à mesma escada pra somar as duas.
          </p>
        </div>
        <label className="block min-w-[220px]">
          <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
            Escada desta campanha
          </span>
          <select
            value={ladderId ?? ''}
            onChange={(e) => {
              if (e.target.value === '__new__') createLadder.mutate();
              else onAttach(e.target.value || null);
            }}
          >
            <option value="">— nenhuma —</option>
            {ladders.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
            <option value="__new__">+ criar nova escada</option>
          </select>
        </label>
      </div>

      {!ladder ? (
        <p className="text-[11px] text-muted-2">
          Sem escada anexada. Crie uma (ou escolha a mesma das 2 campanhas da oferta) pra ativar a Black
          Friday nesta campanha.
        </p>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              role="switch"
              aria-checked={ladder.enabled}
              onClick={() => patch.mutate({ enabled: !ladder.enabled })}
              className={`relative h-[18px] w-8 shrink-0 rounded-[10px] border transition-colors ${
                ladder.enabled ? 'border-accent-3 bg-accent-3/15' : 'border-border bg-surface'
              }`}
              title={ladder.enabled ? 'ligada' : 'desligada'}
            >
              <span
                className={`absolute top-0.5 left-0.5 h-3.5 w-3.5 rounded-full transition-transform ${
                  ladder.enabled ? 'bg-accent-3 translate-x-3.5' : 'bg-muted'
                }`}
              />
            </button>
            <span className="text-[11px] text-muted">
              {ladder.enabled ? 'Ligada' : 'Desligada'}
            </span>
            <span className="text-[11px] text-muted-2">
              Vendidas: <strong className="text-text">{ladder.total_sold}</strong> · Faixa atual:{' '}
              <code className="text-accent-4">{ladder.tiers[ladder.tier_index]?.coupon ?? '—'}</code>
            </span>
            <label className="ml-auto flex items-center gap-2 text-[11px] text-muted-2">
              avisar a cada
              <input
                type="number"
                min={0}
                defaultValue={ladder.announce_every}
                key={`ae-${ladder.id}-${ladder.announce_every}`}
                onBlur={(e) => {
                  const n = Math.max(0, Number(e.target.value) || 0);
                  if (n !== ladder.announce_every) patch.mutate({ announce_every: n });
                }}
                className="!w-[70px] !py-1 !px-2 !text-[12px]"
              />
              vendas
            </label>
          </div>

          <div>
            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
              Faixas (ordem: maior desconto primeiro)
            </span>
            <div className="space-y-3">
              {tiers.map((t, i) => (
                <div key={i} className="rounded border border-border bg-surface p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="w-5 text-right text-[11px] font-semibold text-muted-2">{i + 1}.</span>
                    <input
                      defaultValue={t.coupon}
                      key={`c-${ladder.id}-${i}-${t.coupon}`}
                      onBlur={(e) => e.target.value !== t.coupon && updateTier(i, 'coupon', e.target.value)}
                      placeholder="CPDF10"
                      className="!w-[110px] !py-1.5 !px-2.5 !text-[12px]"
                    />
                    <input
                      type="number"
                      min={0}
                      defaultValue={t.quota}
                      key={`q-${ladder.id}-${i}-${t.quota}`}
                      onBlur={(e) => {
                        const n = Math.max(0, Number(e.target.value) || 0);
                        if (n !== t.quota) updateTier(i, 'quota', n);
                      }}
                      placeholder="qtd"
                      className="!w-[80px] !py-1.5 !px-2.5 !text-[12px]"
                      title="Quantas vendas essa faixa dura"
                    />
                    <input
                      defaultValue={t.label ?? ''}
                      key={`l-${ladder.id}-${i}-${t.label ?? ''}`}
                      onBlur={(e) => e.target.value !== (t.label ?? '') && updateTier(i, 'label', e.target.value || null)}
                      placeholder="10%"
                      className="!w-[70px] !py-1.5 !px-2.5 !text-[12px]"
                      title="Rótulo (ex: 10%) usado no aviso"
                    />
                    <input
                      type="datetime-local"
                      defaultValue={t.until ? t.until.slice(0, 16) : ''}
                      key={`u-${ladder.id}-${i}-${t.until ?? ''}`}
                      onBlur={(e) => {
                        const v = e.target.value ? new Date(e.target.value).toISOString() : null;
                        if (v !== (t.until ?? null)) updateTier(i, 'until', v);
                      }}
                      className="!w-[200px] !py-1.5 !px-2.5 !text-[12px]"
                      title="(Opcional) regride nesta data mesmo sem bater a quota"
                    />
                    <button
                      type="button"
                      onClick={() => setTiers(tiers.filter((_, idx) => idx !== i))}
                      className="ml-auto rounded-sm border border-accent-5/30 px-2 py-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-accent-5 hover:bg-accent-5/15"
                    >
                      x
                    </button>
                  </div>

                  {i > 0 && (
                    <label className="mt-2 block">
                      <span className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-2">
                        Mensagem da virada (quando {t.coupon || 'este cupom'} entra no ar)
                      </span>
                      <textarea
                        rows={3}
                        defaultValue={t.announce_text ?? ''}
                        key={`at-${ladder.id}-${i}`}
                        onBlur={(e) => {
                          const v = e.target.value;
                          if (v !== (t.announce_text ?? '')) updateTier(i, 'announce_text', v || null);
                        }}
                        placeholder={'Ex: 🚫 O cupom anterior acabou. Já liberei o ' + (t.coupon || 'CPDFx') + '!\n👉 Use no checkout: INSERIR LINK'}
                        className="!text-[12px]"
                        style={{ fontFamily: '"JetBrains Mono", monospace' }}
                      />
                    </label>
                  )}

                  <TierRemainingEditor
                    coupon={t.coupon}
                    messages={t.remaining_messages ?? []}
                    onChange={(msgs) =>
                      setTiers(
                        tiers.map((tt, idx) =>
                          idx === i ? { ...tt, remaining_messages: msgs } : tt,
                        ),
                      )
                    }
                  />
                </div>
              ))}
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setTiers([...tiers, { coupon: '', quota: 100, label: '' }])}
              >
                + faixa
              </Button>
            </div>
            <p className="mt-2 text-[10px] leading-relaxed text-muted-2">
              Tokens nas mensagens: <code>INSERIR LINK</code> (vira o link do Switchy, com o cupom
              trocado), <code>INSERIR CUPOM</code> (o cupom da faixa) e <code>{'{{label}}'}</code> (o
              rótulo, ex: 10%). A <strong>virada</strong> dispara 1× quando a faixa entra no ar; as de{' '}
              <strong>cupom acabando</strong> disparam 1× cada, quando sobra aquela % da quota.
            </p>
          </div>

          <label className="block">
            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
              Links do Switchy (1 por linha — ex: links.danilogato.com.br/123M4)
            </span>
            <textarea
              rows={3}
              defaultValue={(ladder.switchy_links ?? []).map((l) => `${l.domain}/${l.slug}`).join('\n')}
              key={`sl-${ladder.id}-${(ladder.switchy_links ?? []).length}`}
              onBlur={(e) => {
                const refs = e.target.value
                  .split('\n')
                  .map((l) => parseSwitchyRef(l))
                  .filter((r): r is { domain: string; slug: string } => r !== null);
                patch.mutate({ switchy_links: refs });
              }}
              placeholder="links.danilogato.com.br/123M4"
              style={{ fontFamily: '"JetBrains Mono", monospace' }}
              className="!text-[12px]"
            />
            <span className="mt-1 block text-[10px] leading-relaxed text-muted-2">
              Na virada, o <code>coupon=</code> do destino desses links é trocado pro cupom da nova faixa
              (preserva o resto do link). Teste a leitura em Configurações → Switchy antes.
            </span>
          </label>

          <Callout kind="tip">
            O aviso é postado nos <strong>grupos do SendFlow da campanha</strong> (o bloco “SendFlow ·
            grupos” lá em cima) — inclusive quando você soma <strong>vários releases</strong> lá. Basta
            anexar a campanha a esta escada; não precisa reconfigurar os grupos aqui. Vendas com os
            cupons da escada, em qualquer campanha anexada, somam no mesmo contador.
          </Callout>
        </div>
      )}
    </Card>
  );
}

function TierRemainingEditor({
  coupon,
  messages,
  onChange,
}: {
  coupon: string;
  messages: TierRemainingMessage[];
  onChange: (next: TierRemainingMessage[]) => void;
}) {
  const update = (i: number, patch: Partial<TierRemainingMessage>) =>
    onChange(messages.map((m, idx) => (idx === i ? { ...m, ...patch } : m)));
  const suggested = [50, 25, 10].find((p) => !messages.some((m) => m.percent === p)) ?? 25;
  return (
    <div className="mt-2">
      <span className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-2">
        Cupom acabando ({coupon || 'esta faixa'}) — avisos por % restante
      </span>
      <div className="space-y-2">
        {messages.length === 0 && (
          <p className="text-[10px] text-muted-2">
            Nenhum aviso. Adicione um e escolha a % restante (ex: 50, 25, 10) + o texto.
          </p>
        )}
        {messages.map((m, i) => (
          <div key={i} className="rounded border border-border bg-dim p-2">
            <div className="mb-1.5 flex items-center gap-2">
              <span className="text-[10px] text-muted-2">restam</span>
              <input
                type="number"
                min={1}
                max={100}
                defaultValue={m.percent}
                key={`rp-${i}-${m.percent}`}
                onBlur={(e) => {
                  const n = Math.max(1, Math.min(100, Number(e.target.value) || 0));
                  if (n !== m.percent) update(i, { percent: n });
                }}
                className="!w-[64px] !py-1 !px-2 !text-[12px]"
              />
              <span className="text-[10px] text-muted-2">%</span>
              <button
                type="button"
                onClick={() => onChange(messages.filter((_, idx) => idx !== i))}
                className="ml-auto rounded-sm border border-accent-5/30 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-accent-5 hover:bg-accent-5/15"
              >
                remover
              </button>
            </div>
            <textarea
              rows={3}
              defaultValue={m.text}
              key={`rt-${i}`}
              onBlur={(e) => {
                if (e.target.value !== m.text) update(i, { text: e.target.value });
              }}
              placeholder={'Ex: ⚠️ Metade do ' + (coupon || 'cupom') + ' já foi.\n🎟️ Use agora: INSERIR LINK'}
              className="!text-[12px]"
              style={{ fontFamily: '"JetBrains Mono", monospace' }}
            />
          </div>
        ))}
        <Button
          variant="ghost"
          size="sm"
          onClick={() => onChange([...messages, { percent: suggested, text: '' }])}
        >
          + aviso de cupom acabando
        </Button>
      </div>
    </div>
  );
}

function useSendflowReleases() {
  return useQuery({
    queryKey: ['sendflow', 'releases'],
    queryFn: () =>
      api.get<SendflowListResponse<SendflowReleaseOption>>('/api/sendflow/releases'),
  });
}

function useSendflowGroups(releaseId: string | null) {
  return useQuery({
    queryKey: ['sendflow', 'groups', releaseId],
    enabled: Boolean(releaseId),
    staleTime: 10 * 60_000,
    queryFn: () =>
      api.get<SendflowListResponse<SendflowGroupOption>>(
        `/api/sendflow/releases/${encodeURIComponent(releaseId!)}/groups`,
      ),
  });
}

function SendflowTargetsEditor({
  targets,
  removeDelayMinutes,
  onChangeTargets,
  onChangeRemoveDelay,
}: {
  targets: SendflowTarget[];
  removeDelayMinutes: number;
  onChangeTargets: (next: SendflowTarget[]) => void;
  onChangeRemoveDelay: (v: number) => void;
}) {
  const releasesQ = useSendflowReleases();
  const releases = releasesQ.data?.items ?? [];
  const noApiKey = releasesQ.data?.ok === false && releasesQ.data?.error === 'no_api_key';

  function updateTarget(i: number, next: SendflowTarget) {
    onChangeTargets(targets.map((t, idx) => (idx === i ? next : t)));
  }
  function removeTarget(i: number) {
    onChangeTargets(targets.filter((_, idx) => idx !== i));
  }
  function addTarget() {
    onChangeTargets([...targets, { releaseId: '', accountId: null, groupIds: [] }]);
  }

  return (
    <div className="block sm:col-span-2 rounded border border-border bg-dim px-4 py-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
          SendFlow · grupos (mensagem + remover comprador)
        </span>
      </div>

      {noApiKey && (
        <p className="mb-3 text-[10px] leading-relaxed text-accent-4">
          Chave da API do SendFlow não configurada — cadastre em{' '}
          <Link to="/settings" className="underline">
            Configurações
          </Link>{' '}
          pra escolher release e grupos numa lista. Enquanto isso, dá pra digitar os IDs na mão.
        </p>
      )}

      <div className="space-y-3">
        {targets.length === 0 && (
          <p className="rounded border border-dashed border-border bg-surface px-3 py-4 text-center text-[11px] text-muted-2">
            Nenhum release selecionado. Clique em <strong>“+ release do SendFlow”</strong> abaixo
            para escolher um release e seus grupos. Pode adicionar vários — os grupos de todos
            recebem a mensagem e o comprador é removido de todos.
          </p>
        )}
        {targets.map((t, i) => (
          <SendflowTargetRow
            key={i}
            index={i}
            target={t}
            releases={releases}
            releasesLoading={releasesQ.isLoading}
            releasesError={releasesQ.isError || releasesQ.data?.ok === false}
            onRefetchReleases={() => releasesQ.refetch()}
            noApiKey={noApiKey}
            onChange={(next) => updateTarget(i, next)}
            onRemove={() => removeTarget(i)}
          />
        ))}
      </div>

      <button
        type="button"
        onClick={addTarget}
        className="mt-3 rounded border border-accent/40 px-3 py-1.5 text-[11px] font-semibold text-accent hover:border-accent hover:bg-accent/10"
      >
        + release do SendFlow
      </button>

      <div className="mt-4 border-t border-border pt-3">
        <label className="block max-w-md">
          <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-2">
            Espaçamento entre mensagens (minutos)
          </span>
          <input
            type="number"
            min={0}
            step={1}
            defaultValue={removeDelayMinutes}
            key={`delay-${removeDelayMinutes}`}
            onBlur={(e) => {
              const v = Math.max(0, Math.floor(Number(e.target.value) || 0));
              if (v !== removeDelayMinutes) onChangeRemoveDelay(v);
            }}
            placeholder="0"
          />
          <span className="mt-1 block text-[10px] leading-relaxed text-muted-2">
            Quando várias compras caem juntas, não posta tudo de uma vez: envia a mensagem de um
            comprador, remove, <strong>espera {removeDelayMinutes || 0} min</strong> e vai pro
            próximo. <code>0</code> = processa todos assim que chegam.
          </span>
        </label>
      </div>

      <p className="mt-2 text-[10px] leading-relaxed text-muted-2">
        Ligue o worker <strong>SendFlow</strong> no evento (grade abaixo) — no evento, a mensagem é
        postada nos grupos de <strong>todos os releases</strong> acima e o comprador é removido de
        todos em seguida; o espaçamento acima drena rajadas de vendas uma a uma. Prefira selecionar
        os grupos na lista (o id certo é o GID <code>120363…</code>, não o doc id).
        {releasesQ.data?.stale && ' · lista em cache (rate limit da API)'}
      </p>
    </div>
  );
}

function SendflowTargetRow({
  index,
  target,
  releases,
  releasesLoading,
  releasesError,
  onRefetchReleases,
  noApiKey,
  onChange,
  onRemove,
}: {
  index: number;
  target: SendflowTarget;
  releases: SendflowReleaseOption[];
  releasesLoading: boolean;
  releasesError: boolean;
  onRefetchReleases: () => void;
  noApiKey: boolean;
  onChange: (next: SendflowTarget) => void;
  onRemove: () => void;
}) {
  const releaseId = target.releaseId || null;
  const groupIds = target.groupIds ?? [];
  const accountId = target.accountId;

  const groupsQ = useSendflowGroups(releaseId);
  const groups = groupsQ.data?.items ?? [];
  const selectedRelease = releases.find((r) => r.id === releaseId);
  const accountIds = selectedRelease?.accountIds ?? [];

  const [manual, setManual] = useState(false);
  const useManual = manual || noApiKey;

  function setRelease(v: string | null) {
    // Changing release invalidates the chosen groups/account.
    onChange({ releaseId: v ?? '', accountId: null, groupIds: [] });
  }
  function toggleGroup(gid: string) {
    onChange({
      ...target,
      groupIds: groupIds.includes(gid) ? groupIds.filter((g) => g !== gid) : [...groupIds, gid],
    });
  }
  function setGroupsManual(list: string[]) {
    onChange({ ...target, groupIds: list });
  }
  function setAccount(v: string | null) {
    onChange({ ...target, accountId: v });
  }

  return (
    <div className="rounded border border-border bg-surface px-3 py-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-2">
          release {index + 1}
        </span>
        <div className="flex items-center gap-3">
          {!noApiKey && (
            <button
              type="button"
              onClick={() => setManual((m) => !m)}
              className="text-[11px] text-muted-2 hover:text-accent"
            >
              {useManual ? '↺ usar lista da API' : '✎ digitar IDs manual'}
            </button>
          )}
          <button
            type="button"
            onClick={onRemove}
            className="text-[11px] text-accent-5 hover:underline"
          >
            ✕ remover
          </button>
        </div>
      </div>

      {useManual ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-2">
              Release ID
            </span>
            <input
              defaultValue={releaseId ?? ''}
              key={`rel-${releaseId ?? ''}`}
              onBlur={(e) => {
                const v = e.target.value.trim() || null;
                if (v !== releaseId) setRelease(v);
              }}
              placeholder="ID da campanha no SendFlow"
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-2">
              IDs dos grupos
            </span>
            <input
              defaultValue={groupIds.join(', ')}
              key={`grp-${groupIds.join(',')}`}
              onBlur={(e) => {
                const list = e.target.value
                  .split(/[\s,]+/)
                  .map((s) => s.trim())
                  .filter(Boolean);
                if (JSON.stringify(list) !== JSON.stringify(groupIds)) setGroupsManual(list);
              }}
              placeholder="GID do grupo, ex: 120363420152631339 (NÃO o doc id — vírgula)"
            />
          </label>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1.4fr]">
          <label className="block">
            <div className="flex items-end justify-between">
              <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-2">
                Release
              </span>
              <PickerStatus
                isLoading={releasesLoading}
                isError={releasesError}
                count={releases.length}
                onRefetch={onRefetchReleases}
              />
            </div>
            <select
              value={releaseId ?? ''}
              onChange={(e) => setRelease(e.target.value || null)}
              disabled={releasesLoading}
            >
              <option value="">— escolha a campanha —</option>
              {releases.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
              {releaseId && !releases.find((r) => r.id === releaseId) && (
                <option value={releaseId}>{releaseId} (fora da lista)</option>
              )}
            </select>
          </label>

          <div className="block">
            <div className="flex items-end justify-between">
              <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-2">
                Grupos ({groupIds.length} selecionado{groupIds.length === 1 ? '' : 's'})
              </span>
              {releaseId && (
                <PickerStatus
                  isLoading={groupsQ.isLoading}
                  isError={groupsQ.isError || groupsQ.data?.ok === false}
                  count={groups.length}
                  onRefetch={() => groupsQ.refetch()}
                />
              )}
            </div>
            {!releaseId ? (
              <p className="text-[10px] text-muted-2">Escolha uma release pra listar os grupos.</p>
            ) : groupsQ.data?.ok === false ? (
              <p className="text-[10px] leading-relaxed text-accent-4">
                {groupsQ.data.message ?? 'Falha ao carregar os grupos.'} Você pode{' '}
                <button
                  type="button"
                  onClick={() => setManual(true)}
                  className="underline hover:text-accent"
                >
                  digitar os GIDs na mão
                </button>{' '}
                enquanto isso.
              </p>
            ) : groups.length === 0 && !groupsQ.isLoading ? (
              <p className="text-[10px] text-muted-2">Nenhum grupo encontrado nesta release.</p>
            ) : (
              <div className="max-h-40 space-y-1 overflow-y-auto rounded border border-border bg-dim p-2">
                {groups.map((g) => (
                  <label
                    key={g.id}
                    className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-[11px] hover:bg-surface"
                  >
                    <input
                      type="checkbox"
                      checked={groupIds.includes(g.id)}
                      onChange={() => toggleGroup(g.id)}
                      className="h-3.5 w-3.5"
                    />
                    <span className="flex flex-1 flex-col truncate">
                      <span className="truncate text-text">{g.name}</span>
                      <span className="truncate text-[9px] text-muted-2">
                        id: {g.id}
                        {g.id.startsWith('120363') ? '' : ' ⚠ não é GID'}
                      </span>
                    </span>
                    {g.participantsAmount != null && (
                      <span className="text-muted-2">{g.participantsAmount}</span>
                    )}
                    {g.full && <span className="text-accent-4">cheio</span>}
                  </label>
                ))}
                {groupIds
                  .filter((gid) => !groups.find((g) => g.id === gid))
                  .map((gid) => (
                    <label
                      key={gid}
                      className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-[11px] hover:bg-surface"
                    >
                      <input
                        type="checkbox"
                        checked
                        onChange={() => toggleGroup(gid)}
                        className="h-3.5 w-3.5"
                      />
                      <span className="flex-1 truncate text-muted-2">{gid} (fora da lista)</span>
                    </label>
                  ))}
              </div>
            )}
          </div>
        </div>
      )}

      <label className="mt-3 block max-w-md">
        <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-2">
          Conta que envia as mensagens
        </span>
        {useManual || accountIds.length === 0 ? (
          <input
            defaultValue={accountId ?? ''}
            key={`acc-${accountId ?? ''}`}
            onBlur={(e) => {
              const v = e.target.value.trim() || null;
              if (v !== accountId) setAccount(v);
            }}
            placeholder="accountId da conta WhatsApp no SendFlow"
          />
        ) : (
          <select value={accountId ?? ''} onChange={(e) => setAccount(e.target.value || null)}>
            <option value="">— escolha a conta —</option>
            {accountIds.map((aid) => (
              <option key={aid} value={aid}>
                {aid}
              </option>
            ))}
            {accountId && !accountIds.includes(accountId) && (
              <option value={accountId}>{accountId} (fora da lista)</option>
            )}
          </select>
        )}
        <span className="mt-1 block text-[10px] leading-relaxed text-muted-2">
          Só é usada para <strong>enviar mensagens</strong> no evento. A remoção de grupo não
          precisa dela.
        </span>
      </label>
    </div>
  );
}
