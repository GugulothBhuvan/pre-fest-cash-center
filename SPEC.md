# Pre-Fest Cash Center: spec for what is not built yet

27 Nov 2026 · covers the prototype requirements in the brief that the app does not meet yet, or meets only partly · nothing in this spec is implemented.

## 1. What the brief asks of the prototype

The brief's prototype requirements, as restated in `COMPLETE_UPDATE_AND_AI_SPEC_v7.md` Parts 2–3:

- **Stack:** any tech stack. No live integration with outside systems is required.
- **Functional product:** measure → diagnose → decide → execute, with tasks the team can act on.
- **Persistent changes and reliable data updates:** edits and uploads must survive and must update every number, including the copilot's answers, with no stale cache.
- **AI copilot:**
  - answers from live data through tools, cites record IDs and tags evidence;
  - says "not in data" or "not found" instead of guessing;
  - creates tasks only after the user confirms;
  - works offline.
- **An accessible link or demo**, with a README: research, assumptions, calculations, the CASH-RICE framework, setup, tools and limitations.

## 2. Where the app stands now

Rechecked against `REQUIREMENTS_MATRIX.md`, including everything built since that review.

| Area | Status | Notes |
|---|---|---|
| **Frontend** (React 18 + Vite + TS + Tailwind) | **Met** | Home, My to-dos, Deals, Tasks, Alerts and Copilot in a side menu. Simple/Analyst modes, tour, plain words, mobile menu. |
| **Measure / diagnose / decide / execute** | **Met** | Cash vs plan line, stuck-deal diagnosis, signals with bands, tasks from alerts, the deal panel and the copilot. |
| **Copilot tools and guardrails** | **Met, one gap** | 19 tools, a playbook, an offline router for the showcase workflow, not_found/not_in_data, and confirm-before-save. Reliability is the gap (item 7). |
| **Edits update analytics** | **Met** | `live = applyEdits(base, edits)`; tools recompute on every call. |
| **Upload a changed dataset** | **Partial** | CSV/XLSX upload with row-level validation. Payments and stall reasons can't be uploaded, and nothing can be exported (item 4). |
| **Persistence** | **Partial** | `localStorage`, per browser: survives a reload, but two people never see the same data (item 2). |
| **Backend** | **Partial** | A single serverless function (`api/chat.ts`, the Gemini proxy). No data API or database (item 2). |
| **Users / auth** | **Missing** | "I am" is a picker; anyone can be anyone (item 3). |
| **Accessible link** | **Missing** | The repo has no commits and no remote; the README has a placeholder for the URL (item 1). |
| **Live Gemini test transcript** | **Met** | `docs/copilot_gemini_transcript.md`. |
| **README sections** | **Met except the link** | |
| **Tests** | **Partial** | 33 pass. The new tools, offline intents and UI pages have no tests (item 8). |
| **Resilience** | **Partial** | No React error boundary; the first load is about 1.7 MB (item 9). |

## 3. Gaps, in build order

Effort assumes one developer who knows the codebase: S ≈ half a day, M ≈ 1–2 days, L ≈ 3–5 days.

### 1. Deployed link · Missing · S · do first

- **Requirement:** "an accessible link or demo" (Part 3, steps 1 and 4).
- **Now:** `growth-center-app/` is its own git repo with no commits and no remote. `vercel.json` is ready, and `api/chat.ts` runs as a Vercel Function with a 30-second limit.
- **Design:**
  - Commit the app (`.env` is already in `.gitignore`) and push to a private GitHub repo.
  - Import it into Vercel and set `GEMINI_API_KEY`, `GEMINI_MODEL` and `GEMINI_FALLBACK_MODEL` as project secrets.
  - Production deploy. Put the URL in the README and the deck.
  - Add `?me=Sponsorship%20lead&mode=simple` to the demo link, so a reviewer skips the name picker but still sees the tour.
- **Acceptance:**
  - The URL loads on desktop and mobile without a login.
  - GET `/api/chat` returns `{configured: true}`.
  - "We're behind on cash: what now?" answers through Gemini, or through the offline router with a clear note.
  - The key never appears in the browser's network responses.

### 2. Shared backend and database · Partial · L

- **Requirement:** persistent changes and reliable updates. For a sponsorship *team*, everyone has to see the same deals, payments and tasks.
- **Now:** edits, tasks, the person picked and the chat history live in each browser's `localStorage`. The data itself is a JSON file bundled into the app. Two closers on two laptops see different numbers.
- **Design:**
  - **Data:** Postgres (Supabase or Neon through the Vercel Marketplace).
    - Tables mirror `src/engine/types.ts`: `brands`, `contacts`, `campaigns`, `interactions`, `qualification`, `opportunities`, `opp_history`, `payments`, `activations`, `targets` and `tasks`.
    - Add `datasets(id, label, synthetic)` and `deal_edits(seq, dataset_id, opportunity_id, at, changes jsonb, payment jsonb, stall_reason, user_id, created_at)`.
    - Edits stay append-only, as in the current `DealEdit` model, so time travel and undo keep working.
  - **Backend:** Vercel Functions under `/api/v1`:
    - `GET /datasets/:id` returns the base dataset plus edits;
    - `POST /datasets/:id/edits` appends one edit and returns its `seq`;
    - `DELETE /datasets/:id/edits/:seq` undoes it, only if it is the caller's latest edit;
    - `GET/POST/PATCH/DELETE /tasks`;
    - `POST /datasets/:id/upload` validates server-side with the same `convert.ts` and replaces the base dataset in one transaction.
    - Each write is checked with zod.
  - **Frontend:**
    - `store.tsx` keeps its API, but `editDeal`, `addTask` and the rest call the API with optimistic updates and roll back with a toast if a call fails.
    - The engine stays client-side and unchanged: it still recomputes from base + edits.
    - Refresh with polling every 30 s, or Supabase Realtime on `deal_edits` and `tasks`, so a teammate's change shows within seconds.
    - `localStorage` stays as an offline cache only.
- **Acceptance:**
  - Two browsers: an edit in A shows in B within 30 s, and every number agrees.
  - Undo in A removes only A's last edit.
  - A reload keeps everything.
  - The upload test in the brief's test plan (change a value, re-upload, ask again) gives a new answer for every user.
  - The existing engine tests pass unchanged.

### 3. Users, sign-in and roles · Missing · M · needs item 2

- **Requirement:** a team tool where "my to-dos" really means mine, and changes show who made them.
- **Now:** "I am" is an unverified picker. Nothing records who edited a deal or created a task.
- **Design:**
  - **Auth:** Supabase Auth or Clerk, using email magic link or Google sign-in. `users(id, name, email, role)`, where `role` is `closer`, `lead` or `viewer`.
  - The signed-in user replaces the "I am" picker. Leads can still view as another person.
  - **Rules:**
    - closers can edit only their own deals, but can create tasks for anyone;
    - leads can edit everything, reset or upload data, and see Analyst;
    - viewers are read-only.
    - These are enforced in the API, or with row-level security if Postgres is used directly.
  - Every `deal_edit` and `task` stores `user_id`. The deal panel shows "changed by Nisha, 7 Mar".
  - Keep a public read-only demo dataset for reviewers, so the link in item 1 still works without signing in.
- **Acceptance:**
  - A closer can't change another closer's deal: the API returns 403, and the UI hides or disables the control.
  - Each deal shows who last changed it.
  - A lead sees Analyst and Upload; a closer doesn't.

### 4. Upload and export robustness · Partial · M

- **Requirement:** "Upload an edited xlsx, then ask again: the answer changes, with no stale cache" (test plan 2.7).
- **Now:**
  - CSV/XLSX upload works, with row-level errors, a 15 MB limit and a check that IDs match across tables.
  - Payments and stall reasons can't be uploaded. An XLSX upload drops them, and a CSV upload keeps them only if the opportunity IDs still match. So the 2026 cash numbers can't be refreshed from a file.
  - There is no way to download the current data with edits applied, which a team needs to share or hand back to finance.
- **Design:**
  - **Data:** add `payments.csv` (or an XLSX sheet) with the `PaymentTerms` columns, and `stall_reasons.csv`. Validate them: amounts ≥ 0, `received ≤ invoiced`, `utr_recorded` only when something was received, and dates in order.
  - **Frontend:**
    - Before replacing, show a preview: "12 deals changed, 3 new, ₹1.2L more in the bank". The user confirms or cancels.
    - An "Export" button in Analyst downloads XLSX in the same schema, with edits applied, so the file can be re-uploaded.
  - **Backend (with item 2):** run the upload server-side in one transaction and keep the previous version for one-click restore.
- **Acceptance:**
  - Change one receipt in an exported file and re-upload it. The bank figure, band and the copilot's "How much is in the bank?" all change.
  - A file with a bad row is rejected with the row number, and nothing is replaced.
  - Export, then re-upload, gives identical numbers.

### 5. Copilot server hardening · Partial · M

- **Requirement:** the copilot is safe to expose on a public link.
- **Now:**
  - The API key stays on the server, with a tool allowlist, size limits and an in-memory per-IP rate limit (30 a minute).
  - That rate limit resets on every cold start and isn't shared across instances. There is no origin check.
  - Nothing checks Gemini's answer for numbers that are not in the tool results.
- **Design:**
  - **Backend:**
    - A durable rate limit (Upstash Redis or a Postgres counter) per IP and per user, plus a daily cap.
    - An origin/referrer check against the deployed domain.
    - Once item 3 exists, require a signed-in session or a demo token.
  - **Answer check:** after the final model turn, pull every ₹ amount, percentage and count from the answer. Any figure not found in that turn's tool results (allowing for rounding) gets a "⚠ unverified number" flag in the UI.
  - **Logging:** log tool names, latency and fallbacks (no prompt text) to Vercel observability.
- **Acceptance:**
  - The 31st request in a minute from one IP gets a 429, even across a cold start.
  - A request from another origin gets a 403.
  - A hand-crafted answer with a made-up number shows the warning.

### 6. Copilot reliability and plain words · Partial · S–M

- **Requirement:** the copilot answers the brief's questions dependably.
- **Now:**
  - In the audit and today's screenshot runs, Gemini timed out or returned 503 on roughly 1 call in 3. The app then falls back to the offline router.
  - Gemini still writes "Change band" and "UTR" despite the plain-words rule.
- **Design:**
  - **Backend:**
    - Stream the response, so the user sees progress before the 25 s limit.
    - Try a second provider as the fallback before going offline: a different Gemini family, or another model through the Vercel AI Gateway.
    - Cache the system prompt and tool declarations.
  - **Post-processing:** run the same `plainText()` rewrite used in Simple mode on the copilot's final text, so the words are consistent whatever the model writes.
  - **Frontend:** show "still thinking…" after 8 s instead of failing over silently.
- **Acceptance:**
  - On 20 runs of the 22-question season set, at least 95% are answered online.
  - No answer in Simple mode contains "UTR", "Change band" or "T−N".

### 7. Error boundary and load size · Partial · S

- **Requirement:** reliability; the app must not go blank.
- **Now:**
  - A render error blanks the page.
  - The first load fetches about 1.7 MB of JS, including both bundled datasets (975 kB) and charts (390 kB).
- **Design:**
  - Add a React error boundary per page, with "Something went wrong on this page: reload, or go Home".
  - Lazy-load the 2025 dataset and the chart library (they are only needed in Analyst).
  - With item 2, stop bundling the datasets at all.
- **Acceptance:**
  - A forced error in one page leaves the menu working.
  - The first load is under 600 kB of JS on Home.

### 8. Test coverage for the new work · Partial · M

- **Requirement:** tested on unfamiliar questions, with no regressions.
- **Now:** 33 tests pass. Nothing tests:
  - the 7 new tools (playbook, payments, my day, no reply, deliverables, last season, plan targets);
  - the new offline intents (drafts, objections, pitch plans, "I can't edit deals", off-topic);
  - the new pages (Home, My to-dos, read-only Deals, split Alerts, tour).
- **Design:**
  - Unit tests in `tests/copilot.test.ts` for each new tool and intent, using the 22-question season set from `COPILOT_AUDIT.md` as fixtures.
  - A Playwright smoke test: first run → pick a name → 5-step tour → My to-dos → Deals quick action → Alerts → Analyst. Assert no console errors.
  - Run both in CI (GitHub Actions) on every push.
- **Acceptance:** CI is green. Removing any one intent's regex makes a test fail.

### 9. Nice to have (not in the brief)

- **Reminders:** a daily email or WhatsApp digest of each person's to-dos, with an alert when an invoice is about to be overdue. Uses Vercel Schedules plus an email provider. M.
- **Deliverables tracking:** a `deliverables` table (sponsor, item, due, done, proof link), so the fest-week checklist can be ticked off. Today it is only a standard list from the playbook. M.
- **Real payment feed:** read bank-statement CSVs and match them to invoices by amount and reference, so "bank-confirmed" isn't a manual tick. L.

## 4. Suggested order

1. **Deploy (item 1).** It unblocks the submission and costs half a day.
2. **Error boundary and load size (item 7), and copilot reliability (item 6).** Both are cheap and change what a reviewer sees first.
3. **Upload and export (item 4).** This closes the brief's "changed data" test properly for 2026 cash.
4. **Tests and CI (item 8).**
5. **Backend + database (item 2), then sign-in and roles (item 3), then server hardening (item 5).** This is the step from a demo to a tool the team uses. Do it after the submission unless the brief is read as needing multi-user.
