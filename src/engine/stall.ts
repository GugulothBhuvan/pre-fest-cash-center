// Stall Diagnostic: classify a stalled deal into one of four root causes and prescribe the pivot.
// Recorded stall_reason wins. Otherwise a transparent heuristic runs and is labelled as such.
import { STALL } from '../config/thresholds';
import { daysBetween, isStalled, snapshot, ts, type OppSnap } from './engine';
import type { CleanDataset, StallCause } from './types';

export const CAUSE_LABEL: Record<StallCause, string> = {
  budget_freeze: 'Budget freeze',
  roi_skepticism: 'ROI skepticism',
  ghosting: 'Ghosting (7+ days)',
  procurement_net60: 'Procurement / Net-60',
};

// Playbooks from strategy v6 §5 (stall diagnostic) and Slide 3.
export const PIVOTS: Record<StallCause, { pivot: string; steps: string[]; task: string }> = {
  budget_freeze: {
    pivot: 'Split commitment: a ₹35–50k paid-at-booking slot now from discretionary budget, with first right of refusal on the larger package.',
    steps: [
      'Offer one W3 slot (turnkey stall or micro-event) at ₹35–50k; payment is the booking.',
      'Keep the original proposal open with first right of refusal once the budget cycle reopens.',
      'Benefits release on receipt, so the slot is pre-fest cash by construction.',
    ],
    task: 'Offer split commitment: paid-at-booking slot now',
  },
  roi_skepticism: {
    pivot: 'Proof first: the 2025 proof-of-delivery report and a verified-attendee floor with pro-rata credit, to justify the advance.',
    steps: [
      'Send the proof pack: 2,050 verified attendees, ₹976 of sponsor cash per verified attendee (2025).',
      'Add a verified-attendee floor with pro-rata credit if missed (the fest controls this, unlike installs).',
      'Re-propose with the 50% advance (E5): prime booth and 10% bonus inventory released on receipt.',
    ],
    task: 'Send proof pack + verified-attendee floor',
  },
  ghosting: {
    pivot: 'Multi-thread: move to the Brand Marketing Lead or a founder/alumni bridge; never a same-contact follow-up.',
    steps: [
      'Stop same-thread follow-ups (0 of 160 got a reply in 2025).',
      'Contact the Brand Marketing Lead (68 of 90 were never contacted in 2025) or ask a founder/alumni bridge for an intro.',
      'Open with a new, specific reason (slot availability or the proof report), not a reminder.',
    ],
    task: 'Multi-thread to Brand Marketing Lead / alumni bridge',
  },
  procurement_net60: {
    pivot: 'Milestone split: invoice 60% at T−6 against pre-fest deliverables so Net 30 clears before T.',
    steps: [
      'Tie 60% of the fee to pre-fest deliverables: title announcement, reel drop, hackathon launch.',
      'Raise that milestone invoice at T−6 so it clears Net 30 before the fest.',
      'Leave the 40% balance on standard terms; count it as post-fest cash.',
    ],
    task: 'Propose 60% milestone invoice at T−6',
  },
};

export interface Diagnosis {
  opportunity_id: string;
  brand_id: string;
  brand_name: string;
  stage: string;
  days_in_stage: number;
  proposed_value_inr: number;
  owner_name: string;
  stalled: boolean;
  stall_rule: string;
  cause: StallCause;
  cause_label: string;
  basis: 'recorded' | 'heuristic';
  evidence: string[];
  pivot: string;
  steps: string[];
  suggested_task: { title: string; owner: string; deadline_days: number };
  bml_contact: { contact_id: string; contact_name: string; touched: boolean } | null;
  cite: string[];
}

export function stallRule(o: OppSnap): string {
  if (!o.open) return `closed (${o.stage})`;
  if (o.stage === 'negotiating' && o.days_in_stage > STALL.negotiatingDays) return `negotiating ${o.days_in_stage} d > ${STALL.negotiatingDays} d`;
  if (o.days_in_stage > STALL.noMoveDays) return `no stage move for ${o.days_in_stage} d > ${STALL.noMoveDays} d`;
  return `moving (${o.days_in_stage} d in ${o.stage})`;
}

export function diagnose(ds: CleanDataset, asOf: string, oppId: string): Diagnosis | null {
  const s = snapshot(ds, asOf);
  const o = s.oppById.get(oppId);
  if (!o) return null;
  const evidence: string[] = [];
  const cite = new Set<string>([o.opportunity_id, o.brand_id, o.history_id]);
  const brandEvents = s.interactions.filter((i) => i.brand_id === o.brand_id).sort((a, b) => ts(a.occurred_at) - ts(b.occurred_at));
  const responses = brandEvents.filter(
    (i) => i.event_type === 'replied' || i.event_type === 'meeting_held' || i.event_type === 'introduction_received' || i.event_type === 'web_inbound' || i.outcome === 'positive',
  );
  const lastResp = responses[responses.length - 1];
  const lastOut = [...brandEvents].reverse().find((i) => i.event_type === 'outreach_sent');
  const contacts = ds.tables.contacts.filter((c) => c.brand_id === o.brand_id);
  const bml = contacts.find((c) => /brand marketing lead/i.test(c.job_title));
  const bmlTouched = bml ? brandEvents.some((i) => i.contact_id === bml.contact_id) : false;
  const pay = ds.payments_recorded ? s.payments.get(o.opportunity_id) : undefined;

  let cause: StallCause;
  let basis: Diagnosis['basis'] = 'heuristic';
  const recorded = ds.stall_reasons[o.opportunity_id];
  if (recorded) {
    cause = recorded;
    basis = 'recorded';
    evidence.push(`stall_reason recorded on the deal: ${CAUSE_LABEL[recorded]}`);
  } else {
    const respAgo = lastResp ? daysBetween(ts(lastResp.occurred_at), s.cut) : null;
    const outAfterResp = lastOut && (!lastResp || ts(lastOut.occurred_at) > ts(lastResp.occurred_at));
    const netDays = pay?.invoice_date && pay?.due_date ? daysBetween(ts(pay.invoice_date), ts(pay.due_date)) : null;
    if (brandEvents.length && (respAgo === null || respAgo >= STALL.ghostingDays) && outAfterResp && o.max_stage_rank <= 3) {
      cause = 'ghosting';
      evidence.push(
        `H1 ghosting: last brand-side response ${respAgo === null ? 'never' : `${respAgo} d ago`} (≥${STALL.ghostingDays} d) and our last outreach came after it`,
      );
      if (lastResp) cite.add(lastResp.interaction_id);
      if (lastOut) cite.add(lastOut.interaction_id);
    } else if ((netDays !== null && netDays >= STALL.procurementNetDays) || (o.stage === 'negotiating' && o.proposed_value_inr >= STALL.procurementValueInr)) {
      cause = 'procurement_net60';
      evidence.push(
        netDays !== null
          ? `H2 procurement: invoice-to-due ${netDays} d (≥${STALL.procurementNetDays} d terms)`
          : `H2 procurement: negotiating at ₹${o.proposed_value_inr.toLocaleString('en-IN')} ≥ ₹${STALL.procurementValueInr.toLocaleString('en-IN')} (large tickets route through procurement)`,
      );
    } else if (!o.warm && o.max_stage_rank >= 2) {
      cause = 'roi_skepticism';
      evidence.push(`H3 ROI skepticism: cold origin (${o.originating_campaign_name}, ${o.origin_channel}) reached proposal without a warm proof path`);
    } else {
      cause = 'budget_freeze';
      evidence.push('H4 budget freeze: no ghosting, procurement or cold-proof signal; default cause when the brand is responsive but not moving');
    }
    evidence.push('Heuristic classification: not a recorded field. Set stall_reason on the deal to override.');
  }
  if (lastResp) evidence.push(`Last brand response: ${lastResp.event_type} on ${lastResp.occurred_at.slice(0, 10)} (${lastResp.interaction_id})`);
  if (bml) evidence.push(`Brand Marketing Lead on file: ${bml.contact_name} (${bml.contact_id}), ${bmlTouched ? 'already contacted' : 'never contacted'}`);
  const p = PIVOTS[cause];
  return {
    opportunity_id: o.opportunity_id,
    brand_id: o.brand_id,
    brand_name: o.brand_name,
    stage: o.stage,
    days_in_stage: o.days_in_stage,
    proposed_value_inr: o.proposed_value_inr,
    owner_name: o.owner_name,
    stalled: isStalled(o),
    stall_rule: stallRule(o),
    cause,
    cause_label: CAUSE_LABEL[cause],
    basis,
    evidence,
    pivot: p.pivot,
    steps: p.steps,
    suggested_task: { title: `${p.task} — ${o.brand_name} (${o.opportunity_id})`, owner: o.owner_name, deadline_days: cause === 'ghosting' ? 2 : 3 },
    bml_contact: bml ? { contact_id: bml.contact_id, contact_name: bml.contact_name, touched: bmlTouched } : null,
    cite: [...cite],
  };
}
