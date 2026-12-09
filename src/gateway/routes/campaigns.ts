import type { FastifyInstance } from 'fastify';
import * as campaignsDb from '../../db/campaigns.js';
import * as milestonesDb from '../../db/campaign-milestones.js';
import { fireMilestone } from '../../workers/campaign-milestones.js';
import { fireBroadcastNow } from '../../workers/broadcast-scheduler.js';
import { FatalError } from '../../integrations/_shared/errors.js';
import type { EventId, WorkerId } from '../../types/job.js';

export async function registerCampaignsRoutes(app: FastifyInstance): Promise<void> {
  app.get<{ Querystring: { q?: string; active?: string } }>(
    '/api/campaigns',
    { preHandler: app.requireAuth },
    async (req) => {
      const { q, active } = req.query;
      const list = await campaignsDb.list({
        query: q,
        active: active === undefined ? undefined : active === 'true',
      });
      return { ok: true, campaigns: list };
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/campaigns/:id',
    { preHandler: app.requireAuth },
    async (req, reply) => {
      const c = await campaignsDb.findById(req.params.id);
      if (!c) return reply.code(404).send({ ok: false, error: 'not_found' });
      return { ok: true, campaign: c };
    },
  );

  app.post<{ Body: Partial<campaignsDb.CampaignCreateInput> }>(
    '/api/campaigns',
    { preHandler: app.requireAuth },
    async (req, reply) => {
      const body = req.body ?? {};
      if (!body.name || !body.campaign_token) {
        return reply.code(400).send({ ok: false, error: 'missing_fields' });
      }
      if (!/^[a-z0-9-]+$/.test(body.campaign_token)) {
        return reply.code(400).send({ ok: false, error: 'invalid_token_format' });
      }
      try {
        const c = await campaignsDb.create(body as campaignsDb.CampaignCreateInput);
        return reply.code(201).send({ ok: true, campaign: c });
      } catch (err) {
        if (String(err).includes('duplicate key')) {
          return reply.code(409).send({ ok: false, error: 'token_taken' });
        }
        throw err;
      }
    },
  );

  app.patch<{ Params: { id: string }; Body: campaignsDb.CampaignUpdateInput }>(
    '/api/campaigns/:id',
    { preHandler: app.requireAuth },
    async (req, reply) => {
      const c = await campaignsDb.update(req.params.id, req.body ?? {});
      if (!c) return reply.code(404).send({ ok: false, error: 'not_found' });
      return { ok: true, campaign: c };
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/campaigns/:id/toggle-active',
    { preHandler: app.requireAuth },
    async (req, reply) => {
      const current = await campaignsDb.findById(req.params.id);
      if (!current) return reply.code(404).send({ ok: false, error: 'not_found' });
      const updated = await campaignsDb.setActive(req.params.id, !current.active);
      return { ok: true, campaign: updated };
    },
  );

  // Fire one broadcast right now (panel "Enviar agora"), bypassing the schedule.
  app.post<{ Params: { id: string; broadcastId: string } }>(
    '/api/campaigns/:id/broadcasts/:broadcastId/test',
    { preHandler: app.requireAuth },
    async (req, reply) => {
      const c = await campaignsDb.findById(req.params.id);
      if (!c) return reply.code(404).send({ ok: false, error: 'not_found' });
      const broadcast = (c.sendflow_broadcasts ?? []).find((b) => b.id === req.params.broadcastId);
      if (!broadcast) return reply.code(404).send({ ok: false, error: 'broadcast_not_found' });
      try {
        const result = await fireBroadcastNow(c, broadcast);
        return { ok: true, result };
      } catch (err) {
        app.log.error({ err, campaign: c.id, broadcast: broadcast.id }, 'broadcast_test_failed');
        const code = err instanceof FatalError ? err.code : 'error';
        const message = err instanceof Error ? err.message : String(err);
        return reply.code(200).send({ ok: false, error: code, message });
      }
    },
  );

  app.put<{
    Params: { id: string; event: EventId };
    Body: { workers: WorkerId[] };
  }>(
    '/api/campaigns/:id/workers/:event',
    { preHandler: app.requireAuth },
    async (req, reply) => {
      const c = await campaignsDb.setEnabledWorkers(req.params.id, req.params.event, req.body.workers ?? []);
      if (!c) return reply.code(404).send({ ok: false, error: 'not_found' });
      return { ok: true, campaign: c };
    },
  );

  // Sale-milestone runtime counter: read current state.
  app.get<{ Params: { id: string } }>(
    '/api/campaigns/:id/milestone-state',
    { preHandler: app.requireAuth },
    async (req) => {
      return { ok: true, state: await milestonesDb.get(req.params.id) };
    },
  );

  // Seed the sale-milestone counter — used to initialize a campaign that
  // already has sales before milestones were turned on, so only FUTURE
  // crossings fire. When `fired` is omitted, every milestone whose target count
  // is <= `count` is marked as already fired.
  app.post<{ Params: { id: string }; Body: { count: number; fired?: string[] } }>(
    '/api/campaigns/:id/milestone-state',
    { preHandler: app.requireAuth },
    async (req, reply) => {
      const count = Number(req.body?.count);
      if (!Number.isInteger(count) || count < 0) {
        return reply.code(400).send({ ok: false, error: 'invalid_count' });
      }
      const campaign = await campaignsDb.findById(req.params.id);
      if (!campaign) return reply.code(404).send({ ok: false, error: 'not_found' });
      const fired =
        req.body.fired ??
        (campaign.sales_milestones ?? []).filter((m) => m.count <= count).map((m) => String(m.count));
      const state = await milestonesDb.seed(req.params.id, count, fired);
      return { ok: true, state };
    },
  );

  // Manually (re)post a milestone's copy to the campaign groups now — does NOT
  // touch the fired state. Used to resend a milestone whose original post failed.
  app.post<{ Params: { id: string; count: string } }>(
    '/api/campaigns/:id/milestones/:count/fire',
    { preHandler: app.requireAuth },
    async (req, reply) => {
      const campaign = await campaignsDb.findById(req.params.id);
      if (!campaign) return reply.code(404).send({ ok: false, error: 'not_found' });
      const res = await fireMilestone(campaign, Number(req.params.count));
      if ('error' in res) return reply.code(404).send({ ok: false, error: 'milestone_not_found' });
      return { ok: true, result: res };
    },
  );
}
