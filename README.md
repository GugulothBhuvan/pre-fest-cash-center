# Pre-Fest Cash Center

A working dashboard and AI copilot for **RISA Labs Growth APM assignment, Challenge B: maximise sponsorship cash collected *before* a college festival**.
Candidate: Bhuvan Raj Guguloth (22ME31013).

It answers one question: *how much sponsor cash will be in the bank before the fest, and what should the team do this week to raise it?*

- **Two datasets, one-click toggle.** `CampusFest 2025` is the fictional source data (`Sponsor Dataset.xlsx`). `Bengaluru Fest 2026 — Live Campaign` is **SYNTHETIC plan data**, generated from an editable spec and labelled as synthetic everywhere in the UI.
- **Value is not cash.** The app keeps confirmed value, confirmed cash, in-kind, invoiced and banked separate. Banked counts only receipts with a bank reference (UTR). 2025 has no payment fields, so they show as *not recorded* and are never estimated.
- **The copilot does not do arithmetic.** It answers through deterministic tools over the live, edited state, and every number cites row ids (e.g. `O012`, `B034`).

![Overview](docs/screenshots/1280-bengaluru2026-overview.png)

**Live app:** https://pre-fest-cash-center.vercel.app · **Strategy and calculations:** `Bengaluru_Fest_2026_Growth_APM_Strategy_v7.md` (submitted alongside the deck)

## Research and sources

| Claim | Source | Evidence tag |
|---|---|---|
| Bengaluru is the strongest sponsor market: $4.5B+ raised across ~300 deals, vs Delhi NCR $2.2B (224) and Mumbai ~$2B (~146) | Inc42, 2025 city funding data | DATA (public) |
| 2025 funnel, channels, deal values and stall ages | `Sponsor Dataset.xlsx` (the brief's CampusFest 2025 data), reproduced by `tests/engine.test.ts` | DATA |
| Under 25% of sponsor money arrives before the fest on normal terms | Organiser interviews | PRIMARY |
| Buyer personas (returning sponsor, funded startup / D2C, warm / referred brand, local business) | Built from 2025 data and interviews; illustrative | PRIMARY + ASSUMPTION |
| 2026 accounts, deals and payments | Generated from `src/data/plan2026.config.json` | SYNTHETIC |

The city choice matters less than it looks: about 58% of the Plan uplift does not depend on the city.

## Assumptions

Every number in the UI and every copilot answer carries one of these tags: **DATA** (computed from records), **PRIMARY** (from interviews), **ASSUMPTION** (a modelling input) or **SYNTHETIC** (the 2026 illustrative dataset).

| Input | Value | Tag | Where it lives |
|---|---|---|---|
| Pre-fest share of cash, normal terms | 25% | PRIMARY | `PROJECTION.prefestShareNormal` |
| Pre-fest share with a 50% advance | 75% (0.5 + 0.5 × 0.5) | DERIVED | `PROJECTION.prefestShareAdvance` |
| Invoices due before the fest that clear on time | 60% | ASSUMPTION | `PROJECTION.collectDueBeforeFest` |
| Open new-deal realisation (W2) | 26.25% (0.35 × 0.75) | ASSUMPTION | `PROJECTION.openRealisation` |
| Warm win rate | 51.8% (54.5% observed, less a 5% penalty for asking an advance) | DATA-based | `PROJECTION.winRateWarm` |
| Cold win rate | 0% (0 of 33 in 2025) | DATA | `PROJECTION.winRateCold` |
| E3 intent meeting → cash deal | 10% | ASSUMPTION | `PROJECTION.winRateIntent` |
| E4 slots sold and paid at booking | 30% | ASSUMPTION | `PROJECTION.slotFill` |
| Budget to cover | ₹30L (sponsors 47%, vendor credit 33%, fees 14%, fest-day 6%) | ASSUMPTION | strategy doc |

79% of the Plan uplift rests on assumptions. With every input at its low value, banked before the fest falls to ₹5.00–5.34L, which is roughly do-nothing. The copilot's `what_if` tool lets you change the advance accept rate, slot fill, warm win rate and pre-fest share and see the effect without saving anything.

## Calculations

The full model is in the strategy doc (`Bengaluru_Fest_2026_Growth_APM_Strategy_v7.md`). The app reproduces the parts it needs, all in `src/config/thresholds.ts` and `src/engine/cash.ts`:

| Item | Value |
|---|---|
| Do-nothing banked before the fest | ₹5.00L |
| Commit | ₹5.50L |
| **Plan** | **₹15.88L** banked (₹34.77L signed, 46% before the fest) |
| Stretch | ₹28.46L |
| Plan line at T−5 | ₹9.26L (Scale above ₹10.19L · Hold · Change ₹5.56–8.34L · Stop at or below ₹5.56L) |
| Spend | ₹1.02L, 10.7× incremental cash per rupee |
| Capacity used at Plan | closers 69%, associates 48% |
| App demo (2026, as of 7 Mar) | ₹7.60L banked → **Change**; 6 stalled deals hold ₹5.00L |

Cash-line bands are ±10% (Hold) and −40% to −10% (Change). Bet bands are +20% (Scale), −15% to −50% (Change) and −50% or worse (Stop).

## Prioritisation: CASH-RICE

The bets are ranked by **pre-fest cash per hour of team effort**, a cash-first variant of RICE (reach × impact × confidence ÷ effort, where impact is cash banked *before* the fest, not signed value). Example: a ₹2L corporate deal at a 25% pre-fest share gives ₹50k for about 6 closer-hours; a ₹50k slot paid at booking gives ₹50k for about 1.5 associate-hours, so slots go first.

| Bet | Plan uplift | Serves |
|---|---|---|
| E4 Paid-at-booking slots | +₹4.50L | Local business |
| E1 Renewals | +₹2.95L | Returning sponsor |
| E2 Warm introductions | +₹2.27L | Warm / referred brand, funded startup |
| E5 Advance terms (perk or 60% milestone split) | +₹1.06L | Returning sponsor, funded startup, warm brand |
| E3 Intent-triggered pilot | +₹0.10L | Funded startup / D2C |

Each bet fixes a named root cause (RC1–RC5) from the 2025 audit and has a leading signal with Scale/Hold/Change/Stop bands, read in its decision week. The Alerts view and the copilot's `get_signals` tool show those signals live.

## Sign-in and roles

The app signs people in with Supabase Auth and shows each role a different app:

| Role | Label in the app | Sees | Can do |
|---|---|---|---|
| `head` | Head of Spons | Whole team: Home, Team, Pipeline, Tasks, Alerts, plus Overview, Cash curve and What works | Switch dataset and as-of date, upload, reset, edit deals, reassign stuck deals on the Team page |
| `core_member` | Core | Their own to-dos plus team numbers and the analyst pages | Edit their deals, log activity, add leads |
| `associate` | Coordinator | My day, their own deals and tasks | Log activity and add leads for themselves; cannot edit deal stages or values |

Demo accounts (shared, demo data only): `head@demo.test`, `core@demo.test`, `associate@demo.test`, password `demo1234`. The login screen has one-click buttons for each.

**New lead** and **Log activity** (Home, My day, Pipeline, Team and the copilot panel) add rows to the dataset overlay: a new lead creates a brand, contact, deal at Prospecting and a first touch; a logged activity adds an interaction and can move the deal forward. Both feed the funnel, the bet signals (for example, a new E2 lead counts towards warm leads per week) and the copilot straight away.

## Setup

```bash
npm install
npm run dev          # http://localhost:5173 (also serves /api/chat locally)
npm test             # vitest: engine parity, copilot transcript, API, synthetic data
npm run build        # tsc + vite build → dist/
npm run preview      # serve dist/ on :4173
```

Node 18+ (tested on Node 22). Regenerate data only when the inputs change:

```bash
npm run data         # xlsx → src/data/campusfest2025.json, then plan config → src/data/bengaluru2026.json
npm run data:plan    # only the synthetic 2026 dataset (after editing src/data/plan2026.config.json)
SPONSOR_XLSX="/path/to/Sponsor Dataset.xlsx" npm run data
```

On Windows PowerShell: `$env:SPONSOR_XLSX="C:\path\to\Sponsor Dataset.xlsx"; npm run data`. Without it, the script looks for `Sponsor Dataset.xlsx` in the project folder.

The generated JSON is committed, so builds (including Vercel) do not need the workbook.

## Environment variables

Server-side only. Never prefix them with `VITE_`, because that would ship them to the browser.

| Variable | Default | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | none | Enables AI mode. Without it, the copilot runs in **offline mode**. |
| `GEMINI_MODEL` | `gemini-3.5-flash` | Any Gemini model that supports function calling. |
| `GEMINI_FALLBACK_MODEL` | `gemini-3.1-flash-lite` | Tried after the main model fails twice or times out (14 s). |

For local AI mode, copy `.env.example` to `.env` and set `GEMINI_API_KEY`. `npm run dev` loads the `GEMINI_*` values from `.env` into the `/api/chat` route (the Vite dev server mounts `api/chat.ts`). `.env` is git-ignored; never commit it. Restart `npm run dev` after changing it.

## Deploy to Vercel

```bash
npm i -g vercel
vercel login
cd growth-center-app
vercel link                                   # create or link the project
vercel env add GEMINI_API_KEY production      # paste the key when prompted
vercel env add GEMINI_MODEL production        # optional; e.g. gemini-3.5-flash
vercel --prod
```

Dashboard route: import the repo, set **Root Directory** to `growth-center-app`, keep the Vite preset (build `npm run build`, output `dist`), and add the two variables under *Settings → Environment Variables*. `vercel.json` already declares the framework, output and the `api/chat.ts` function. To check a deployment, open `/api/chat`. It returns `{"configured":true,"model":"…"}` and never returns the key.

## Architecture

```
Sponsor Dataset.xlsx ──scripts/convert-xlsx.ts──▶ src/data/campusfest2025.json ─┐
src/data/plan2026.config.json ──scripts/generate-plan2026.ts──▶ bengaluru2026.json ─┤
CSV/XLSX upload (browser, validated by src/data/convert.ts) ───────────────────────┤
                                                                                   ▼
                     src/engine (pure TS)  clean → applyEdits → snapshot(as_of) → metrics
                        │                                           ▲
            React views (Overview, Cash curve,          localStorage per dataset:
            Channels, Deals, Tasks, Alerts, Drawer)     edits, tasks, as-of, upload
                        │
            Copilot ─ offline: src/copilot/offline.ts (intent router) ─┐
                    └ online: browser ⇄ api/chat.ts ⇄ Gemini           ├─▶ src/copilot/tools.ts (run in the browser)
```

- **`src/engine/engine.ts`**: TypeScript port of `engine/sponsor_engine.py`. It covers cleaning, snapshots, the funnel, channels, the pipeline, stale deals and cash position.
- **`src/engine/cash.ts`**: the weekly cash curve against the master line, and the pre-fest banked projection.
- **`src/engine/stall.ts`**: the stall classifier and the pivot playbooks.
- **`src/engine/alerts.ts`**: Scale, Hold, Change and Stop badges.
- **`src/config/thresholds.ts`**: every band, rule and projection factor, in one file. It is aligned to strategy v6 (`outputs/model_results_v6.json`, `slides_content_v6.json`): Commit ₹5.5L / Plan ₹15.88L / Stretch ₹28.46L banked, the v6 Plan master cash line, and the six Slide 3 signals with their Scale/Hold/Change/Stop bands.
- **`api/chat.ts`**: a Vercel serverless function that holds the key and the tool schemas, validates the request (role and tool allowlist, size caps) and relays one Gemini turn. The browser runs the requested tools on its live state and returns `functionResponse` parts, for up to 6 steps.

## Engine rules

1. **Exact-duplicate removal with audit.** Identical rows are dropped and their ids recorded; a repeated id with a different payload is a hard error. On 2025 this drops 6 rows: `SI00001, SI00019, SI00110, BQ0003, OH00001, OH00015`.
2. **As-of = end of the selected day in IST** (`23:59:59.999+05:30`). A deal confirmed at 12:00 is visible that day and not the day before.
3. **Full-state histories.** The engine takes the latest version ≤ cutoff per opportunity or brand and never sums versions. Nothing after the cutoff is visible, so there is no future leakage. This is tested at 15 Feb, 15 Mar and 20 Apr.
4. **Target version in force** = the latest `effective_at` ≤ cutoff. In 2025 that is 20 confirmed until 14 Mar and 28 from 15 Mar.
5. **Brand funnel:** contacted (root touch) → engaged (positive reply, intro or inbound) → met (`meeting_held`) → qualified (latest qualification) → proposal (any opportunity reached `proposal_sent`+) → confirmed. Brands, contacts, attempts and opportunities are separate populations.
6. **Channels:** opportunities are attributed by originating campaign. *Warm* means an `introduction`, `web_inbound` or `renewal` channel.
7. **Stalled deal:** open, and either more than 10 days in negotiating or more than 14 days without a stage move. Days are counted from the version that entered the current stage.
8. **Money:** confirmed value ⊇ confirmed cash (excludes in-kind) ⊇ invoiced ⊇ banked (receipt date ≤ cutoff **and** UTR recorded).
9. **Edits** are stored as dated overlays. A stage, value or owner edit appends a history version effective at the as-of date (end of day), so earlier snapshots are unchanged and every metric and chart recomputes immediately.

Parity with the Python reference (`tests/engine.test.ts`):

| Check | Result |
|---|---|
| Exact duplicates dropped | 6 |
| Confirmed deals | 24 |
| Confirmed value | ₹22.4L |
| Confirmed cash | ₹20.0L |
| Open pipeline | 26 deals, ₹14.4L |
| Confirmed goal | 20 on 14 Mar, 28 on 15 Mar |
| Warm vs cold confirmed | 24/25 warm, 0/33 cold |
| Brand funnel | 180 → 79 → 60 → 60 → 45 → 24 |
| SC01–SC06 campaign rows | match |
| Stale deals at fest day | median 42.5 d, max 80 d |
| No-leakage checks | pass |

## Stall Diagnostic & Mitigation

The drawer opens from any deal id. A recorded `stall_reason` decides the cause. Without one, a **heuristic** runs and its labels and evidence are shown:

| Order | Cause | Heuristic signal | Prescribed pivot |
|---|---|---|---|
| H1 | Ghosting (7+ days) | Last brand-side response ≥7 days ago and our outreach came after it | Multi-thread to the Brand Marketing Lead or a warm bridge intro |
| H2 | Procurement / Net-60 | Invoice-to-due ≥45 days, or negotiating at ≥₹1L | Pre-fest deliverable milestone invoicing |
| H3 | ROI skepticism | Cold origin reached proposal without a warm proof path | Proof first (2025 proof pack) plus KPI-milestone payment |
| H4 | Budget freeze | Default | Split commitment: ₹50k slot paid at booking |

**Create task** saves the pivot with an owner, a deadline and the linked deal.

## Copilot tools

| Tool | Returns |
|---|---|
| `get_funnel(as_of, by?)` | Brand funnel, target version in force, confirmed value, cash and in-kind |
| `get_channel_performance(as_of, origin?)` | Per-campaign table and warm vs cold totals |
| `get_pipeline(filter)` | Deals by stage, owner, origin, campaign, minimum value, stale-only or window |
| `list_stalled_deals(as_of)` | Stalled deals and the rule each one hit |
| `diagnose_stall_and_prescribe_pivot(deal_id)` | Cause (recorded or heuristic), evidence, pivot and suggested task |
| `get_cash_projection(as_of)` | Value → cash → invoiced → banked, band against the master line, and projection components |
| `get_signals(as_of)` | The six v6 leading signals, each with its reading, band and action |
| `lookup_brand(name, as_of)` | The brand and its deals, or `not_found` with "did you mean" suggestions. The copilot never invents a brand. |
| `get_timeline(as_of)` | Days and weeks to the fest, and the T−N label |
| `what_if(changes, assumptions, collect_inr?, by_date?)` | Before, after and delta. Never saved. `collect_inr` + `by_date` ("collect ₹2L by T−4") give the band at that date, where the money comes from (unverified receipts first, then invoices due), and the projection uplift. Assumptions include pre-fest share, advance accept rate, slot fill and warm win rate. |
| `create_task(...)` | A **proposal** only. The UI shows Confirm / Cancel. |
| `team_workload(as_of)` | Per person: open deals and value, confirmed value, stuck deals and open tasks; who is overloaded and who has the most room |
| `not_in_data(field)` | A refusal that lists what is and is not recorded (payments in 2025, city, CAC, spend, revenue, tier, NPS, stall footfall, competitor fests, student demographics, weather) |

- **Offline mode** has no key. A deterministic intent router (`src/copilot/offline.ts`) calls the same tools. It remembers the topic, last tool, arguments, deal and recommendation, so the spec workflow works end to end: "We're behind on cash: what now?" → "why?" → "what should we do?" → "create a task for that". Every answer leads with the conclusion and ends with an `Evidence:` line.
- **AI mode:** Gemini uses function calling with temperature 0.1 under a system prompt that requires tool-only numbers, citations, `lookup_brand` before naming a brand, and `not_in_data` for anything not recorded. Calls retry once, then use the fallback model. If AI still fails, the app answers that question offline and says so.
- The conversation is saved per dataset in the browser, and Overview / Alerts buttons can send a question straight to the copilot.

Transcripts:
- Offline router, with assertions: [`docs/copilot_test_transcript.md`](docs/copilot_test_transcript.md), regenerated by `npm test`.
- Real Gemini (`gemini-3.5-flash`) on the spec's workflow and test questions: [`docs/copilot_gemini_transcript.md`](docs/copilot_gemini_transcript.md).

## Data limitations

- **2025 (source, fictional):** there are no invoices, receipts, UTRs, advance %, spend, CAC, city, tier or company size. The banked projection for 2025 is an *estimate*: the PRIMARY 25% pre-fest share applied to confirmed cash, giving ₹5.0L. Time-to-sign has almost no spread, which is a synthetic artefact. The warm/cold split is unusually clean, so read it as strong evidence, not certainty.
- **2026 (SYNTHETIC, v6):** every account, deal and payment is an illustrative mid-campaign scenario in `src/data/plan2026.config.json`: 113 accounts and 48 deals tagged E1–E4, with E5 advance terms on proposals and windows W1/W2/W3. Data runs through 2026-03-07 (T−5) and the fest is 2026-04-11. Goals are 45 deals and ₹15.88L banked. At the default as-of the signals show 3 Hold and 3 Change. Renewal brands reuse the fictional 2025 labels. The strategy numbers are to be finalised. Edit the config and run `npm run data:plan`; the generator validates dates, stages, windows and receipt rules.
- **Projection factors** (see *Assumptions* above) are tagged DATA, PRIMARY or ASSUMPTION in the UI and live in `src/config/thresholds.ts`. Pre-fest share is an assumption because there is no real payment data.
- **Uploads** are parsed in the browser with SheetJS 0.18.5, the npm build (the CDN build was not reachable here). Treat untrusted workbooks with care.
- **Storage:** Supabase holds only sign-in and the `profiles` table (name, owner name, role). Deal edits, tasks, new leads, logged activity and the chat are saved per dataset in the browser's `localStorage`, so two people on different devices do not see each other's changes. Reset clears them for that dataset.
- **Tax:** all amounts are gross. GST on sponsorship invoices and TDS that sponsors deduct before paying are not modelled, so a real bank receipt can be lower than the invoiced amount.
- **Copilot:** offline routing covers known intents and says so for anything else; truly open questions need AI mode. Gemini answers vary run to run, but every number comes from a tool.

## Testing

| Command | What it covers |
|---|---|
| `npm test` | 38 tests in 5 files (37 pass, 1 skipped), including v6 threshold parity with `slides_content_v6.json`: Python parity, no leakage, 2026 generator invariants, xlsx-to-JSON reconversion, API handler and browser tool loop with a mocked Gemini, and the offline transcript with assertions |
| `npm run build` | Type-check and production build |
| `node scripts/e2e.mjs` | Against `npm run preview`: edit → recompute → persist → reset, an invalid CSV shows errors, the valid XLSX reproduces ₹22.4L, no page errors |
| `node scripts/screenshots.mjs` | Key views at 1280 px and 390 px, light and dark, into `docs/screenshots/`. Fails on any console error. |

The Playwright scripts use `playwright-core` with a system Chrome found by platform (Windows, macOS or Linux default install path). Set `CHROME` to override it, and `SPONSOR_XLSX` (default `./Sponsor Dataset.xlsx`) for the workbook.
