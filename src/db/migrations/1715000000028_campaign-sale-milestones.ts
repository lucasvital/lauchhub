import type { MigrationBuilder, ColumnDefinitions } from 'node-pg-migrate';

export const shorthands: ColumnDefinitions | undefined = undefined;

/**
 * Per-campaign sale milestones: post a message to the campaign's SendFlow
 * groups when the cumulative count of approved purchases reaches a configured
 * number (coupon-independent — unlike the coupon ladder). Used for limited-run
 * offers, e.g. "45 presentes": fire copy at the 12th, 23rd, ... 45th sale.
 *
 * - campaigns.sales_milestones: config — [{ count, text, label? }, ...].
 * - campaign_milestone_state: runtime counter + which counts already fired, so
 *   each milestone posts exactly once even under concurrent webhooks.
 */
export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.addColumns('campaigns', {
    sales_milestones: { type: 'jsonb', notNull: true, default: '[]' },
  });

  pgm.createTable('campaign_milestone_state', {
    campaign_id: {
      type: 'uuid',
      primaryKey: true,
      references: 'campaigns',
      onDelete: 'CASCADE',
    },
    count: { type: 'integer', notNull: true, default: 0 },
    fired: { type: 'jsonb', notNull: true, default: '{}' },
    updated_at: { type: 'timestamptz', default: pgm.func('now()') },
  });
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.dropTable('campaign_milestone_state');
  pgm.dropColumns('campaigns', ['sales_milestones']);
}
