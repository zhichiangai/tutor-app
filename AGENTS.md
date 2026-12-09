# Codex / AI agent guidance — 好好上課 tutor-app

## Fixed ChatGPT × Codex responsibility split (user-approved, 2026-12-09)

- **Codex owns local code development and testing** in the dedicated `家教小網站-Development` worktree. Keep the original `家教小網站` checkout and its private, uncommitted work intact until the user explicitly authorizes archival or cleanup.
- **ChatGPT owns product planning, architecture review, task management and release management.** Do not infer that this authorizes a push, merge, Production migration, Production data change or deployment.
- Start new work from a verified current GitHub `main` SHA in a separate `codex/` branch/worktree. Do not develop in `main`; do not overwrite or reset another checkout.
- Current user direction (2026-12-09): Mac localhost development should connect directly to the existing Production Supabase to avoid another cloud project. Do not create a dedicated cloud Development project unless the user changes this decision. Vercel Production remains the published frontend. Do not create a fixed third Preview database.
- Localhost is configured to connect directly to Production Supabase using the ignored local publishable-key configuration. The user chose this architecture. Do not add a separate Development database or extra workflow without a new request. Routine exploration is read-only; changes to real records, payments, notifications, Auth, RLS or migrations require explicit authorization. Use identified synthetic QA accounts and records for any authorized write validation.
- `rapid4grad-test` is not approved for Tutor use until its ownership is supported by authoritative evidence. Never use `rapid4grad-v2` or another product's database.
- Keep local config and credentials out of Git. Use only a Supabase publishable key for browser access; never place service-role keys, DB passwords or GAS secrets in browser config, logs, screenshots or source control.
- Prefer mocks for automated mutation tests. Production is shared: never treat real student, lesson or payment records as test fixtures, and do not send notifications without authorization. A missing or mismatched configuration must fail closed.
- Codex reports `PASS`, `FAIL`, `PARTIAL`, `BLOCKED` or `NOT TESTED` with the tested SHA and exact scope. A successful local test is not Production evidence.
- Production data is read-only during QA. Main merge, Production SQL/RLS/Auth, payments, real-data changes and deployment each need their own explicit release authorization.

- Read [project development guide](docs/PROJECT_DEVELOPMENT_GUIDE.md) and [local handover](docs/LOCAL_DEVELOPMENT_HANDOVER.md). The 2026-12-09 user-approved direction overrides conflicting historical wording in the V1.2 master rules and original checkout. Google OAuth is the intended public login; email/password exists for QA.

## Canonical app — mandatory

- **ONLY maintained frontend:** `v2/index.html`, `v2/app.js`, `v2/style.css` and supporting files under `v2/`. The directory name **v2 is historical**; it hosts the current V3.5/V4 frontend.
- **Production URL:** https://tutor.rapid4grad.com/ ; **only** Vercel project `tutor-app-v2` from GitHub `main` is the official deployment.
- **Production backend:** Supabase `vctisuglfoxyuwlvyjee`, Google OAuth and PostgreSQL RLS/RPC.
- `vercel.json` rewrites `/` to `/v2/index.html`. Root `index.html` is merely a redirect fallback, not an alternative application.
- The retired GitHub Pages V1 timer + GAS/Sheets implementation is **not** a supported application. Do not recreate or deploy the deleted former `frontend/`, `backend/apps-script/`, or V1 entrypoint, even if seen in older branches, cached files, or Git history.
- **Keep** active V4 notification implementation at `integrations/google-apps-script/v4-notifications/` and `supabase/functions/v4-gas-bridge/`. It is not the retired GAS database.
- **Keep** all `supabase/migrations/` historical files, regardless of old-looking version names. They are required for isolated database replay and schema analysis.

## Release gate and branch discipline

- **Do not use a historical Draft PR as the current release pointer.** Read live GitHub `main`, relevant open PRs and current handover before editing. The 2026-12-09 local Development baseline is `996d57655a4cc919a16a7464eb2cf646de3467e8`; this is a dated snapshot, so re-query before later work.
- **DO NOT** merge to `main`, deploy Production, execute Production SQL/migrations, loosen RLS, or alter real student/payment records without a separate current approval. Main auto-deploys Production; even code-only releases need an explicit gate.
- Production was restored and verified ACTIVE_HEALTHY on 2026-12-09, with 62 migration records and latest `20261110100000`; this is a dated snapshot and must be rechecked when relevant. Main has 56 SQL migration files, which does not by itself reconcile the reported 62-entry history. Treat older 43-history reports as historical snapshots. **Never** blindly run `supabase db push`, `supabase migration repair`, or reset against Production.
- Run only the relevant Node tests for the changed scope. Verify isolated Postgres + real Chromium GitHub Actions separately; do not claim those passed unless the exact SHA has a successful run.
- Preview READY does not imply an isolated database. Do not use another product’s database; use identified synthetic QA records only with appropriate authorization.
- GUI validation requires actual Browser Use or Computer Use tools; don't label API/Playwright automation as live manual browser testing.
- Do not start, reset or delete existing Docker containers/volumes as routine setup. Daily local development uses the existing Production Supabase; Docker is optional for isolated tests. Preserve volumes unless ownership, contents and backup are verified and cleanup is separately authorized.

## Roles and privacy

- Teacher, parent and student share authorised schedules; authorisation must come from **current DB links/RLS**, never just a UI-selected role.
- Students must never receive payment values or hourly rates.
- After guardian unlink, former parents must lose access to historical linked payment records, including with the same valid JWT.
- Keep real account credentials, sessions, tokens and student/financial records out of source control, comments, screenshots and AI replies. Local account role references may be git-ignored; do not infer missing secrets.

## Where to read next

- `README.md`: single source of truth for site architecture and release state.
- `v2/README.md`: active frontend file map.
- `docs/qa/V4_RELEASE_EXECUTION_GATE_20261029.md`: production NO-GO and migration release gates.
- `docs/LOCAL_DEVELOPMENT_HANDOVER.md`: local startup, cloud Development prerequisites and fail-closed state.
- Old `docs/v*.md` files describe historical changes or security rules, not an alternate active frontend.
