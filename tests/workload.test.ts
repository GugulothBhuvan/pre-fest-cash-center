// Team workload tool, the new not-in-data fields, and rows added in the app (new lead, logged activity).
import { describe, expect, it } from 'vitest';
import raw2026 from '../src/data/bengaluru2026.json';
import { clean, defaultAsOf, snapshot } from '../src/engine/engine';
import { signalReadings } from '../src/engine/alerts';
import type { RawDataset } from '../src/engine/types';
import { routeOffline } from '../src/copilot/offline';
import { TOOLS } from '../src/copilot/tools';
import { TOOL_DECLARATIONS } from '../api/chat';

const RAW = raw2026 as unknown as RawDataset;
const D26 = clean(RAW);
const asOf = defaultAsOf(RAW);

describe('team workload', () => {
  it('reports every owner and agrees with the snapshot', () => {
    const r = TOOLS.team_workload({}, { ds: D26, asOf, tasks: [], me: '' });
    const d = r.data as { people: Array<{ owner: string; open_deals: number }>; most_room: string | null };
    const snap = snapshot(D26, asOf);
    const open = snap.opps.filter((o) => o.open).length;
    expect(d.people.reduce((t, p) => t + p.open_deals, 0)).toBe(open);
    expect(d.most_room).not.toBeNull();
    expect(TOOL_DECLARATIONS.some((t) => t.name === 'team_workload')).toBe(true);
  });
  it('routes workload questions offline', () => {
    const a = routeOffline('Who is overloaded on the team?', { ds: D26, asOf, tasks: [] }, {});
    expect(a.calls.map((c) => c.name)).toContain('team_workload');
  });
  it('refuses footfall and competitor questions instead of guessing', () => {
    for (const q of ['What was the footfall at the sponsor stalls?', 'Which competitor fests do they sponsor?']) {
      const a = routeOffline(q, { ds: D26, asOf, tasks: [] }, {});
      expect(a.calls.map((c) => c.name)).toContain('not_in_data');
    }
  });
});

describe('rows added in the app', () => {
  it('a new E2 lead counts towards the warm-leads signal', () => {
    const before = signalReadings(D26, asOf).find((r) => r.rule.id === 'warm_leads')!.value;
    const camp = RAW.tables.campaigns.find((c) => c.campaign_name.startsWith('E2'))!;
    const at = `${asOf}T17:00:00+05:30`;
    const added: RawDataset = {
      ...RAW,
      tables: {
        ...RAW.tables,
        brands: [...RAW.tables.brands, { brand_id: 'BN-T1', brand_name: 'Test Brand', industry: 'Media', owner_name: 'Nisha Rao', owner_id: 'T05', created_at: at, pool: 'added', engine: 'E2' }],
        interactions: [
          ...RAW.tables.interactions,
          { interaction_id: 'ACT-T1', attempt_id: 'ACT-T1', origin_interaction_id: null, brand_id: 'BN-T1', brand_name: 'Test Brand', contact_id: 'CN-T1', contact_name: 'A', campaign_name: camp.campaign_name, channel: camp.channel, event_type: 'introduction_received', outcome: 'introduced', summary: 'test', occurred_at: at, sponsor_campaign_id: camp.sponsor_campaign_id, owner_id: 'T05' },
        ],
      },
    };
    const after = signalReadings(clean(added), asOf).find((r) => r.rule.id === 'warm_leads')!.value;
    expect(after).toBeCloseTo(before + 1 / 3, 5);
  });
});
