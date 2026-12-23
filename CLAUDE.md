# eKYC Admin Portal — FRONT-END MOCK ONLY

Clickable mock of the eKYC Admin Portal. Fake data, no backend. Its purpose is to run the real business rules so
stakeholders can see behaviour, and to hand engineering a draft contract (`src/domain/types.ts`, `src/services/*`).

Source of truth: `docs/DECISIONS.md` (it overrides the "Projects & Flows" module spec, which overrides the FRS 05/10/26;
anything the module spec does not cover follows the FRS). Open parameters: `docs/OPEN_QUESTIONS.md`.
UAT scenarios: `docs/SCENARIOS.md`.

## Commands
- `npm run dev` — start the app
- `npm test` — Vitest (domain rules, mock data, services)
- `npm run typecheck` — `tsc -b`
- `npm run build` — typecheck + production build

## Hard constraints
- No backend, no DB, no real API calls, no auth provider, no Supabase/Firebase. Data = seeded fixtures in `src/mocks`,
  reached only through `src/services` (Promise + simulated delay).
- Pages and components NEVER import `src/mocks` directly; only through `src/services`.
- Stack: React + TS (strict) + Vite + Tailwind v4 + shadcn/ui + React Router + Zustand. Don't add libraries without asking.
- Domain logic in `src/domain` is pure TS: no React, no stores, no `Date.now()`. Time is passed in as `now: Date`.
  Services get time from `src/lib/clock.ts` (supports the dev time warp).

## Domain rules (details and IDs in docs/DECISIONS.md)
- VerificationStatus is EXACTLY: PROCESSING | PENDING_REVIEW | APPROVED | REJECTED | UNSUCCESSFUL. Never add MANUAL_APPROVED,
  ERROR, EXPIRED, CLAIMED, IN_REVIEW, BLOCKED, FAILED. UNSUCCESSFUL (DEC-112) = no usable image: the Document phase, or the W1 selfie
  quality check, still failing when its retries are used up. A face match or liveness score never gives UNSUCCESSFUL.
- Manual vs automated = `lastUpdatedBy` (SYSTEM or user fullName + userId). It changes ONLY when status changes
  (never on claim, release or view).
- Merchant → Project → Flow → Case. Each setting lives at exactly one level (DEC-91). Access (DEC-104): roles are a
  permission matrix (module × View × actions). **Two role tables**: merchant roles (Roles screen; one per user, given
  on Users; applies merchant-wide and in all projects) and project roles (the project's Roles screen, per project; given
  in Project › Members, that project only). Union, no deny. **Member** = no permissions (default). Every page checks access to the
  project; a case outside the user's projects is "not found".
- Three account types (DEC-99, DEC-104): **Super admin** (exactly one, created by the seed, never changed (DEC-110); everything; outside the role system),
  **Platform staff** (shown as "platform users"; no merchant; one platform role, no scope: applies to every merchant), **Merchant user**. Roles and
  users have a Type (Platform / Merchant), set by super admins and never changed; merchant admins never see platform
  roles or staff. No access end dates. **No masking**: Verifications = View list → View details → Claim / release →
  Approve / reject; every case page open is audited. Staff email domain: OQ-31.
- IDs (DEC-97): every stored record gets a prefixed cuid2-shaped ID from `src/lib/ids.ts` (`newId`; seeded records
  `fx('PRJ-0001')` / `stableId`, stable across resets). Never sort by ID, never show user / role / audit IDs. A
  verification is addressed by its **Verification ID** `verificationId` (`vrf_…`, DEC-114); `referenceId` is the merchant's **Reference ID**:
  it links an end user's verifications within a project (DEC-113) and may repeat, there and across projects. Verification ID first, then Reference ID, wherever both appear.
- Only FACE_MATCH (shown as **Face match**; it judges the similarity, face vs ID photo) and LIVENESS have thresholds: autoReject/autoPass, chosen as a Low/Standard/High preset, or Advanced
  (custom, super admin or staff with Calibrate). Never per individual metric. Every engine metric is shown on the case page with its fixed threshold (DEC-105).
  "Face detection confidence" = the engine's fixed > 90 value, never configurable. Risk for W4/W5 only (DEC-107): four
  category scores 0–100 (EXIF / Noise / Email Validity / OSINT), Low risk when each ≥ its minimum, else High risk → review;
  minimums fixed for W4, per flow for W5; risk never rejects. No risk levels.
- `>= autoPass` → pass; `< autoReject` → reject; between → review. Below autoPass with retries left → retry, case stays
  PROCESSING. Retries used up → the last attempt decides. W4/W5: APPROVED also requires risk pass, else PENDING_REVIEW.
- "Retries allowed" is per phase (DEC-108): Document (OCR), Selfie (W1), Liveness; default 3 each. A submitted attempt
  that fails for any reason in that phase uses one; retakes before submitting are free. Documents / W1 selfies that still
  fail when retries are used up → UNSUCCESSFUL (DEC-112). Tokens = every submission: document, W1 selfie, liveness (OQ-35). Retries stay on the same verification.
- PROCESSING records are read-only. No reviewer reopen, no Request Resubmission; decisions are final. **One verification =
  one workflow execution** (DEC-113): after a REJECTED or UNSUCCESSFUL one and its cooldown (DEC-26: after Rejected, and after
  Unsuccessful, default 0), the same Reference ID starts a NEW verification (new Verification ID); earlier ones never change. Reasons come from the project's
  decision reasons (DEC-106), not the engine conditions (DEC-35): Reject one or more, Approve exactly one; note optional
  unless the reason requires it (Other).
- Claim is NOT a status: `claimedBy` / `claimedAt` / `claimExpiresAt`. One owner, per-project timeout, ends only by
  Release, timeout, decision or removal from the project. No supervisor reassign or force-release. Ownership re-checked
  at save.
- Any project member can view its cases; only the decision buttons enable/disable. No lock on open.
- List view (View list): name, ref and the DEC-40 columns only; no client metadata, no duplicate-user info
  (`VerificationSummary`). Detail (View details): full PII + client metadata + all telemetry + duplicate-user result
  (information only); every open writes a SENSITIVE_PII_VIEW audit entry.
- Every mutation writes an audit entry (DEC-42 event names).
- Config lives on each flow; saving an active flow needs a reason and creates a revision; applies to new sessions only.
  Restoring an earlier revision (DEC-118) is an ordinary save: the next revision number, never a reused one.
- Two layers (DEC-109): everyone lands on the outer **Merchants** page (rows = merchants, cards = projects: Go to project,
  ⚙ Project Settings; row ⚙ Merchant settings = General, Users, Roles, Billing, Audit log). Outer platform modules:
  Platform Users (tabs Users, Roles; the super admin read-only), Workflow Registry. The inner portal is always ONE project (`Merchant ▾ / Project ▾` in the
  header): Overview, System Intelligence, Billing, Verifications, Flows, Members, Roles, Audit Logs, Project Settings. No "All my
  projects", no cross-project or cross-merchant views. No Manual Review Queue.
- Open questions must be parameters (`src/domain/openQuestions.ts`, or on the project/flow) with an "OPEN QUESTION" label
  in the UI, never hard-coded values in components.

## Layout
```
src/domain/     types, openQuestions, roles (permissions, assignments, grant rules), access (actions → permissions),
                checkRules (status), claimRules, conditions (engine), decisionReasons (reviewer), telemetry,
                thresholds, flowSettings, flowRules, registryRules, projectSettings, dashboards, audit, webhook
src/mocks/      malaysia.ts, builders.ts, seed.ts, mockDb.ts, ballerine.ts (the workflow definitions, DEC-119), fixtures/ (catalog: registry/projects/flows, merchants,
                users: accounts, edgeCases: S01–S20)
src/services/   verification, project, flow, registry, integration, userAdmin (Users, project Members), role, admin (Admins), merchantAdmin,
                merchant, user, audit, analytics, liveUpdates, devService (dev-only), claimSweep, network
                (latency/errors), errors (ServiceError + HTTP status map), accessGuard (the account behind the session
                decides access; the session is only who you are)
src/app/        nav.ts (menu + access rule per screen), routes.tsx, access.tsx (account, my projects, selected project)
src/stores/     sessionStore (current actor + selected project; sessionStorage = per tab), devFlagsStore (latency, errors,
                time warp)
src/lib/        clock.ts, utils.ts (shadcn)
src/test/       factories.ts (unit-test builders, independent of src/mocks)
docs/           DECISIONS.md, OPEN_QUESTIONS.md, SCENARIOS.md
```

## Build status
- **Projects & Flows restructure done** (DEC-85 screens): Overview, System Intelligence, Billing (every role, scoped),
  Verifications List + Detail, Project Settings (General with rename / archive, Review operations),
  Members, Roles (project sidebar), Flows List, Flow Detail (presets, band bar, retries, Advanced thresholds, Version history with
  read-only view and restore, platform defaults with Reset all to default (DEC-118), Integration: the flow's API keys and
  webhook, DEC-117), Audit Log.
  Outer layer (DEC-109): Merchants page, Merchant settings (General, Users, Roles, Billing, Audit log), Platform Users
  (Users + Roles; the super admin read-only), Workflow Registry (read from Ballerine, `src/mocks/ballerine.ts`; new definitions
  come in as Draft; only status, default and Merchant access are set in the portal, DEC-119). Inner header: `Merchant ▾ / Project ▾` + roles in the project.
  Mock Login.
  `/` is the Merchants page (no separate Home); UAT scenario links and data coverage are on the mock-only `/uat` page (Dev menu).
- Retired (DEC-85): eKYC Workflow, Developers, Merchant Workflow Directory, the merchant-level config, the two-role
  model and the one-role-per-project Users and Access screen (replaced by Users + Roles, DEC-74 / DEC-76).
- Tests: Vitest (`npm test`) for rules, data, services and screens; Playwright (`npm run e2e`) for the claim race and the
  reviewer flow.
- Next work comes from answered OPEN QUESTIONS (update `docs/DECISIONS.md` first) and stakeholder feedback.

## UI conventions
- Routes, menu, breadcrumb and page titles all come from `src/app/nav.ts` (no tab strip). To ship a screen: create the page, register it
  in `PAGES` in `src/app/routes.tsx`, set `built: true` in `nav.ts`.
- shadcn here is the **base-nova** style on Base UI (not Radix): use the `render` prop instead of `asChild`, e.g.
  `<DropdownMenuTrigger render={<Button />} />`; `DropdownMenuLabel` must sit inside `DropdownMenuGroup`.
  Add components with `npx shadcn@latest add <name>`.
- Pages fetch through services with `useLoad` keyed on the actor (switching user must refetch). Use `useNow()` for
  anything time-based (claim countdowns) so the time warp applies.
- Hide what the user can never do with their access; disable with a tooltip what the current state blocks (DEC-78).
  Access is shown as a `Role · Scope` chip (DEC-74), except the Users list: merchant role name only, no scope.
- Every screen declares an access rule in `nav.ts` (project or platform action from `src/domain/access.ts`); the menu and
  `Guarded` use it, and the service checks again. Settings pages work on the header's project (`RequireProject`).
- List filters live in the URL (see `src/pages/verifications/listQuery.ts`); apply on Search, not per keystroke.
  Forms with custom validation use `noValidate` so our message shows instead of the browser tooltip.
- Shared UI: `components/common/` (StatusBadge, RiskBadge, NativeSelect, ToggleChips, Pagination, States, Switch,
  OpenQuestionTag, DisabledReason: a disabled control with its reason as a tooltip, DEC-78). Charts: `components/charts/` — follow the dataviz rules: status colours only for statuses, in
  `STATUS_STACK` order (validated for colour-blindness), every chart has a table view.
- Screens are lazy-loaded (`src/app/routes.tsx`); tests must `await screen.findBy…` the first element.
- Status/role labels: `src/lib/labels.ts`. Dates: `formatMyt()` in `src/lib/format.ts`. Toasts: `sonner` (bottom-right).
- The session lives in sessionStorage (per browser tab); demo data, dev flags and UI prefs in localStorage.
- UAT deep links: `?as=siti.yusof@atoz.example` signs in as that user (email; the internal user ID works too).

## Working style
- One feature per task. Show a plan first, list files to change, then implement.
- Add or update Vitest tests for `src/domain/*` and services. Name tests Given/When/Then.
- Tag rule implementations with `// REQ: DEC-xx`.
- Don't invent fields, statuses or screens. If a requirement is unclear, ask or add it to `docs/OPEN_QUESTIONS.md`.
- Keep diffs small. If a change touches more than ~8 files, stop and split it.
- Keep `.cursor/rules/ekyc.mdc` in sync when these rules change.
