# Implementation progress

## Current state

The MVP implementation now includes the client, API, durable worker and provider adapters.
Production now runs on the VPS with local PostgreSQL, API-issued Google SSO, and disk Storage.
Hosted Supabase object download still returns `402 exceed_egress_quota`. Attachment recovery
is live in release `20261224T162944Z`. A production Postgres dump and object archive were
written before that release. Existing pre-cutover objects remain missing on disk until
Storage download works or the files are uploaded again. See the latest dated section below
for the current evidence and task statuses; older sections preserve the prior review history.

## Historical task tracker — before MVP continuation

| Task                            | Status      | Evidence / blocker                                                                                                                                        |
| ------------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T01 Foundation                  | implemented | `pnpm typecheck`, `pnpm test` (6), `pnpm test:integration` (2) on Node 26.13.0. Web shell exists; browser export not recorded.                            |
| T02 Database and auth           | in_progress | Database/RLS and JWT verification exist. Google sign-in and session handling are not implemented.                                                         |
| T03 Key and models              | in_progress | Encrypted key endpoints and catalog helper exist; model catalog route/cache/selector are missing. Live key check unverified.                              |
| T04 Conversations and contracts | in_progress | SQL and schemas exist; OpenAPI and actual conversation UI are missing.                                                                                    |
| T05 Durable runs                | in_progress | Lease renewal, fencing, outbox recovery and duplicate handling have DB regression tests. Actual queue/process crash drills remain unverified.             |
| T06 Real chat                   | in_progress | Streaming parser has synthetic regressions; chat UI is not implemented. Live model and native builds remain unverified.                                   |
| T07 Tools and approvals         | in_progress | Approval/rejection continuation, cancellation and duplicate-write protection tested. Full provider permission/expiry lifecycle remains incomplete.        |
| T08 Web research                | in_progress | Tavily/page adapters and IPv4/IPv6 SSRF guard exist. Citation persistence/UI and a full redirect/rebinding lab remain incomplete; live search unverified. |
| T09 Documents                   | not_started | Schema exists. Extraction pipeline is not built.                                                                                                          |
| T10 Google connections          | not_started | OAuth callback route is reserved. Consent flow is not built.                                                                                              |
| T11 Gmail                       | not_started | Depends on T10.                                                                                                                                           |
| T12 Calendar                    | not_started | Depends on T10.                                                                                                                                           |
| T13 Lifecycle and UX            | in_progress | Account deletion is queued and purged by the worker. Most UX states are not built.                                                                        |
| T14 Verification and handoff    | in_progress | CI workflow and setup doc exist. No restore drill, native build, or store checklist evidence.                                                             |

## External prerequisites (not provisioned)

- Google OAuth test project
- Supabase project
- OpenRouter test key
- Tavily key
- Test mailbox and calendar with permission for live writes
- iOS and Android build machines

```text
Date / commit: 2026-11-10 / uncommitted
Task ID: T01–T08 and part of T13–T14
Implemented behavior: Monorepo, migration, ownership, encrypted key slot, scripted runs, approval gate, health, worker, web shell.
Files or schema changed: apps/*, packages/*, supabase/migrations/0001_init.sql, docs/SETUP.md, docs/PROGRESS.md
Commands executed and results: pnpm typecheck (client, contracts, database, agent-runtime, integrations, api, worker), pnpm lint, pnpm test 6 passed, pnpm test:integration 2 passed. Node v26.13.0. Postgres 15 container ai-chat-pg.
Acceptance IDs covered (automated vs live): A01 partial (health, no public secret in ready body). A03 automated for conversations. A16 automated for rejection path. Live portions of A02, A04, A05, A11, A14, A15, A30 blocked.
External prerequisites still missing: Google, Supabase, OpenRouter, Tavily, Storage, devices.
Known defects or partial work: No document extraction, Gmail/Calendar OAuth, or full chat UI. Account purge does not call Supabase Auth admin delete. OpenAPI document is not generated.
Next task / exact next step: Generate OpenAPI from the Zod schemas, then implement upload/extraction and Google OAuth against the written contracts.
```

## Review fixes — 2026-11-10 (uncommitted)

Scope: fix reviewed runtime/network/deletion defects; no new product feature or live-provider claim.

- Block hexadecimal and expanded IPv4-mapped IPv6 private URLs and non-public address ranges.
- Claim a run before crash recovery, renew its lease, fence stale workers, and queue expired leases through outbox.
- Abort model streams on Stop, preserve partial text, and stop before subsequent tools/terminal success.
- Persist pending tool batches; supply rejected results and safely resume interrupted reads.
- Treat mid-stream provider errors and truncated streams as failures; preserve CORS and close terminal SSE.
- Process conversation cleanup, including private object deletion before DB purge; retain jobs on storage failure.
- Remove destructive TRUNCATE from integration setup; tests use unique synthetic owners.

Verification: Node 26.13.0; isolated PostgreSQL database, synthetic model/tool/OAuth tokens only.
No live OpenRouter, Tavily, Google, or Storage operation was performed. No real email/calendar change.
Final checks passed: `pnpm typecheck`, `pnpm lint`, `pnpm test` (13 tests),
`pnpm test:integration` (14 tests), and `pnpm build` (server checks + Expo web export).
Acceptance coverage added: A03 (deleted/cross-owner chat), A07/A26 (terminal SSE/CORS),
A08 (Stop/abort), A09 (lease renewal/recovery/fencing), A12 (mapped IPv6), A17 (continuation),
A18 (duplicate write delivery), A21/A22 (cleanup and storage failure). These are automated
synthetic checks, not live-provider verification. The scratch test database was removed.

Remaining work includes Google SSO, the actual chat UI, GET /v1/models/cache, documents,
Google integration authorization, full approval expiry/revocation behavior, account Auth/storage
cleanup, and native/live-provider verification. Do not classify these as credentials-only blockers.

## MVP implementation and Supabase setup — 2026-11-10 (uncommitted)

This section supersedes the earlier scaffold-only snapshot. The application now implements
Google web PKCE / native ID-token sign-in, session persistence and account cache isolation,
model catalog/cache, conversation UI and history, Markdown, streaming/reconnect, Stop/retry,
private uploads and isolated PDF/TXT/MD/DOCX extraction, source persistence/cards, separate
Google integration consent and encrypted token lifecycle, Gmail and Calendar adapters,
exact write previews, approval expiry/revocation, and account/Auth/storage cleanup jobs.

Implementation does not establish full acceptance. Current status:

| Task | Current status                         | Evidence / remaining work                                                                                                                                       |
| ---- | -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T01  | implemented                            | Workspace checks and web export pass.                                                                                                                           |
| T02  | implemented, live login pending        | Google provider enabled in actual Supabase; web PKCE and restored-session browser checks pass. Owner's interactive sign-in pending. Native login not exercised. |
| T03  | implemented, live blocked              | Key encryption/version lifecycle and model selector exist; real OpenRouter key/model journey pending.                                                           |
| T04  | implemented, partial verification      | Conversation UI, pagination, DTOs and generated OpenAPI exist. OpenAPI response details still need a complete audit.                                            |
| T05  | implemented, partial verification      | Lease/recovery/duplicate/cancel/outbox regression checks pass. Full process/network crash drill remains.                                                        |
| T06  | implemented, live blocked              | Six desktop/mobile browser scenarios pass using explicit synthetic fixtures; no live model generation.                                                          |
| T07  | implemented, partial verification      | Approval/reject/expiry, revocation and duplicate-write regressions pass. Additional provider race coverage remains.                                             |
| T08  | implemented, live blocked              | Search/page adapters, SSRF guards and sources exist. Tavily live check and full network lab remain.                                                             |
| T09  | implemented, partial live verification | Extraction and private ownership tested. Actual Supabase Storage synthetic roundtrip passed; complete authenticated upload-to-answer journey pending.           |
| T10  | implemented, live blocked              | State/PKCE/encrypted refresh/account binding/disconnect implemented. Single-use denied-state regression passes. Real Gmail/Calendar consent pending.            |
| T11  | implemented, live blocked              | Gmail read/draft/send adapters and action cards; synthetic provider contracts only. No real mail sent.                                                          |
| T12  | implemented, live blocked              | Calendar read/free-busy/write, timezone and ETag protections; synthetic contracts only. No real event changed.                                                  |
| T13  | in_progress                            | Settings/theme/responsive screens and cleanup exist. Full account-switch, accessibility and platform lifecycle acceptance incomplete.                           |
| T14  | in_progress                            | Setup/CI/evidence updated. Restore drill, full native acceptance and release gates remain.                                                                      |

Verification on Node 26.13.0:

- `pnpm typecheck`: passed after adding typed lifecycle fixtures.
- `pnpm lint`: passed (generated native projects excluded).
- `pnpm test`: 27 passed across 9 files.
- `pnpm test:integration`: 18 passed across 3 files against disposable PostgreSQL 15,
  using a migration role without superuser or BYPASSRLS. No shared table truncation.
- `pnpm test:e2e`: 6 passed, 2 optional live-health cases skipped; isolated Chrome desktop
  and mobile viewport, synthetic API/provider fixtures. This is not a physical-device test.
- `pnpm build`: passed, including Expo web production export.
- Actual personal Supabase: TLS verification passed using owner-provided CA; both migrations
  applied to previously empty app schema; private `chat-files` bucket created with 20 MiB cap;
  synthetic upload/download/public-denial/cleanup passed. `/health/ready` returns database/queue ok.
- API rejects unauthenticated profile access with 401.
- iOS CocoaPods installation succeeded. Simulator compile failed in ExpoModulesJSI on Xcode
  26.2 with `sending 'slot' risks causing data races`; upstream issue #52754. No workaround
  applied; native iOS verification remains blocked pending a compatible toolchain/dependency.
- Android `:app:assembleDebug`: passed (Gradle 9.4.1, JDK 17, local Android SDK). APK generated in the ignored native build directory. No emulator/device or native login smoke was performed.

Local API, worker, and web were started for the owner's interactive login at localhost:8081.
`.env`, the supplied certificate and generated native directories are ignored by Git. No
secrets were printed or committed. No real email/calendar operation, store submission,
public deployment, commit or push was performed in this continuation.

Remaining work: owner verifies Google login and adds OpenRouter key through the app; investigate
any resulting real-provider issue; audit OpenAPI success/error responses; extend callback,
approval/file browser and process-crash coverage; finish native builds, accessibility, usage UI,
backup/restore exercise and acceptance matrix. Do not mark the full MVP complete.

## T13 — Sidebar refinement — 2026-11-10 (uncommitted)

Replaced the centered conversation-history dialog with a full-height left drawer on narrow
screens and a 280 px sidebar / 72 px collapsible icon rail on desktop. Added a compact
New chat action, search focus shortcut, recent-chat rows, and bottom-anchored settings/profile.
History pagination, search, selection and new-chat navigation keep their existing API behavior.
The mobile drawer closes on its menu button, backdrop, Escape (web), native back, and selection.
No duplicate Conversations/AI Chat headers or large primary sidebar button remain.

Checks: `pnpm typecheck` and `pnpm lint` passed; browser suite passed 8 scenarios with
2 optional API health checks skipped. Targeted sidebar scenarios also passed in dark mode
on desktop and mobile web; synthetic screenshots were visually inspected. Native code is shared,
but this sidebar change has not been exercised on a physical device. No API/schema/credential
changes or external provider actions were needed. The owner separately reported successful
live Google sign-in; OpenRouter generation remains unverified.

Next: continue the outstanding T13/T14 acceptance and platform checks recorded above.

## T13 — Automatic sidebar expansion — 2026-11-10 (uncommitted)

The desktop web sidebar now starts as a 72 px rail, expands on mouse hover and collapses on
pointer exit. Hover expansion overlays the chat without moving its content. The menu pins or
unpins the 280 px sidebar; focused search keeps the temporary panel open until focus leaves.
Touch/mobile navigation retains the explicit drawer controls.

Checks: client typecheck and workspace lint passed. Two targeted Playwright scenarios passed
(desktop and mobile web), including hover/exit, pinning, stable chat position, search focus
retention and mobile dismissal. No backend, provider or credential changes.

## T13 — Sidebar motion — 2026-11-10 (uncommitted)

Added 240 ms eased web width transitions to the sidebar and its pinned layout width.
Hover expansion remains an overlay without chat movement. Expanded search/header content
keeps a fixed width and is clipped during the transition to avoid text wrapping. The transition
tracks `prefers-reduced-motion` changes and is disabled for that preference.

Verification: client typecheck and workspace lint passed; both targeted desktop/mobile-web
sidebar scenarios passed after waiting for animated widths. No native or backend changes.

## T03 — Default conversation model — 2026-11-10 (uncommitted)

New conversations default to `google/gemini-3.8-flash` when the creation request omits
`model_id`. An explicitly supplied model still takes precedence; existing conversations
are not migrated. The shared creation schema also exposes the default in generated OpenAPI.
This change does not add image/document modalities to the existing transport.

Verification: workspace typecheck and lint passed; 27 unit tests passed. Direct schema
checks confirmed the default for an empty body and preservation of an explicit model ID.

## T13 — Gemini-inspired visual theme — 2026-11-10 (uncommitted)

Reworked shared light/dark theme tokens, sidebar hover/selection surfaces, pill buttons,
fields and cards. Chat now uses a quiet borderless header, blue greeting typography,
rounded message bubbles and a 28 px composer on a neutral surface. Brand remains AI Chat.
Native status-bar appearance now follows the theme explicitly instead of checking a hardcoded
background hex value. Existing chat and settings actions retain their behavior.

Verification: client typecheck and workspace lint passed; browser suite passed 8 scenarios
with 2 optional health cases skipped. Desktop light/dark and mobile drawer screenshots used
synthetic data and were visually inspected. Physical native devices were not exercised.
No provider, database or credential changes were required.

## T09/T13 — Photo and Word questions, familiar chat layout — 2026-11-10 (uncommitted)

Owner scope: attach photos and Word documents, ask questions about their contents, and make
navigation/composition familiar to Gemini users. This section supersedes the earlier text-only
attachment and home-route descriptions.

Implemented:

- JPG/JPEG/PNG/WebP/GIF and DOC/DOCX selection in the shared client; existing PDF/TXT/MD retained.
- Actual isolated photo decoding, orientation correction, metadata stripping and bounded resize.
  Legacy Word DOC extraction uses a pure Node parser; DOCX preserves basic table boundaries.
- Files become ready only after validation/extraction. Composer and history display filename,
  type/status, errors and private photo thumbnails. Sending waits for ready attachments.
- Worker hydrates owner/chat-scoped attachment references immediately before model requests:
  Word text enters context, photos enter real image_url parts. Checkpoints retain references,
  not base64 payloads or signed URLs. Deletion and cross-owner/cross-chat isolation are checked
  on every hydration, including when a normalized image is cached inside a run.
- Catalog image-input metadata gates photo questions; text-only models fail before inference.
- Home now has greeting, immediately editable composer, attachment action and suggestion chips.
  First send/upload creates the conversation; allocation is shared by concurrent composer actions.
  New chat returns to a fresh draft. Model and Tools sit by the round send button; settings opens
  from the profile avatar. Existing history, hover sidebar and light/dark themes remain available.

Evidence on Node 26.13.0, isolated PostgreSQL 15 and synthetic fixtures:

- Workspace typecheck and lint passed; web production export passed.
- Unit tests: 32 passed, including actual photo decode/resize, invalid files, DOCX tables,
  a locally generated synthetic binary DOC with Unicode, and provider input modality parsing.
- Integration tests: 21 passed, including actual file-processing jobs, model image payload,
  Word context without tools, no binary checkpoint persistence, account/conversation isolation,
  deletion and rejection of photos for a text-only model.
- Browser suite: 10 passed, 2 optional health cases skipped; desktop and mobile web both select
  photo and Word attachments from the start screen, render cards/thumbnail and submit both IDs.
  Browser/provider calls use explicit synthetic fixtures; this is not live vision verification.
- Synthetic screenshots of desktop/mobile, light/dark and attachment composition were inspected.
- Actual local API /health/ready returned database and queue ok. The watch worker restarted with
  the new adapters. No paid OpenRouter generation, real mail/calendar action or remote schema
  change was performed. No commit/push/deployment was performed.

Limits: 20 MiB/file, five attachments/message; 40 MP/photo, 2048 px model image, five most
recent distinct photos in model context; GIF first frame. No HEIC, Word embedded-image/layout
reconstruction, document editing/export or Google Docs link access. These are documented in
SETUP and UX_SPEC. Native device behavior and a live model answer about an attachment remain
unverified. Prior iOS toolchain blocker remains. Full MVP readiness is still not claimed.

Final picker refinement: open the file picker in the user's click gesture, before awaiting
conversation allocation. Cancellation/oversize rejection does not create a chat. The final
photo+Word browser scenarios passed on desktop and mobile after this refinement; client
typecheck and lint passed.

## T09 — Live Gemini photo and Word verification — 2026-11-10

Explicit owner authorization: use the supplied limited test OpenRouter key for real attachment
inference. The key was read from a mode-0600 temporary file, never added to repository files,
logs or the owner's existing application account. Two real requests used
`google/gemini-3.8-flash`, with no tools, under a fresh synthetic Supabase Auth identity.

Both checks traversed the running authenticated API, encrypted credential slot, private signed
upload, actual pg-boss file-processing worker, run queue, attachment hydration, and OpenRouter.
No production mock or injected model result was used. Filename and prompt did not contain
any of the expected control values.

| Input                | Contents known only from the attachment                           | Actual Gemini answer             | Result |
| -------------------- | ----------------------------------------------------------------- | -------------------------------- | ------ |
| `attachment-01.png`  | Printed random code `V-D5916104`, 3 red circles, 2 blue squares   | All three values exactly matched | passed |
| `attachment-02.docx` | Random code `D-25264CB0`, budget 439 EUR, responsible person Лена | All three values exactly matched | passed |

Provider-reported usage (application marks cost as estimated):

- Photo: 1,207 input / 170 output tokens; USD 0.00154275.
- Word: 242 input / 262 output tokens; USD 0.001164.
- Combined: USD 0.00270675, approximately USD 0.0027.

Cleanup succeeded: test OpenRouter credential deleted through the API, both private uploaded
objects removed, synthetic Auth identity deleted, and local temporary key file removed.
Application-account deletion is queued; metadata tombstones remain until signed-upload links'
two-hour expiration to preserve the cleanup invariant. Existing personal account/key were not
changed. No email was sent; an admin-generated test sign-in link was verified locally.

This establishes live photo understanding and DOCX content reading. Legacy DOC decoding has
actual binary-fixture coverage but was not sent in a paid live request. Native device acceptance,
HEIC, embedded Word images and document editing/export retain their previously stated limits.

## T14 — Hosting preparation — 2026-11-11 (not deployed)

The owner explicitly authorized deployment to the existing VPS. Prepared a dedicated chat
hostname, a production web export, private environment staging, separate API/worker systemd
units with memory limits, isolated runtime bootstrap and a release installer that preserves
pushbot. API supports a loopback host bind and graceful signal shutdown. Instructions are
in DEPLOYMENT.md. Local environment and existing encrypted credentials were preserved.

Checks passed: API typecheck, workspace lint, both deployment shell syntax checks and local
Caddy validation in an isolated official Caddy container. Production web export passed and
configured server secrets were absent from its assets. Release archive prepared without `.env`
or node_modules; Linux dependencies are to be installed on the target.

External blocker: root SSH at the supplied address is reachable, but the standard and personal
keys are rejected. Work identities were not used. Asked the owner to add the personal public
key via the provider console. No remote operating-system state, service or app configuration
was changed. Hosted Supabase redirect URL configuration and actual HTTPS/service checks
remain pending access. Do not report the site as published.

## T14 — VPS hosting activated — 2026-11-11

Published `https://chat.72-56-89-122.sslip.io`, release `20261111T095526Z`, on the
owner-authorized existing VPS. Personal SSH identity only. Caddy's old pushbot host and the
bot's inactive/disabled state were preserved; no extra public application port was opened.
The API binds 127.0.0.1:3001. Dedicated systemd API and worker services run unprivileged,
start on boot and restart on failure, with memory limits. Node/pnpm live under an isolated
app toolchain. Installed the missing Ubuntu libatomic1 dependency. Existing Supabase data
and encryption keyring were retained; no schema migration was needed.

Observed production checks:

- Trusted HTTPS, web/callback/deep-link routes 200, readiness database/queue ok.
- Anonymous /v1/profile 401, private /.env 404.
- Real Google SSO completed in the in-app browser and returned to the hosted home screen.
  Owner configured the new Supabase redirect/site URLs.
- Local worker watcher stopped. Through the public API, synthetic photo PNG and actual
  legacy Word DOC uploads were processed to ready solely by the VPS worker. Synthetic
  files/Auth identity removed and application metadata queued for TTL-safe cleanup.
- Initial API/worker memory approximately 69/60 MiB, zero restarts; 432 MiB available out
  of 894 MiB. Current load is a smoke check, not a concurrent-user load test.
- Production web export, secret-value scan, API typecheck, lint, shell syntax and local/remote
  Caddy validation passed. Separate private environment installed root:root 0600.

A successful hosting milestone does not complete all MVP acceptance: iOS toolchain/native
checks, optional Tavily and Gmail/Calendar setup, operational restore drill and the previously
recorded remaining scenarios still apply. No paid resource was created, no paid model request
was made for hosting verification, no work credentials were used, and no Git push was made.

## T13 — Compact response actions — 2026-11-11 (published)

Replaced text Copy and the full-width Retry button with a compact outlined SVG toolbar under
assistant messages: good/bad response, retry, share, and more. Copy is in the more menu;
user messages have a copy icon. Retry remains restricted to the latest terminal response
and still requires confirmation before a new paid attempt. Empty/partial results retain the
appropriate enabled/disabled state. Share uses the OS/web share sheet where available and
copies only the response text as the web fallback; it does not create a public conversation URL.
Reactions are stored on the device under the signed-in account/message ID, with no analytics
transmission or claimed cross-device synchronization. Hover labels and accessible toggle states
are provided. Added the Expo-compatible react-native-svg dependency (15.16.0); native apps
need a rebuild to include it. No native build/smoke is claimed for this change.

Client typecheck, workspace lint and production web export passed. Two browser scenarios
(desktop/mobile web) verified compact width, reaction selection, copy menu, retry confirmation
and clean browser console. Synthetic screenshots were inspected. Excluded the gitignored
.local deployment staging tree from source lint checks.

Published frontend-only release `20261111T102344Z` with a successful secret-value scan.
The web symlink was changed atomically and old hashed chunks were preserved for open tabs.
API/worker were not restarted. Public readiness stayed ok. The updated toolbar was visibly
verified under the owner's existing response on the actual HTTPS site. No paid model request,
external share, schema migration or Git push was performed.

## T13 — Direct copy, motion and Fool loaders — 2026-11-11 (published)

Owner-requested revision supersedes the earlier reaction/more-menu toolbar. Removed ratings,
reaction persistence and the more menu; copy is directly accessible beside retry/share.
User copy now lives below and outside the message bubble. Action icons are 18px with 36px
hit targets; sidebar icons are smaller, with subdued idle opacity and hover feedback.

Added gentle web transitions for controls, message/attachment entry, tooltips and dialogs.
The composer suppresses only its textarea's inner focus outline and replaces it with an outer
animated multicolor conic border. Other focus indicators remain intact. Native composer uses
an animated SVG border. Shared loading indicators now use original vector artwork inspired
by The Fool (traveler, cliff, dog, sun and white flower), with a rocking card and orbiting stars.
Upload/file-processing states also use the card. Browser/native reduced-motion preferences
stop the decorative motion and preserve a static focus boundary. Native code typechecks,
but no native device/build acceptance is claimed.

Checks: client typecheck, workspace lint and production web export passed. Existing desktop
and mobile-web browser scenarios passed (10 tests; 2 environment-gated live-health skips).
A new loading/reduced-motion scenario initially missed model query parameters in its mock
route; corrected the route and reran both projects successfully (2 tests). Screenshots of the
loader and focused composer were inspected. The controls scenario verifies direct copy,
absence of ratings/menu, user-copy geometry, clean browser console and inner outline removal.
No model request or external sharing was performed for this UI revision.

Published frontend-only release `20261111T104706Z` after a production secret-value scan.
Previous chunks retained and symlink switched atomically; backend services not restarted.
Public readiness reports database/queue ok. Actual hosted controls, copy placement and
multicolor composer border were visually verified. No commit or push was performed.

Context behavior confirmed from runtime code: same-chat persisted user/assistant turns and
available attachment references enter subsequent model requests. New chats have independent
context. There is no cross-chat memory or automatic compaction; oversized input fails with
CONTEXT_LIMIT. This is existing behavior, not a change made in this UI task.

## T13 — Markdown table rendering — 2026-11-11 (published)

Fixed the owner's gRPC comparison rendering as sequential paragraphs. markdown-it already
parsed tables; our renderer discarded table/row/cell boundaries. It now renders a table with
consistent column widths, header shading, borders, inline emphasis/code, column alignment,
and horizontal scrolling on narrow screens. Added recursive list/blockquote rendering to
preserve ordered-list starts, nested lists and quotations. Headings retain level sizes.
HTML remains disabled, external Markdown images omitted, and links restricted to HTTP(S).
Existing saved replies are rendered correctly after refresh without another model request.

Checks: client typecheck, workspace lint, production export and secret-value scan passed.
Full desktop/mobile-web suite: 14 passed, 2 environment-gated API-health skips. New synthetic
case verifies table rows/cells/header alignment, actual same-row column geometry, mobile
horizontal overflow without whole-page overflow, numbered/nested lists, unsafe-link rejection
and fenced-code controls. Screenshots inspected. Native uses shared RN layout and typechecks;
no native device smoke/build is claimed. Frontend release `20261111T110052Z`; runtime unchanged,
old hashed chunks retained, no backend restart, migration, paid request, commit or push.

## T13 — Tarot journey and Russian/English UI — 2026-11-11 (published)

Replaced the single-card loader with original vector artwork for all 22 major arcana (0–XXI),
progressing through a gentle overlapping card draw/crossfade. It is decorative, not a progress
percentage. Added six low-opacity drifting home-only cards with a 28-second return cycle,
pointer-transparent and hidden from assistive technology. The composer now keeps a moving
multicolor border while unfocused, with stronger focus. Reduced-motion settings use static
artwork; card animations pause when the app/tab is hidden. No external raster assets used.

Added centralized English/Russian UI chrome translations, accessibility labels and placeholders.
Expo Localization 58.0.5 supplies device language/region; supported language preferences win,
then RU region fallback, otherwise English. No IP lookup/GPS permission. Profile → Region →
Language offers Automatic / Русский / English. Choices persist in profiles.locale and sync
across sessions/devices. API DTO now returns the stored locale rather than a hardcoded English
value. Migration 0003 changes only the default for new profiles and adds supported-value
validation; existing language values are preserved. An attempted bulk conversion of old English
values to Automatic was rejected by automatic approval review; it was removed, not bypassed.

Model output and document text remain in their original language. File/model names and action
payloads are preserved. Repository documentation remains English. Native configuration lists
both languages and includes Expo Localization; native apps need rebuilding. No native runtime
or store acceptance is claimed. Fixed an existing empty-string child warning on Settings found
while visually checking the language switch.

Validation:
- pnpm typecheck and pnpm lint: passed across the workspace.
- pnpm test: 35 passed, including preferred-language/region fallback and locale contract checks.
- Browser regression: 14 existing/Markdown scenarios passed, 2 environment-gated health skips.
  New locale scenario initially exposed a missing web aria-checked attribute; fixed and reran.
  Targeted language + tarot cases: 4 passed across desktop/mobile web; language/clean-console
  scenario rerun after warning fix: 2 passed. Tests check auto Russian, explicit English overriding
  device locale, persistence after reload, returning to auto, always-visible composer border,
  loader advancing from Fool to Magician and static reduced-motion behavior. Screenshots inspected.
- API locale integration against the configured database: 1 passed using an isolated synthetic
  profile, removed in teardown. Verified auto default, ru/en/auto reads across server instances,
  unsupported-language rejection and stale-version protection. No paid provider request.
- Production web export and private-secret-value scan passed. Expo public config resolves.

Published runtime + web release `20261111T111852Z`. Runtime reused unchanged production
backend dependencies and overlaid only server DTO, shared schema and migration changes.
Migration was already applied; remote idempotent migration returned no pending files.
API/worker restarted successfully; public readiness reports database/queue ok. Static symlink
switched atomically with old chunks retained. Live Russian UI/profile save and the home design
were verified; the pre-existing personal English preference was restored after the smoke check.
Git publication was explicitly requested by the owner after completing this update.

Live browser SSO was refreshed during the final smoke check and returned successfully to the
hosted home screen with the restored English preference. Russian and English homepage previews
were captured locally and are not included in the public repository.

## T13 — Composer note, toasts, sign-in cards, sidebar icons, smoother answers — 2026-11-11

Owner UI polish. Published as frontend-only release `20261111T131936Z`. Runtime stays `20261111T111852Z`. The static symlink was switched atomically and the previous web release was kept. API and worker were not restarted. Public readiness reports database and queue ok. The hosted sign-in screen shows the tarot cards and the moving Google button border.

- The OpenRouter balance note under the composer is centered and uses a slightly darker quiet color.
- Save and copy confirmations render as a top-right toast in the app surface, with the greeting accent.
- The sign-in screen uses the same drifting tarot cards as a new chat.
- Sidebar chat, new, and settings marks are drawn icons. The narrow-screen history button uses the same menu mark.
- A streaming assistant reply reveals text in small steps, then catches up. Reduced motion shows the full text at once.
- Shared buttons, the new-chat control, suggestion chips, and language choices use the parchment, gold edge, and ink colors. Danger actions stay red.
- The Google sign-in button has the same moving color border as the composer, drawn thicker so it stays visible on the dark page.

Checks: client typecheck and eslint on the touched files passed. `smooth-text` unit test passed.
Desktop Playwright: Google sign-in, one persisted answer with the copy toast, and the Russian home
scenario passed against synthetic fixtures. Sign-in cards and the expanded sidebar chat icon were
visually checked locally. No provider call or schema change. Commit `6138610` is on `origin/master`.

## T13 — Denser cards, chat actions, faster composer — 2026-11-11

Published as frontend-only release `20261111T135627Z`. Runtime stays `20261111T111852Z`.
The static symlink was switched atomically and the previous web release was kept. API and
worker were not restarted. Public readiness reports database and queue ok. The new layout
bundle includes the thinking line and the smaller composer controls.

- Wide screens show more drifting tarot cards.
- Each chat row can be renamed or deleted through the existing conversation API.
- A sent message appears before the server accepts it. A chosen file shows its name immediately, and the attach control stays the same size.
- Model steps collapse into one shimmering Thinking line and open into a short list. They are no longer repeated as large cards under the answer.
- Attach, tools, model, and send are smaller, transparent, and outlined in the moving colors.

Checks: client typecheck and eslint on the touched files passed. A synthetic browser session confirmed the denser home cards, the 32px transparent composer controls, a collapsed Thought line that opens the tool list, and the rename/delete row menu. The file-picker timing could not be driven by the automated picker. No provider call or schema change. Commit `67b14e7` is on `origin/master`.

## GitHub web deploy — 2026-11-11

A dedicated deploy key can log in to the VPS as root. Its private half is stored as the `SSH_PRIVATE_KEY` Actions secret. `deploy/publish-web.sh` switches the static release and does not restart the API or worker. `.github/workflows/deploy-web.yml` builds the web client after CI succeeds on `master`. The other Actions secrets are `SSH_HOST`, `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_SUPABASE_URL`, and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Server secrets stay in `/etc/ai-chat/server.env`. Client typecheck on CI was failing because React Native's types omit web hover state and CSS width transitions; `apps/client/src/react-native.d.ts` adds those fields. Local client typecheck passed after that change. CI run `43041714287` then passed, and Deploy web run `43041953787` published `/srv/ai-chat/releases/20261111T144829Z`. Public readiness still reports database and queue ok. API and worker were not restarted.

## T15–T19 — Functional expansion — 2026-11-11 (in progress)

Owner requested all eight main and five additional proposals. Scope and acceptance are recorded
in EXPANSION_SPEC.md. Existing foundation inspected; Git working tree was clean. Context Engine
is unavailable in this session, so source inspection uses rg and direct reads. No deployment,
provider writes, paid model request, commit or push is part of this implementation pass.

## T15–T19 — Implemented workspace expansion — 2026-11-12 (local, unpublished)

Implemented T15: migration 0004, forced RLS/composite ownership, project CRUD and editable memory,
explicit ready-file shares/revocation, opt-in conversation membership, owned message search with
snippets/context links, non-destructive message-edit branches and reviewed context-note boundaries.
Original messages remain intact. Conservative long-context warnings offer review before overflow.
Project material is re-read before model requests and remains untrusted data. Shared-file removal
cancels active consumers; original-chat purge clears cross-chat source FKs/excerpts. Account purge
removes all new owned records. No automatic paid summarization is introduced.

Implemented T16: persisted editable documents, optimistic versions and immutable revisions,
verified UTF-16 range replacement, Markdown/escaped HTML export, model-assisted revision drafts,
and response save/Explain/Shorten/Check controls. Desktop uses a side dock; narrow screens use a
full working panel. Private draft handoffs are one-use/account-bound memory, cleared on account
change/sign-out, and are never put in URLs. Export shares text through native Share and downloads
files on web. Native runtime has not been exercised.

Implemented T17: editable workflow starters for meeting preparation, research comparison, daily
planning and weekly review; research-mode runtime instructions; claim citations open persisted
source evidence with excerpts/retrieval dates; PDF downloads retain actual page fragments.
Revising an action validates strict tool arguments and the current grant, cancels the old proposal,
preserves an audit record/expiry, replaces the continuation's arguments and requires fresh approval.
Concurrent confirmations execute only the revised action once in synthetic tests.

Implemented T18: decimal catalog-price estimates, per-run caps checked/reserved before every
model submission, unknown-price refusal for capped work, exact aggregation of confirmed provider
usage (including scientific-notation decimal inputs) and unknown-total preservation. Estimates and
actual provider charges remain separate. Daily/weekly schedules use local wall times/IANA zones,
DST-gap skip/fold deduplication, occurrence-scoped idempotency plus durable run reconciliation,
pause/delete/history and persisted completion/failure/approval notices. Missed periods coalesce.
Primary-calendar slot suggestions respect duration, buffers, working hours and timezone and never
guess attendees' availability. A selected slot prepares a draft; writing still requires approval.

T19 automated verification: commands/results are recorded in verification/WORKSPACE_EXPANSION.md.
Initial checks ran on shell Node 24.13.0; final checks were deliberately repeated with the pinned
Node 26.13.0 / pnpm 12.18.0. Tests use a disposable localhost PostgreSQL 15 database and synthetic
keys/OAuth/model/tool/storage fixtures, with business operations under app_api/app_worker roles.
No real model generation, email, calendar mutation, deployment, paid provisioning, commit or push.

Issues found and fixed during validation: a deletion-path patch regression; test fixtures using the
wrong scripted-model call shape; synthetic tests exhausting their own per-minute run quota; an
incorrect dialog selector and hidden Expo-screen locator; raw text arrays in RN buttons; source
cleanup after cross-chat file sharing; partial usage being mistaken for a fully confirmed total.
Offline dependency installation lacked a local tarball; an approved install restored dependencies
and linked only the already-existing internal runtime package into API. No new external dependency.

External configuration/remaining limitations: real-provider journeys require authorized sandbox
OpenRouter/Tavily/Google credentials and test accounts; no real writes were used as evidence.
Native iOS/Android builds/smoke and original release/restore gates remain unverified. Notifications
are in-app, context compression uses a reviewed note, exports are Markdown/escaped HTML, and PDF
page opening depends on the platform viewer. Existing quotes remain in historical answers when a
source file is deleted. Budget checks guard estimates and do not guarantee provider billing.

Next task: T19 native/live acceptance and owner-reviewed deployment. Apply migration 0004 only
when preparing an authorized target release; this pass migrated the disposable test DB only.

Final results on Node 26.13.0 / pnpm 12.18.0: typecheck passed, lint passed, 45 unit tests passed,
35 integration tests passed, 26 browser tests passed with two opt-in live-health skips, production
web build/export passed, and git diff --check passed. Synthetic desktop/mobile screenshots were
visually inspected after the dynamic-button/rendering fix. Full evidence and limitations are in
verification/WORKSPACE_EXPANSION.md. New functionality is implemented with automated evidence;
T19 remains live/native/release-blocked, not a production-readiness claim.

## T19 — Review regressions and shared styling — 2026-11-12 (local, in progress)

Owner requested fixes for all six review findings and a visual consistency check. Implemented:
weekly DST-gap search across a skipped week and isolated invalid schedules; atomic pause/delete
checks inside run creation; paused-before-limit filtering; owner-scoped deletion of projects with
soft-deleted chats; unchanged/omitted calendar PATCH preservation; paginated project-document
listing/reading with version/ownership checks and source references (migration 0005).

Schedule maintenance now has a separate worker timer and pending quota-delayed periods coalesce.
The existing chat model catalog renderer is shared with schedules. Workspace navigation and
selected controls reuse Settings colors/outlines, editor/response secondary actions are quieter,
and layout is checked on desktop/mobile in both themes. Native runtime and live providers remain
outside this local verification. No deployment, real provider write, commit or push is authorized.

Initial new checks: 19 expansion API/runtime integration scenarios passed on disposable
PostgreSQL 15 with synthetic provider/storage/Auth fixtures. A visual test initially selected two
Settings buttons on desktop; scoped it to the header. Shared proposal-form helpers were moved
to contracts after API typechecking correctly rejected importing client CommonJS sources.
Current typecheck passes; final full checks and screenshot evidence are recorded below when done.

T19 correction results: all six review regressions now pass. Final Node 26.13.0 / pnpm 12.18.0
checks: typecheck and lint passed; 48 unit tests passed; 41 integration tests passed (19 expansion
scenarios) on disposable PostgreSQL 15; 36 desktop/mobile browser tests passed with two optional
live-health skips. Production web build/export and git diff --check passed. Shared Settings versus
workspace screenshots were visually inspected in light/dark desktop/mobile layouts; the final
workflow-label cleanup refreshes six focused visual scenarios. Evidence is in
verification/WORKSPACE_EXPANSION.md. Migration 0005 and two scoped project-document read tools
are new; account/document/source deletion paths are covered. All providers and Auth/Storage
cleanup are synthetic in these checks. No deployment, production migration, commit or push.

Next task remains T19 native/live acceptance and owner-reviewed release. Do not repeat the six
fixed defects as unresolved findings; retain the regression scenarios when editing these paths.

## Git publication — 2026-11-12

Owner explicitly requested commit and push of the expansion and review fixes. Publishing to
`codex/workspace-expansion`; `origin/master` has newer independent UI changes and an automatic
web deployment workflow. This branch preserves both histories without changing master or
triggering its deployment. The verification evidence above applies to this branch before integration with master.

## Merge with master UI — 2026-11-12

Merged `origin/master` into `codex/workspace-expansion`. Workspace tools, citation evidence,
quiet actions, and source cards stay, together with the thinking trace, optimistic send,
parchment buttons, and smooth assistant text.

Checks: `tsc --noEmit` passed in contracts, database, integrations, agent-runtime, services, api,
worker, and client. ESLint passed on `chat.tsx`, `markdown.tsx`, and `ui.tsx`. `vitest run` passed
49 tests. Node v24.2.0; the pinned pnpm 12.18.0 shim returns ENOEXEC on this machine, so
`pnpm typecheck` itself was not the runner. Integration and browser suites were not rerun.

## Secondary screens as dialogs — 2026-11-12

Settings, the OpenRouter key, Gmail/Calendar connections, account deletion, and the workspace
open in a dialog over the current chat. Old URLs redirect to `/?panel=...` and keep a document
id. Google sign-in, `/auth/callback`, and `/auth/integration` are unchanged. Creating a project
stays the form on the Projects tab inside the workspace dialog.

Checks: client `tsc --noEmit` passed. ESLint passed on the touched client files. Playwright
desktop scenario for settings, Gmail/Calendar, and typed account deletion passed against a
synthetic API. Node v24.2.0. The full browser suite was not rerun.

## Cool chrome, parchment on the cards — 2026-11-12

Shared buttons, the new-chat control, suggestion chips, and language choices use the cool
surfaces and blue accent. Parchment and gold remain on the tarot artwork and the loader.
Client `tsc --noEmit` and ESLint on the touched files passed. The already-running web server
was still serving the previous parchment button colors, so this pass was not rechecked in that
browser session.

## Header tools and quieter dialogs — 2026-11-12

Work tools and Projects & tasks sit in the chat header beside the profile control. The work-tools
sidebar closes with a close control, not a selection-styled button. Dialog sections use a heading
and an information control instead of nested bordered cards. Buttons are shorter. A missing server
route now says the server does not support that request yet. `origin/master` still has no
workspace routes, so a client of this branch talking to that API cannot load projects until the
API is deployed. An empty or non-uuid document parameter no longer requests `/v1/documents/`.

Checks: client `tsc --noEmit` passed. ESLint passed on the touched client files. Playwright desktop
passed workspace persistence, work tools, settings and account deletion, long-context advice,
Russian workspace navigation, and opening a document citation. Node v24.2.0. The full browser
suite was not rerun. No local API was listening on port 3001, so this was not checked against
the hosted server.

## Composer, settings density, and context copy — 2026-11-12

The composer grows with the draft up to 200px. Quiet and secondary buttons keep a border and a
raised fill so header and settings actions stay visible. Calendar timezone is a dropdown and saves
on change. Settings puts the account, key actions, and the connections/data actions on rows.
The context note explains the cutoff in words and no longer asks for a message sequence. The
workspace “server does not support that request” text is still the 404 from an API without the
workspace routes; this branch has the routes, and the published master API does not.

Checks: client `tsc --noEmit` passed. ESLint passed on the touched client files. Playwright desktop
passed settings, the context-note sidebar, and Russian workspace navigation. Node v24.2.0.

## T13 — ChatGPT UI/UX redesign — 2026-11-12

Replaced the Gemini/tarot presentation with the owner-approved ChatGPT UI Kit direction while
preserving existing client behavior and server contracts. The client now uses shared monochrome
light/dark tokens, a 60/260 px responsive sidebar, a compact header, a floating composer,
borderless assistant responses, restrained user bubbles, responsive dialogs, neutral skeletons,
inline activity marks, compact attachments, and consistent settings/workspace surfaces. Desktop
hover expansion still overlays chat without moving it; pinning, search focus retention, mobile
drawer dismissal, streaming/reconnect, optimistic send, files, tools, approvals, sources,
workspace, localization, reduced motion, and accessibility states remain intact.

Removed the three tarot implementation files and all runtime references. No endpoint, database
schema, provider behavior, dependency, or unsupported Figma capability was added. Voice and image
generation remain outside scope. The updated UX contract records the new visual direction.

Verification on Node v24.2.0:

- Client `tsc --noEmit`: passed.
- ESLint on all changed client and browser-test files: passed.
- Unit suite: 49 passed across 14 files.
- Full Playwright desktop/mobile-web suite: 36 passed, 2 opt-in live-health checks skipped.
- Targeted post-adjustment attachment scenarios: 2 passed.
- Production Expo web export: passed.
- `git diff --check`: passed.

The first sandboxed browser run could not launch Chrome because process control was denied; the
same full suite passed outside that sandbox. No native device/build smoke, provider request,
deployment, production migration, commit, or push was performed. T19 native/live acceptance and
owner-reviewed release remain the next task.

Follow-up browser comparison against the current public `chatgpt.com` found that the first dark
palette was too light. Computed production styles use #000000 for the canvas/sidebar, #212121 for
the composer, and a 15% white sidebar border. The client tokens and visual assertions now match
those values. Eight focused desktop/mobile browser scenarios for the sidebar, localized home,
workspace themes, and Russian workspace styling passed after the correction.

The follow-up parity pass inspected the current anonymous ChatGPT composer and attempted two
neutral prompts. Both public generations ended with ChatGPT's own “Chat stopped unexpectedly”,
including one retry, so no authenticated successful-response state is claimed as live evidence.
The client now matches the observed 52–60 px one-row composer geometry, 768 px content column,
compact suggestion pills, 44 px circular send/stop controls, 18 px user bubble, role-label-free
message layout, desktop sidebar divider, bounded mobile action menu, and rounded error state.

Post-pass verification on Node v24.2.0: client `tsc --noEmit`, ESLint on the touched client and
browser-test files, 49 unit tests across 14 files, 36 Playwright desktop/mobile-web scenarios
with 2 opt-in health checks skipped, production Expo web export, and `git diff --check` passed.
The final sidebar-menu regression passed separately on desktop and mobile after adding viewport
clamping and a 44 px action target.

The motion follow-up inspected the current public ChatGPT CSS and matched its loading/streaming
behavior: skeletons now shimmer from -100% to 250% over 1.4 seconds on web and native, streamed
text reveals the newest short segment without breaking citations or long unspaced scripts, and
drawer, dialog, message, attachment, composer, button, and toast transitions use the same short
restrained timing. The mobile drawer now animates both entrance and exit while remaining mounted
for dismissal. Reduced-motion disables decorative movement without hiding toast content.

Verification: client `tsc --noEmit`, ESLint on all motion-related files and browser tests,
50 unit tests across 14 files, 36 Playwright desktop/mobile-web scenarios with 2 opt-in health
checks skipped, production Expo web export, and `git diff --check` passed. The drawer regression
also passed separately on desktop and mobile after the final lifecycle adjustment.

The dropdown/menu parity pass matched ChatGPT popover motion: context menus scale in from 0.86 over 0.22s with a 20 px radius and soft shadow, selection lists use borderless hover/selected rows with checkmarks, Choice chips share the same soft selection surface, and timezone picking uses the same animated dialog list on every platform. Reduced-motion still collapses decorative transitions without hiding content.

## T13 — ChatGPT Web UI/UX alignment (merge with origin) — 2026-11-13 (local)

Merged `origin/codex/workspace-expansion` (including `.github/workflows/deploy-web.yml`,
`deploy/publish-web.sh`, `api.ts`, `upload.ts`, `motion.ts`, `react-native.d.ts`, and `toast.tsx`)
with local commit `bd8409a` ("redesign"):

- Kept the owner-approved graphite dark (`#212121` / `#181818` / `#303030`) and light (`#ffffff` /
  `#f9f9f9` / `#f4f4f4`) ChatGPT palettes and brand string `"it's kawasaki, bitches"`.
- Replaced Tarot background, Tarot card loader, and rainbow conic-gradient composer border with
  ChatGPT-style pulsing thinking dot, streaming cursor, circular ring spinner, single-line 52 px
  pill composer that expands to multiline on wrap/attachments, message/menu/popover/drawer
  entrance animations, hover action reveal, and custom scrollbars (`web-effects.web.tsx`,
  `composer-frame.tsx`, `fool-spinner.tsx`).
- Added crisp SVG icon set (`chatgpt-icons.tsx`), date-grouped sidebar with hover/active `···`
  rename/delete menu, centered `SearchModal` (`Cmd/Ctrl+K`), two-column `SettingsModal`, top-left
  floating model dropdown popover, syntax-highlighted code blocks, inline user message editing,
  icon-only assistant action toolbar (`Copy`, `Retry`, `Share`, `···`), and persistent-sidebar
  `/workspace` layout.

Checks on Node 26.13.0 / pnpm 12.18.0 (synthetic API/provider fixtures; no live OpenRouter/Google
generation, no native device test, no deployment, no push):

- `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`, and `pnpm test:e2e --reporter=list`
  (re-run after merge).

## T13 — UI/UX polish pass (sidebar popover, tools dialog, smooth streaming, skeleton, transient tool pills) — 2026-11-13 (local, uncommitted)

- Sidebar `···` menu (`sidebar.tsx`): renders inside a floating `Modal` anchored beside the
  row (`measureInWindow` with viewport clamping) instead of inline, so opening it never shifts
  conversations downward.
- Tools & conversation dialog (`chat.tsx`, `ui.tsx`): replaced invisible/stretched buttons with
  grouped ChatGPT rows, animated pill toggle switches for `Web research` / `Photos & files` /
  `Gmail` / `Google Calendar`, and clean left-aligned `Conversation files`, `Rename conversation`,
  and `Delete conversation` rows.
- Tool activity pills (`chat.tsx`): rendered as compact inline pills only while the run is active
  (or if a tool ends `unknown`/`failed`) and hidden cleanly once the run finishes with succeeded
  tools.
- Smooth streaming (`chat.tsx`, `markdown.tsx`, `web-effects.web.tsx`, `smooth-text.ts`):
  paced streaming reveal at ~1 char/frame (gentler burst cap `gap / 18`) with smooth post-completion
  catch-up and per-word trailing fade (`splitStreamTail` + `chatgpt-tail-in`) while respecting
  `prefers-reduced-motion`.
- Thinking skeleton (`fool-spinner.tsx`, `web-effects.web.tsx`): added 3 animated shimmer
  response-line skeleton bars (`ThinkingSkeleton`) beneath `Thinking…`.
- Removed the bottom `Sources` panel (`chat.tsx`); inline `[S1]` citation links still open the
  `Source evidence` dialog.
- Disabled `Library`, `Scheduled`, and `Notifications` sidebar items with a `"Coming soon"` hover
  tooltip (`sidebar.tsx`).
- Added account-scoped chat pinning (`pinned-chats.ts`, `sidebar.tsx`, `chat.tsx`, `workspace.tsx`,
  `chatgpt-icons.tsx`) with a `Pinned` section at top and `Pin` / `Unpin` actions in the sidebar
  row menu and conversation dialog.
- Removed the duplicate top-right profile avatar button from chat and workspace headers (`chat.tsx`,
  `workspace.tsx`), keeping profile & Settings at the bottom-left of the sidebar.
- Replaced fixed single-line textarea height with live `scrollHeight` / `onContentSizeChange`
  auto-expansion in a stable unremounted wrapper (`chat.tsx`), preserving cursor/focus when
  wrapping between 1-row and multi-row composer states.
- Added smooth FLIP glide transition (`360 ms cubic-bezier(0.22, 1, 0.36, 1)`) from centered home
  composer to bottom-docked active thread without unmounting the page (`window.history.replaceState`
  on web).

## T06/T08/T13 — Concise prompt, Popular models, switch_model, and generate_image — 2026-11-13 (local, uncommitted)

- Updated `SYSTEM` prompt (`packages/agent-runtime/src/execute.ts`) for concise, concrete,
  zero-fluff default replies (expanding only on complex tasks or explicit detail requests).
- Set default conversation model to `anthropic/claude-haiku-5.5` (`packages/contracts/src/schemas.ts`,
  `apps/client/src/chat.tsx`).
- Added `Popular` (`Самые популярные`) section at the top of `ModelList` (`apps/client/src/model-list.tsx`,
  `apps/client/src/popular-models.ts`) showing the 3 configured preferred models:
  `anthropic/claude-haiku-5.5`, `google/gemini-3.8-flash`, and `openai/gpt-5.4-mini`.
- Added built-in `switch_model` and `generate_image` tools (`packages/contracts`,
  `packages/integrations`, `packages/services`, `packages/agent-runtime`, `apps/worker`):
  - `switch_model`: matches OpenRouter catalog entries by name/ID and updates `conversations.model_id`
    when explicitly requested in chat; client refreshes active conversation metadata on completion.
  - `generate_image`: defaults to `google/gemini-nano-banana-2.1` (with Flash/Mini fallbacks) among
    image-output OpenRouter models (`supports_image_output`), calls OpenRouter `modalities: ['image', 'text']`,
    stores the generated image in private Supabase Storage linked to the assistant message via
    `files` + `message_files`, and renders a large preview in `Attachment` (`apps/client/src/attachment.tsx`).
- Also passed `supportsTools` through `tool_snapshot` (`repo.ts`, `server.ts`, `models.ts`) so
  text-only models never receive tool definitions.

Checks on Node 26.13.0 / pnpm 12.18.0 (synthetic OpenRouter/storage fixtures; no live paid image
generation or live model switch run performed; no commit or push):

- `pnpm typecheck`, `pnpm lint`, `pnpm test` (15 files, 52 tests), `pnpm build`, `git diff --check`: passed.
- `pnpm test:e2e --reporter=list`: 40 passed (`desktop` + `mobile-web`), 2 skipped (live health).

## T13 — Persistent sidebar switching, chat skeleton, modal layering, and brand animation — 2026-11-13 (local, uncommitted)

- Persistent chat switching (`chat.tsx`): tracked `activeId` + `window.history.replaceState` +
  `popstate` on web so switching between chats or starting a new chat updates only the thread area
  without remounting the sidebar or reloading the page.
- Chat loading skeleton (`fool-spinner.tsx`, `chat.tsx`): replaced full-screen `<Loading />` during
  `chat.isPending` / initial `messages.isPending` with inline `ChatThreadSkeleton` inside the thread
  area while keeping the sidebar and header mounted.
- Opaque message popover (`message-actions.tsx`): moved `More message actions` (`···`) menu into
  a viewport-clamped `Modal` (`measureInWindow`) so `RunUsage` and adjacent elements never bleed
  through it.
- Disabled sidebar items (`sidebar.tsx`): strengthened disabled styling (`opacity: 0.38`,
  `cursor: not-allowed`) on `Library`, `Scheduled`, and `Notifications` with `zIndex: 999`
  `"Coming soon"` hover tooltip.
- Top-right header cleanup (`chat.tsx`): removed duplicate `Work tools` and `Projects & tasks`
  header buttons; `Work tools` is accessible inside `Conversation menu` (`···`) and `Projects` stays
  in the sidebar.
- Brand click Easter egg (`sidebar.tsx`, `web-effects.web.tsx`): clicking `"it's kawasaki, bitches"`
  triggers a 950 ms barrel-roll + neon glow (`kawasaki-party`) and emoji burst (`kawasaki-particle`),
  honoring `prefers-reduced-motion`.

Checks on Node 26.13.0 / pnpm 12.18.0: `pnpm exec vitest run --config vitest.config.ts` (15 files,
52 tests), `pnpm typecheck`, `pnpm lint`, `pnpm build`, `git diff --check` passed; `pnpm test:e2e
--reporter=list` passed 42 scenarios (`desktop` + `mobile-web`, synthetic fixtures), 2 skipped.

## T08 — Tavily primary + OpenRouter web-search fallback — 2026-11-13

- Added `searchWebOpenRouter` (`packages/integrations/src/openrouter.ts`) using OpenRouter's
  `plugins: [{ id: 'web', max_results }]` and `url_citation` annotations.
- Updated `searchWeb` (`packages/integrations/src/tavily.ts`) to surface `TavilyError` with
  `fallbackable` status on `401/402/403/429/432/433/434/5xx`, enable `include_published_date`,
  and preserve up to 1,200 chars of excerpt per hit per Tavily's `/search` OpenAPI spec.
- Updated worker `searchWeb` port (`apps/worker/src/index.ts`) to use `TAVILY_API_KEY` when
  configured and automatically fall back to `searchWebOpenRouter` when Tavily is missing, invalid,
  rate-limited, or out of credits.
- Updated API `/v1/capabilities` and `defaultTools()` (`apps/api/src/server.ts`) so `web` is
  always available and enabled by default for new chats.
- Added owner-supplied `TAVILY_API_KEY` only to gitignored local `.env` (not tracked in Git).

Checks on Node 26.13.0 / pnpm 12.18.0: live smoke call to `https://api.tavily.com/search` via
`searchWeb` returned 2 results with URLs and excerpts; `vitest` (15 files, 53 tests), `pnpm typecheck`,
`pnpm lint`, `pnpm build`, `pnpm test:e2e --reporter=list` (42 passed, 2 skipped), and
`git diff --check` passed. (OpenRouter fallback tested with synthetic fixtures; no live OpenRouter
web-search request performed.)

Committed as `139403c` on `codex/workspace-expansion` and pushed. Production runtime
`20261113T200404Z` is the previous runtime with the search changes applied: Tavily first, OpenRouter
web-plugin fallback, and `web` available for new chats. `TAVILY_API_KEY` is in `/etc/ai-chat/server.env`.
API and worker were restarted; public readiness returned database and queue ok. The static web release
was left unchanged. Previous runtime `20261111T111852Z` remains on disk for rollback.

Checks on Node 26.13.0 / pnpm 12.18.0 (synthetic fixtures; no live provider, native build,
commit, or push):

- `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`, `git diff --check`: passed.
- `pnpm test:e2e --reporter=list`: 38 passed (`desktop` + `mobile-web`), 2 skipped (live health);
  verified side-positioned popover, tools dialog, thinking skeleton + transient tool pill, and
  updated screenshots visually inspected.

## Admin panel — managed OpenRouter keys — 2026-11-13

Administrators listed in `ADMIN_EMAILS` can store encrypted server OpenRouter keys, assign one
key to a user, and schedule that user's existing account purge. Chat and the model catalog use
the personal key when it exists, otherwise the assigned server key. Runs record `keySource` and
`managedKeyId`. Ordinary clients never receive the server secret or its `last_four`.

Checks on Node 26.13.0, local Postgres container `ai-chat-pg` at `127.0.0.1:54329` (synthetic
keys only; no live OpenRouter call):

- `pnpm typecheck`: passed.
- `pnpm lint`: passed.
- `pnpm test`: 53 passed across 15 files.
- `DATABASE_URL=postgres://postgres@127.0.0.1:54329/ai_chat pnpm test:integration`: 42 passed
  across 7 files, including admin access, key priority, RLS denial for `app_api`, and
  `account.purge` outbox insertion.
- Signed-in browser pass of `/admin` was not run: the screen requires an admin session.
- Hosted migrations `0004`–`0006` are applied.
- Commit `d6d974b` is on `codex/workspace-expansion`. Production release `20261113T211213Z`
  is the current API, worker, and web. The first install was OOM-killed during `pnpm install`
  on the 894 MB VPS; a 2 GB swap file was added, and the retry passed. Readiness returned
  `database` and `queue` ok. Unauthenticated `GET /v1/admin/users` returned 401. The public
  admin bundle returned 200. `ADMIN_EMAILS` is set in the server environment and visible to
  the API process. The owner account is the only admin.

## Admin tables and key priority — 2026-11-13

Keys and users render as tables. Adding a key and assigning one open dialogs. `profiles.key_priority`
is `personal` or `server` (default `personal`). Server priority uses the assigned server key; otherwise
a personal key wins, then a server key. Credential status includes `has_personal_key` so a saved
personal key can still be removed while a server key is in use.

Checks on Node 26.13.0, local Postgres `ai-chat-pg` at `127.0.0.1:54329` (synthetic keys only):

- `pnpm typecheck`: passed.
- `pnpm lint`: passed.
- `pnpm test`: 53 passed across 15 files.
- `pnpm test:integration`: 42 passed across 7 files, including server priority overriding a personal key
  and an omitted priority leaving the stored value.
- Signed-in browser pass of the new tables was not run.
- Hosted migration `0007_key_priority.sql` is applied. Production release `20261113T213243Z` is the
  current API and worker. Readiness returned `database` and `queue` ok. The public admin
  bundle containing the tables returned 200.

## Admin dialog layout — 2026-11-13

Key and priority choices in the admin dialogs are full-width rows, and the dialog actions sit
on the right under a divider. This is a web-only release. API and worker stayed on
`20261113T213243Z`.

- Web export secret scan of `apps/client/dist` passed, and the bundle contains the public site origin.
- Production web release `20261113T214810Z` published the dialog styles. Public readiness returned
  `database` and `queue` ok. The public admin bundle returned 200.

## Admin navigation layout — 2026-11-13

The keys table is the same width as the users table. Section switching is a left-hand list, matching
the settings dialog. API and worker stayed on `20261113T213243Z`.

- Web export secret scan of `apps/client/dist` passed.
- Production web release `20261113T220213Z` published the side navigation. Public readiness returned
  `database` and `queue` ok. The public admin bundle returned 200.
- The side options were then lowered. Web release `20261113T220409Z` published that offset.
- The divider was lowered with the options. Web release `20261113T220614Z` is current. Public
  readiness returned `database` and `queue` ok. Bundle `admin-da3015be1ef96bff9712fb57bc76b641.js`
  returned 200. Signed-in click-through of the live page was not run.

## 001 — Mobile and web polish — 2026-11-14 (local, uncommitted)

Spec: `specs/001-mobile-web-polish/` (T001–T046). The Word/PDF feature is deferred to a separate spec.

- Launch theme: the splash screen is held until the theme resolves, and native backgrounds follow the
  system scheme.
- Chat layout: the thread has no background. The header and composer dock float with gradient fades,
  and content scrolls under them. Native uses `KeyboardChatScrollView` and `KeyboardStickyView`
  from react-native-keyboard-controller. Web uses a plain `ScrollView`.
- Drawer: a new `conversation-drawer.tsx` uses Reanimated with gesture-handler v3 pan gestures. It
  covers the header and has no empty top inset.
- Motion: Reanimated entering animations for the optimistic message, the thinking skeleton, the
  photo fade-in and the copy icon. expo-haptics fires on send, edit and copy. Reduced motion is
  respected. The CSS keyframes they replaced were removed.
- Generated images: the run snapshot is invalidated when a run finishes, so the image appears
  without re-entering the chat.
- Copy: the button turns into a check labelled "Copied". No text notice.
- Edit in place (owner decision, replaces branch-on-edit): `POST /v1/messages/:id/edit`, migration
  `0008_message_supersede.sql` (`messages.superseded_at`). Any visible user message can be edited.
  Later messages are superseded and filtered from lists, tail, lease input, search, context,
  branch copy, compaction and estimate. Compaction resets when the edited turn is covered by it.
  The client updates the cache optimistically and expands the edit field smoothly.
- iOS warnings: a Podfile post-install step inhibits warnings in pod targets.

Checks (Node v24.2.0, pnpm 12.18.0 native binary, local `postgres:15` container on port 54329):

- `pnpm typecheck` and `pnpm lint`: passed.
- `pnpm test`: 54 passed across 16 files.
- `pnpm test:integration`: 43 passed, including the new edit test. It covers 422, a 404 for another
  owner, idempotent replay, a 409 while a run is active, hidden later turns, search, and the model
  input excluding superseded text.
- `pnpm test:e2e`: 27 passed, 2 skipped, 15 failed. All 15 failures also occur on the owner's
  staged sidebar redesign without these changes (Settings moved into the profile menu, and the
  "Coming soon" tooltip). The rewritten edit test, the copy test and the mobile drawer test pass.
- `expo prebuild --platform ios` and `pod install`, then `xcodebuild` Debug for the iOS simulator:
  BUILD SUCCEEDED. Unique located warnings dropped from 242 to 56. The rest come from headers in
  prebuilt Expo and React frameworks (nullability, ExpoFileSystem, RCTMultipartDataTask).
- `git diff --check`: clean.

Not run: a native device or simulator session (haptics, keyboard, launch theme), migration `0008`
on hosted Postgres, and any deploy. Next: update the e2e tests for the owner's sidebar redesign,
then the Word/PDF document feature spec.

## Chat and sidebar render performance — 2026-11-14 (local, uncommitted)

Owner reported input freezes on iOS. The cause was whole-screen re-renders of `ChatWorkspace`.

- The drawer mounts its content only while open or animating (previously the hidden sidebar
  re-rendered on every keystroke).
- `ComposerInput` (`composer-input.tsx`) owns the text and height. The screen keeps the draft in a
  ref and re-renders only when has-text, multiline or tall flips (`composer-shape.ts`).
- `ConversationSidebar` is memoized and receives stable handlers. Lists are memoized.
- Streaming: SSE deltas are batched every 32 ms. The screen subscribes to the run without the live
  text, and `LiveMessageContent` renders the text inside the message row. The reveal step runs
  every 33 ms instead of every frame.
- The greeting color loop moved from the JS driver to Reanimated.
- Polling relaxed: conversation lists and files 30 s, runs 10 s, notices 30 s, capabilities 60 s.
- Source evidence excerpts render as plain text (`excerpt.ts`).

Checks: `pnpm typecheck`, `pnpm lint` passed. `pnpm test`: 56 passed. `pnpm test:e2e`: 27 passed,
2 skipped, 15 failed. All 15 are the known failures from the owner's sidebar redesign. The send and
stream test reaches its final Settings assertion. Device check with Perf Monitor in a Release
build is still pending.

## Chat Word/PDF creation, Word/PDF edits, and photo edit — 2026-11-15 (pushed to master)

Spec: specs/002-chat-docs-photo-edit (tasks T001–T038). Owner decisions applied: new file on every
edit, structure preservation attempted with honest fidelity, generative photo edit, and no workspace
document versions. Chat attachments only; nothing is emailed, uploaded or shared.

Implemented:

- Three builtin `files`-group tools, not write-approval tools: `create_document` (DOCX/PDF from
  structured blocks), `edit_document` (new DOCX/PDF from a conversation Word/PDF), and `edit_image`
  (new PNG/JPEG/WebP from a conversation photo). Schemas, descriptions, dispatch and system guidance
  are in agent-runtime. Availability follows the wired ports, as for `generate_image`.
- Migration `0009_file_derived_from.sql` adds `files.derived_from_file_id` (ON DELETE SET NULL).
- `saveAssistantFile` generalizes the image save path (quota, storage fail-closed, message link,
  lineage, text chunks so `read_file`/`search_files` see created documents). `saveGeneratedImage`
  is a thin wrapper.
- DOCX/PDF builders in `packages/integrations/src/documents`. PDF embeds DejaVu Sans (Cyrillic is
  required by the bilingual UI; pdf-lib standard fonts cannot draw it).
- Word structure reader (headings, paragraphs, lists with bullet/number detection, tables) runs in the
  existing isolated extraction child, with bounded unzip and XML size. Embedded pictures, text boxes,
  long text/tables are reported as unsupported.
- `edit_document`: source must be ready and in this conversation; legacy .doc → UNSUPPORTED_FILE; the
  conversation's model rewrites the structured content as JSON; output is validated with zod; empty or
  invalid output is a PROVIDER_ERROR with no file. `fidelity` is `structure_preserved` only for DOCX→DOCX
  with no unsupported elements and no lost headings, lists or tables; otherwise `best_effort` with notes.
  PDF sources are always `best_effort`.
- `edit_image`: source must be a conversation PNG/JPEG/WebP. Animated GIF is refused with
  UNSUPPORTED_FILE (the spec allows refusal). The normalized (metadata-stripped, ≤2048 px) photo is sent
  to OpenRouter as `input_references`. Model: catalog models that accept and output images (preferred
  list first). The original photo is never changed.
- Worker ports wired with the run-pinned key (`readRunKey`); missing or mismatched key → KEY_MISSING.

OpenRouter validation (official docs fetched 2026-11-15, image-generation guide): image editing uses
`POST /api/v1/images` with `input_references: [{type:"image_url", image_url:{url}}]`, result in
`data[0].b64_json`, cost in `usage.cost`. The adapter does not trust the declared media type and sniffs
PNG/JPEG/WebP bytes. Create/edit text revision uses non-streaming chat completions with JSON response
format. Live OpenRouter behaviour has NOT been exercised.

Dependencies (integrations): `docx@9.15.3`, `pdf-lib@1.17.1`, `@pdf-lib/fontkit@1.1.1`,
`dejavu-fonts-ttf@2.37.3` (license: bundled `LICENSE`). `docx@9.15.4` was published 2026-11-14 and
would need a `minimumReleaseAgeExclude` exception; 9.15.3 was used instead and no policy exception was
added. `pnpm-workspace.yaml` is unchanged. Migrations and lockfile were updated.

Checks (Node v24.2.0; the project requires 26.13.0, which is not installed here; pnpm 12.18.0 run via
`npx`; the global pnpm shim failed with ENOEXEC):

- `pnpm typecheck`: passed across all workspace packages.
- `pnpm lint`: passed.
- `pnpm test`: 68 passed (21 files), including new document builder, structure round-trip, OpenRouter
  image-edit/JSON adapters, contracts normalization and tool classification, and tool schema tests.
- `pnpm test:integration` on the local disposable container `ai-chat-pg` (PostgreSQL 15, database
  `ai_chat_feature002`): 55 passed (9 files). New: 8 file-action scenarios (create DOCX/PDF linked to the
  assistant message; empty content refused; DOCX revision with new file, derived lineage, unchanged source
  bytes and `structure_preserved`; PDF revision `best_effort` with notes; invalid model output saves no file;
  not-ready, legacy .doc, missing key and foreign owner refused; photo edit with unchanged original; GIF
  refused before provider call; storage unset → TOOL_NOT_CONFIGURED with no file) and 4 agent dispatch
  scenarios (port dispatch without approval, absent ports not offered, malformed args rejected before the
  port, source-id passthrough). Providers and storage are synthetic fixtures at the boundary; document
  builders, extraction child and database are real.
- `git diff --check`: passed.
- `pnpm test:e2e`: 27 passed, 2 skipped, 15 failed. The failures are the same 15 recorded above for the
  owner's sidebar redesign (missing "Settings" control and related locators). The client was not changed
  by this task. I did not establish a clean baseline of the unmodified tree, so this is not proven
  pre-existing; the owner should review it.

Not verified (explicit):

- Live OpenRouter document revision and photo edit: no paid request was made. Owner check needed.
- Browser/native display of the new attachments after a run (T017, T030): the client reuses
  `tool.completed`/`run.completed` invalidation that `generate_image` uses, but no browser scenario was
  added or run for this feature. Left open. No e2e scenario covers created documents yet.
- Native iOS/Android behaviour and real DOCX/PDF visual QA in Word/Preview.

Known limits: PDF generation has no emoji or symbol fallback; glyphs outside DejaVu may render as empty
boxes. Edited photos derive from the 2048 px normalized copy. Word edits regenerate lists as bullet or
decimal from numbering format only, not exact styles. Documents over 80,000 characters are refused. The
conversation's model must accept the text revision request; an image-only model returns PROVIDER_ERROR.
Legacy .doc editing, HEIC, and GIF editing remain out of scope.

Owner-facing summary: the assistant can now create Word and PDF files in chat, revise Word/PDF files in
the conversation as new files, and make a new edited version of an attached photo. Source files are never
overwritten. Word revisions report whether structure was kept. Automated checks pass; live OpenRouter
checks and browser attachment evidence are still pending.

Next task: owner runs one live photo-edit and one live document-revision check with an authorized key;
then a browser scenario for created-file visibility (T017/T030) and the e2e baseline review (T037).
The owner's uncommitted work (client, workspace, admin and API changes, and migration `0008_message_supersede.sql`)
was pushed to master in the same push by owner request, on top of the feature commit. Migration `0008` is
not applied to production. Migration `0009` was applied to production on 2026-11-14 (UTC) and the backend
release `20261114T230503Z` was installed. The web deploy workflow publishes the client only.

## Production release — 2026-11-15 (UTC 2026-11-15 12:36)

Backend release `20261115T123617Z` from commit `4fbc78e` is live on the owner's VPS. Web is served from the
same commit through the GitHub `Deploy web` workflow.

- Migrations: `0008_message_supersede.sql` and `0009_file_derived_from.sql` applied in production after
  backups `pre-0009-20261114T230330Z.dump` and `pre-0008-20261115T123547Z.dump` (kept on the owner's machine).
  `schema_migrations` lists 0001–0009.
- Installed with `deploy/install-release.sh`; API and worker restarted; previous runtime
  `20261114T230503Z` retained for rollback.
- Checks: readiness database/queue `ok`; anonymous `/v1/profile` 401; `/.env` 404; home 200;
  `POST /v1/messages/:id/edit` answers 401 anonymously (route present).
- Not run: a live OpenRouter request for document creation/revision, photo edit, or message edit.
  Browser verification of an attachment appearing without reload was covered by the e2e scenario only.

## Native iOS simulator build — 2026-11-13

Task ID: T19 partial (native compile evidence only).
Implemented behavior: regenerated ignored Expo iOS project and compiled Debug for iPhone Simulator.

Commands and results:
- `node node_modules/expo/bin/cli prebuild --platform ios --no-install` in `apps/client`: created `apps/client/ios`.
- `pod install` in `apps/client/ios`: 118 Podfile deps / 126 pods.
- `xcodebuild -workspace AIChat.xcworkspace -scheme AIChat -configuration Debug -sdk iphonesimulator -destination 'platform=iOS Simulator,name=iPhone 17'`: **BUILD SUCCEEDED** (Xcode 27.2 / 27B52).
- Opened `apps/client/ios/AIChat.xcworkspace` in Xcode.

Environment: macOS darwin 25.6.0; Xcode 27.2; CocoaPods 1.16.2; Expo SDK 58 / RN 0.88.1.
Not claimed: physical device install, Google native SSO smoke, Metro/dev-client runtime, store signing, Android re-verify.
Next: T19 remaining live/native device acceptance; configure `EXPO_PUBLIC_GOOGLE_*` before native login checks.

## CHAT-201 / CHAT-203 — Focus and sidebar state — 2026-11-16 (local, backend release pending)

CHAT-201 (composer focus during streaming): web `Keyboard.dismiss()` blurs the focused input.
The thread's tap handler and scroll-begin handler called it on web, so taps in the answer
removed focus from the composer. Those calls are now native-only (`dismissKeyboardOnNative` in
`apps/client/src/chat.tsx`). Not reproduced in a browser; verified by code reading of
react-native-web 0.21.4 only. Typecheck and eslint on the touched file passed.

CHAT-203 (sidebar state): pins moved from device `sessionStorage` to the server. Migration
`0010_chat_activity.sql` adds `conversations.pinned_at` and `last_seen_at`; existing chats are
marked seen. New endpoints: `PUT/DELETE /v1/conversations/:id/pin` (no version bump, no
`updated_at` change), `POST /v1/conversations/:id/seen`, and `GET /v1/conversations?pinned=true`
(up to 100). Conversation DTO adds `pinned_at` and `activity` (`running` / `unread` / `idle`).
The sidebar shows a spinner for a running chat and a dot for an unread finished answer. The
client marks a chat seen when it opens and when its run stops.
Limitation: pins made on the device before this change are not migrated.

Checks (Node v24.2.0, pnpm shim unavailable so binaries were run directly):
- `tsc --noEmit`: contracts, database, api, client passed; eslint on touched files passed.
- Integration on disposable local PostgreSQL 15 (`chat_activity_test`, not the Supabase `.env`
  database): 10 files, 56 tests passed, including new `chat-activity.integration.test.ts`.
- Unit (`vitest run`): 21 files, 68 tests passed.
- Playwright desktop + mobile-web, synthetic fixtures: 23 passed, 19 failed. The same 19 fail
  on the unmodified baseline (`git stash` comparison), so they are pre-existing. Added mock
  handlers for `?pinned=true` and `/seen` in `e2e/chat.spec.ts`.

Not done: backend release (migration 0010 on the hosted database plus API/worker restart) is
still pending; the web client is guarded so it shows no pins when the server lacks `pinned_at`.

## Release — CHAT-203 backend and web — 2026-11-16

Owner authorized the release. Migration `0010_chat_activity.sql` was applied to the hosted
database before the runtime switch (schema_migrations had 0001–0009; 34 existing conversations
were backfilled as seen). A local JSON backup of the `conversations` rows (34) was written
outside the repository with mode 0600 before the migration.

Built the web export with the public origin and Supabase publishable settings from the local
environment; no server secrets in the bundle. Archive from commit `b805a0f` plus `web/`,
sha256 `cdebc50e…04e6b3`. Ran `deploy/install-release.sh` as root.

Release `20261116T132544Z`: runtime `/opt/ai-chat/releases/20261116T132544Z`, web
`/srv/ai-chat/releases/20261116T132544Z`. Previous release: `20261115T123617Z`, kept for rollback.
Public and local readiness report database and queue ok. Anonymous calls to the new routes
(`PUT .../pin`, `POST .../seen`, `GET ...?pinned=true`) return 401, not 404. Journal shows no
errors in the 3 minutes after the restart.

Not verified: an authenticated pin/unread journey on the hosted site. The owner should pin a
chat and check the indicators in the browser.

## CHAT-204 — Suggested replies — 2026-11-16 (local, release pending)

The model ends a completed answer with an optional `<suggestions>["…", "…"]</suggestions>` line
(system prompt). At run completion the server parses it with `extractSuggestions`
(`packages/contracts/src/suggestions.ts`): up to 4 unique strings of at most 60 code points, the
block is removed from `messages.content`, and the list is stored in the new nullable column
`messages.suggestions` (migration `0011_message_suggestions.sql`, additive). Invalid JSON drops the
replies but still removes the block. While streaming, the client hides an unfinished block.
Chips appear above the composer only for the latest, completed assistant message, not while a run
is active and not when the composer has text. Tapping one sends it.

Checks: contracts unit tests for parsing (5); integration test that the stored answer has no block
and the suggestions are persisted (57 integration tests passed on a disposable database); unit total
73 passed; `tsc` and eslint on touched files passed; Playwright reply-suggestion scenario passed on
desktop and mobile web. Full Playwright run: 29 passed, 15 failed; the same 15 failures exist on the
unmodified baseline (pre-existing, see the CHAT-203 entry).

Limitation: the reply block depends on model compliance; a model that ignores the instruction shows
no chips. Not verified against a live model.

## Release — CHAT-204 — 2026-11-16

Migration `0011_message_suggestions.sql` (additive nullable column) was applied to the hosted
database; schema_migrations then listed 0001–0011. No backup of table rows was needed for an
additive column; rollback is dropping `messages.suggestions` if ever required.

Release `20261116T140334Z` (commit `8f2a4d4`, archive sha256 `d382de16…40af17`): runtime
`/opt/ai-chat/releases/20261116T140334Z`, web `/srv/ai-chat/releases/20261116T140334Z`. Previous
release `20261116T132544Z` is kept for rollback. Public and local readiness report database and
queue ok; the journal shows no error entries in the 3 minutes after restart. Web bundle scan:
no server secrets; the new chip testID is present.

Not verified on the hosted site with a live model: chips depend on the model following the
`<suggestions>` instruction.

## CHAT-205 — Automatic chat titles — 2026-11-16 (local, release pending)

Owner decision (2026-11-16) allows one low-cost title request. `docs/AGENT_TASK.md` now
records the rule. The first-message truncation stays as the immediate title. After a run
completes, `nameFirstExchange` (`packages/agent-runtime/src/execute.ts`) runs only when the chat
has exactly one user message, its title is still automatic, and the answer is complete. It asks
`deps.titleModel` (worker: `TITLE_MODEL_ID`, default `google/gemini-3.8-flash`) for at most 24
tokens, with a 15 s timeout, and updates the title with `title_source = 'auto'` in the query.
Failures are ignored and the title stays. The title request is not counted in run budgets or
usage; its provider cost is not recorded, so it is outside the per-run estimate.

Checks: integration test (named chat and unchanged chat with `titleModel: null`) passed on a
disposable database (58 integration tests in total); unit tests 73 passed; `tsc` for runtime,
database and worker, and eslint on touched files passed.
Not verified against the live title model.

## Release — CHAT-205 — 2026-11-16

No migration. Runtime and worker changed (title request after the first completed exchange); the
web bundle was rebuilt from the same commit. Release `20261116T140914Z` (commit `f02da5a`,
archive sha256 `72bd6c95…`). Previous release `20261116T140334Z` is kept for rollback. Public and
local readiness report database and queue ok; both services are active. The title model defaults
to `google/gemini-3.8-flash`; set `TITLE_MODEL_ID` in `/etc/ai-chat/server.env` to change it.

Not verified against the live title model on a real chat.

## CHAT-206 — Reasoning effort — 2026-11-16 (local, release pending)

Effort control (Default / Low / Medium / High) appears left of Tools only for a chat with a
selected model whose catalog entry lists supported efforts. The catalog reads OpenRouter's
per-model `reasoning.supported_efforts` (absent: no control; null: all; intersected with
low/medium/high). The value is stored per conversation (migration `0012_conversation_reasoning_effort.sql`,
nullable, check constraint), set with the existing `PATCH /v1/conversations/:id`, and copied into
the run snapshot only when the current model supports it. The provider request then carries
`reasoning: { effort }` (documented OpenRouter parameter; verified against
openrouter.ai/docs/use-cases/reasoning-tokens). Without a selection, no `reasoning` field is sent.
Note: reasoning tokens count toward the request's output budget on OpenRouter; the existing
`max_tokens` for a run is unchanged.

Limitation: the control is shown only after a chat exists. Choosing an effort on the start screen
is not supported yet.

Checks: adapter and catalog unit tests (12 in openrouter tests); integration test for PATCH,
invalid value rejection, and snapshot filtering by supported efforts (59 integration tests
passed on a disposable database); unit total 75 passed; tsc and eslint on touched files passed;
Playwright: effort selection test passed on desktop and mobile web. Full run: 31 passed, 15 failed,
the same pre-existing failures as before.
Not verified against the live provider with a reasoning model.

## Release — CHAT-206 — 2026-11-16

Migration `0012_conversation_reasoning_effort.sql` (nullable column with check constraint) applied
to the hosted database; latest migration is now 0012. Release `20261116T142148Z` (commit
`375c387`, archive sha256 `c5d0d78d…`), previous `20261116T140914Z` kept for rollback. Readiness
reports database and queue ok; both services active; no error entries in the journal after restart.
Web bundle scan: no server secrets.

Not verified on the hosted site with a reasoning-capable model.

## CHAT-207 — Document drafts — 2026-11-16 (local, release pending)

The model calls the new built-in tool `draft_document` (same structured content as
`create_document`) when the user asks for a Word or PDF file. The worker stores it in the new
owner-scoped table `document_drafts` (migration `0013_document_drafts.sql`, RLS like other
workspace tables). No file is created. The conversation's work-tools panel has a Drafts tab that
lists drafts, edits the title and heading/paragraph text with version checks (`If-Match`), and
creates the file with `Create file` (existing `createDocumentFile`, linked to the original
assistant message). A created draft becomes read-only; further changes use the existing revision
path.

API: `GET /v1/conversations/:id/document-drafts`, `GET /v1/document-drafts/:id`,
`PATCH /v1/document-drafts/:id` (If-Match), `POST /v1/document-drafts/:id/create`.

Deviations from the plan: the editor lives in the work-tools panel, not a dedicated right-side
draft panel; list and table blocks are displayed but not editable yet; a manual create could race
with a second create and produce a duplicate file (status change is atomic only after the file is
made).

Checks: integration test for draft lifecycle (list, save, stale version 409, create blocked
without assistant message 422, read-only after file 409); full integration suite 60 passed on a
disposable database; unit 75 passed; tsc for contracts, database, api, worker, agent-runtime and
client, eslint on touched files passed. Full Playwright run: 31 passed, 15 failed; same
pre-existing failures as before. No new Playwright scenario for drafts yet.
Not verified with a live model producing a draft.

## Release — CHAT-207 — 2026-11-16

Migration `0013_document_drafts.sql` applied to the hosted database (latest is now 0013; new table
verified). Release `20261116T143419Z` (commit `723743f`, archive sha256 `66c4ccf4…`); previous
`20261116T142148Z` kept for rollback. Readiness reports database and queue ok; both services active;
the new draft route answers anonymously with 401. Web bundle scan: no server secrets.

Not verified on the hosted site with a live model producing a draft.

## CHAT-202 — ADR-001 message branching — 2026-11-16 (docs only)

Recorded `docs/ADR-001-message-branching.md`. Current behaviour: an edit sets `superseded_at` on all
later messages, so the earlier answers disappear and cannot be reopened. Decision: a branch tree
(`conversation_branches` with `fork_seq`, `messages.branch_id`, active leaf per conversation) with a
single visible-thread SQL function, plus a migration that puts existing messages into one root branch
and keeps legacy superseded rows hidden. Implementation, the UX fixes for edit (no modal, scrollable
field, focus) and the switcher follow in later commits. No code or schema changed in this step.

## CHAT-202 — Message branching — 2026-11-16 (local, release pending)

Implements ADR-001. Migration `0014_message_branches.sql`: `conversation_branches` (parent, fork
seq, turn key, RLS), `messages.branch_id` and `messages.turn_key`, `conversations.active_leaf_branch_id`,
root branch backfill, triggers that create a root branch for new conversations and assign new
messages to the active leaf, and SQL functions `visible_message_ids(conv, leaf)` and
`active_message_ids(conv)`. Every thread query now uses `active_message_ids` instead of
`superseded_at is null` (legacy superseded rows stay hidden).

Editing creates a child branch forked at the edited user message, copies its attachments, and starts
a new run there. Nothing is deleted. Variants of one turn share `turn_key`; the message DTO exposes
`branch: {index, count, message_ids}` when a turn has several versions. `POST /v1/messages/:id/select-variant`
with `{message_id}` moves the active leaf to the newest branch of the chosen version (ADR open item:
confirmed as the default behaviour). Client: a `< n/m >` switcher under edited user messages, the
edit field grows up to 480 px and scrolls, and the local cache rewrite of later messages is removed.
The edit hint text now says earlier answers are kept.

Confirmation modal: no modal exists in the current client code; the edit button submits directly.

Checks: integration tests for the branching flow (edit keeps original, switch both ways, branch info,
new conversation gets a root branch) and for the adapted workspace edit test; full integration suite
62 passed on a disposable database; unit 75 passed; migration check on a database that already had
messages including legacy superseded rows: visible sequence before and after the migration identical
(1,2,5,6). tsc and eslint on touched files passed. Full Playwright run: 31 passed, 15 failed, same
pre-existing failures as before. No Playwright scenario yet for the switcher.
Not verified against a live provider.

## Release — CHAT-202 — 2026-11-16

Migration `0014_message_branches.sql` applied to the hosted database after a before/after check of
the visible thread for every conversation: 34 conversations, 0 mismatches. Release
`20261116T144859Z` (commit `2d8527c`, archive sha256 `601bc8ff…`); previous `20261116T143419Z` kept
for rollback. Readiness database and queue ok; both services active.

Not verified on the hosted site: the branch switcher with a live provider answer.

## Chat input and reading — 2026-11-16 (local, release pending)

- Paste an image from the clipboard into the composer (web): the composer's paste listener takes the
  first image item and uploads it through the existing upload path. Native paste is not handled yet.
- System prompt: default answers limited to about 3 sentences or 5 bullets (about 120 words); longer
  answers only for explicit requests for detail, documents, code or comparisons.
- Photo attachments open in an in-app viewer (Modal, closes with the button, backdrop or Escape)
  instead of a new browser tab. Non-image files still open via the download URL.
- Long user messages (over 700 characters or 12 lines) collapse to 220 px with a Show more / Show less
  control; height changes use the row's existing layout animation.

Checks: client, agent-runtime typecheck and eslint on touched files passed; unit 75 passed. New
Playwright scenarios (paste, long message collapse/expand, photo viewer without a new page) passed on
desktop and mobile web. Full run: 37 passed, 15 failed, the same pre-existing failures as before.
Also fixed the branching unit test typing (`editMessage` body). Not verified with live models.

## Release — chat input and reading — 2026-11-16

Runtime (prompt) and web release `20261116T150107Z` from commit `8f4f931`, archive sha256 `fdf186da…`.
No migration. Previous `20261116T144859Z` kept for rollback. Readiness database and queue ok; both
services active.

## ADR-002 — Agent questions with answer options — 2026-11-16 (docs only)

Recorded `docs/ADR-002-agent-questions.md` with the owner's decisions: one to three questions per
call, single choice with optional "Other" field, skipping allowed, 12-hour wait without model cost,
questions only when the request is ambiguous. Mirrors the approval pause (new `waiting_input`
status, `agent_questions` table, same continuation and expiry sweep). No code changed in this step.

## CHAT-111 / ADR-002 — Agent questions with answer options — 2026-11-16 (local, release pending)

Implements ADR-002. Migration `0015_agent_questions.sql`: run and tool-call status constraints now
include `waiting_input`; the single-active-run index covers it; new owner-scoped table
`agent_questions` (RLS like approvals). Runtime: built-in tool `ask_user` (one to three questions,
two to four options each, optional "Other" text) pauses the run in `waiting_input` without a model
call; at most one `ask_user` call per run (later calls return a validation result to the model).
The answer is written to the tool call's result; resume records it in the checkpoint and continues
the run through the normal queue. Skipping is supported. Answers after the 12-hour window get 410;
a second answer gets 409. Expired questions are swept by the maintenance job: the run ends as
`failed` with `QUESTION_EXPIRED` (ADR updated to match approval expiry handling). Snapshot exposes
pending questions; API `POST /v1/questions/:id/answer` takes `{skip: true}` or `{answers: [...]}`.
Client: `AgentQuestionCard` (radio options, "Other" field, Answer and Skip) rendered in the stream;
`question.required` and `question.resolved` events update the snapshot. The system prompt asks for
`ask_user` only when a wrong guess would waste work.

Checks: integration tests for pause and resume with the chosen option recorded for the model, skip
and a second answer (409), and expiry (410) — 3 passed; full integration suite 65 passed on a
disposable database; unit 75 passed; tsc for contracts, database, agent-runtime, services, api, and
client; eslint on touched code passed; full Playwright run 37 passed, 15 failed (same pre-existing
failures). Not verified: the maintenance expiry path end to end (typecheck only), the card in a
browser, and the behaviour with a live model. The sidebar shows a running spinner while a run waits
for an answer; a distinct "needs input" marker is not built yet.

## Release — CHAT-111 — 2026-11-16

Migration `0015_agent_questions.sql` applied to the hosted database (table and constraints verified).
Release `20261116T152442Z` (commit `2658825`, archive sha256 `923298ef…`); previous `20261116T150107Z`
kept for rollback. Readiness database and queue ok; both services active. Web bundle scan: no server
secrets.

Not verified on the hosted site with a live model asking a question.

## CHAT-111 — tests for question card and expiry — 2026-11-16 (tests only, no release)

- Expiry integration test (`packages/services/src/questions-expiry.integration.test.ts`): a run waiting
  for an answer past its window is failed with `QUESTION_EXPIRED` by the maintenance job and the question
  is marked `expired`. Passed on a disposable database.
- Playwright scenario "an agent question shows its options and sends the chosen answer": the card appears
  after a reload, the chosen option is sent as `{answers:[{question_id, option_index}]}`, and the card
  disappears. Passed on desktop and mobile web. The page is reloaded because the fixture does not emit SSE
  `question.required`; live SSE delivery is therefore still covered only by code review.

## CHAT-207 — Draft panel — 2026-11-16 (local, web release pending)

Completes the planned draft panel. A drafted document opens in a side panel (wide screens, 440 px
beside the chat) or a full-height sheet (narrow screens) with Back and Create file. Title, paragraphs,
headings, bulleted/numbered lists (items add/remove, toggle) and tables (header and cells, rows
add/remove) are editable; blocks can be added and removed. Edits autosave after 800 ms with the
draft version (writes run one at a time; a conflict shows an error). Create file saves pending edits,
then creates the file with the existing path; the draft becomes read-only. A card for the draft
appears in the conversation stream; the Drafts tab in the work-tools panel opens the same panel.
Opening a draft closes the work-tools panel and the other way round.

Checks: client typecheck and eslint passed. Playwright scenario "a drafted document opens in a side
panel, saves edits, and creates the file" passed on desktop and mobile web. Full run: 41 passed,
15 failed (same pre-existing failures). Not verified on a device or with a live model producing a
draft. Limit: the in-stream card shows only for the latest run; older drafts are reached from the Drafts tab.

## Release — CHAT-207 draft panel — 2026-11-16

Frontend change only (no migration, runtime code unchanged). Release `20261116T160602Z` from commit
`a4ce364`, archive sha256 `4685e8f5…`. Previous `20261116T152442Z` kept for rollback. Readiness
database and queue ok; both services active; web bundle scan clean.

Not verified on the hosted site with a live model drafting a document.

## Fix — generated Word/PDF files failed with PROVIDER_ERROR — 2026-11-16

Cause: the storage object key included the readable file name. For a Cyrillic title (for example
"Луффи — будущий король пиратов") Supabase Storage rejected the key with `Invalid key`; the upload
error was then reported to the model as a generic provider error, so every `create_document` call
failed. Verified by a direct upload with a Cyrillic key (rejected) and an ASCII key (accepted).

Fix: `storageObjectName` keeps only the ASCII stem and extension for the object key (fallback
`document.<ext>`); the readable name stays in `files.original_name`. Checks: unit test for the rule;
unit suite 76 passed; file-actions integration suite 8 passed on a disposable database. Not yet
re-run from the chat on the hosted site; retry the document request after the release.

## Release — storage key fix — 2026-11-16

Release `20261116T185139Z` (commit `e078c19`, archive sha256 `72bd6c95…` was the earlier attempt; this
archive was rebuilt from the same commit). Previous `20261116T160602Z` kept for rollback.

Incident during rollout: the first install attempt failed with `No space left on device` (14 GB disk at
100%; each release carries ~630 MB of dependencies). The installer's failed attempt had left a partial
runtime/web directory, which was removed. Old releases were removed, keeping only `20261116T160602Z` and
`20261116T152442Z`. The web symlink `/srv/ai-chat/current` pointed at a removed release for a short
window and was re-pointed to `20261116T160602Z` before the new install. The site returned 200 and
readiness stayed ok during the window. Disk after cleanup and install: 55% used.

Follow-up: the installer's pipeline in earlier releases hid install failures (`| tail`); use the full log
(`> install.log`) and check the exit status before trusting the symlinks.

## Fixes — chat title, question dock, draft before document — 2026-11-16

- Chat title: the title model's 24-token limit cut a reasoning model's reply to one word ("на").
  Limit raised to 200 tokens; titles shorter than 4 characters are ignored (first-message title kept).
  The bad title of the affected chat was restored to the first message.
- Agent questions: asked one at a time in a dock above the composer (step counter, Next, Skip);
  answers are sent together on the last step. Removed from the message stream.
- Documents: `create_document` requests are turned into a draft (same arguments, nothing is filed).
  The draft panel opens automatically when a run that produced a draft finishes; the stream card
  recognises both tool names.

Checks: unit 76 passed; integration 66 passed on a disposable database (new test: a document request
becomes a draft and no file is created); e2e full run 41 passed, 15 failed (same pre-existing failures);
tsc and eslint on touched files passed. Not verified with a live model.

## Release — title, question dock, draft before file — 2026-11-16

Release `20261116T190645Z` (commit `3f01214`, archive sha256 `4b169f20…`). Previous `20261116T185139Z`
kept for rollback; older releases removed to keep disk usage (55% -> 60% after install). Install exit 0;
readiness ok; both services active; site 200.

## Native Android release build and physical device verification — 2026-11-22

Task ID: T19 partial (Android physical device install and standalone release APK verification).
Implemented behavior:
- Synced `EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID` into gitignored `apps/client/.env` and added `-keep class expo.modules.** { *; }` to `apps/client/android/app/proguard-rules.pro` so R8 preserves Expo module enums in release builds.
- Built standalone `apps/client/android/app/build/outputs/apk/release/app-release.apk` (`./gradlew assembleRelease`, Gradle 9.4.1, OpenJDK 17.0.18, embedded Hermes bundle `assets/index.android.bundle`).
- Removed `adb reverse` port forwarding (`adb -s c2e4b6869807 reverse --remove-all`), installed `app-release.apk` on physical device Redmi 8A (`c2e4b6869807`), and verified standalone launch into the authenticated home screen without Metro.
- Fixed iOS `Info.plist` (`CFBundleShortVersionString` / `CFBundleVersion`) to use `$(MARKETING_VERSION)` and `$(CURRENT_PROJECT_VERSION)` and set `version: "1.1"`, `ios.buildNumber: "2"` in `apps/client/app.json`.
- Fixed worker queue stall after Supabase TCP connection drops (`packages/database/src/pool.ts`, `apps/worker/src/index.ts`): enabled TCP keepalive (`keepAlive: true`), 30 s query/statement timeouts, bounded 5 s rollback timeout with broken-client eviction (`client.release(broken)`), and `localConcurrency: 4` on `run.execute`. Deployed updated `pool.ts` and `apps/worker/src/index.ts` to VPS `/opt/ai-chat/current` and restarted `ai-chat-api` and `ai-chat-worker`; pending run `f4bf9ec1-7f65-4fb8-94e4-a3bb892a22d9` completed and `/health/ready` returned `database` and `queue` ok.

## Release — chat polish and web search prompt — 2026-11-24

Runtime and web release `20261124T164805Z` from commit `59c4078`, archive sha256 `0fe54692f1a86ff161a23af9f5b2168fb43a6e2b675d9be55b7a88c40870338a`. Previous runtime and web `20261116T212826Z` kept for rollback. No migration. Install exit 0; readiness database and queue ok; anonymous profile 401; home 200; both services active. The hosted bundle contains the summarize control, and the worker copy of the system prompt tells the model to call `search_web` before answering current facts. Not verified in a signed-in browser session.

## UX polish — model picker, suggestions noise, summarize language, missing chat — 2026-11-25

Owner request (commit `706b226`):
1. Model search Field moved outside Dialog/model-popover ScrollView; inset focus outline so scrollbar does not clip the ring.
2. Tool-activity pills only for known `ALL_TOOLS`; system prompt: `<suggestions>` is not a tool.
3. Summarize / Explain / Shorten / Check append language-of-conversation hint; system prompt matches chat/passage language for English meta-instructions.
4. `ConversationMissing` illustrated empty state with light float/pulse animation replaces raw not-found copy.

Checks: `tsc --noEmit` on `apps/client` and `packages/agent-runtime` passed. Not verified in a signed-in browser session.

## Release — UX polish — 2026-11-25

Runtime and web release `20261125T202558Z` from commit `706b226`, archive sha256 `3a55d87c8a399533ab7ec264a89f7106b867a4155eb5c29b83483f693ed15489`. Previous `20261124T164805Z` kept for rollback. No migration. Install exit 0; readiness database and queue ok; anonymous profile 401; home 200; both services active. Hosted bundle contains Conversation missing copy; worker `execute.ts` has the suggestions-not-a-tool and conversation-language prompt lines. Not verified in a signed-in browser session.

## Attach: web drag-drop + native camera/library — 2026-12-15 (local, release pending)

Owner report: drag-and-drop rejected on web; iPhone `+` opened Files only (no gallery/camera).

Implemented:
- Web: `composer-frame.web.tsx` accepts drag-and-drop of allowed files onto the composer (same upload path as paste/`+`).
- Native: `+` opens `Alert` with Take photo / Photo library / Choose file; camera and library via `expo-image-picker`; files still via DocumentPicker.
- Shared allow-list in `upload-allow.ts`; `expo-image-picker` plugin + permission copy in `app.json`.

Checks: `pnpm --filter @ai-chat/client typecheck` passed; `vitest` `apps/client/src/upload.test.ts` 2 passed; Playwright `pasted into the composer` + `dropped onto the composer` — 4 passed (desktop + mobile-web). Native camera/library needs a rebuilt iOS/Android binary for permission strings. Not verified on a physical iPhone yet.

## Block send until attachments are ready — 2026-12-15 (local, release pending)

Owner report: sending while a file was still loading showed an optimistic message without the file, then "Wait until every attachment is ready".

Fix: attach/paste/drop always uploads into a chat (creates one on home); Send stays disabled while uploading or any selected file is not `ready`; Enter/suggestions respect the same gate; the optimistic user bubble is only shown after files are ready (with a short ready poll before POST).

## GUI-01 — Opt-in streamed Generative UI — 2026-12-15 (local)

Settings → General adds a synchronized Generative UI switch, off by default. A run
pins the current preference; disabled runs do not send a UI catalog. Enabled runs
can mix Markdown, validated comparison tables, and inert highlighted code before
generation completes. Ordered blocks and stable IDs are persisted separately from
the legacy Markdown projection. Invalid model frames render as a readable fallback.
Run snapshots use a consistent database view of content and the SSE cursor; the
client rejects stale snapshots, deduplicates replay, and reconnects on sequence gaps.

Verification on macOS, Node 24.2.0: `pnpm typecheck`, `pnpm lint`, `pnpm test`
(89), `pnpm test:integration` (68 against disposable PostgreSQL 15.20), and
`pnpm build` passed.
`pnpm test:e2e --grep 'Generative UI|Markdown preserves table columns|settings expose'`
passed all six cases, covering the switch, incremental blocks, duplicate events, reconnect, history after
disabling, Markdown, and the settings dialog on desktop and mobile web. The two
other targeted scenarios (persisted answer and reply suggestions) failed with
the same assertions on both the working copy and clean `3379b47` in both browser
projects. No live model or native-device check was run.

Apply `0016_generative_ui.sql` before updating API and worker. No new external
credentials are required for GUI-01. Nothing was deployed. Next: GUI-02, recursive
composition and local interactive state; later phases cover local model routing,
media, and release verification.

GUI-01 follow-up: a failed preference save no longer restores a stale profile over
another successful save. Structured widgets reveal preceding Markdown in full before
display, and the settings switch exposes its token-use description to assistive
technology. Query structural sharing is retained while rejecting stale SSE snapshots.
`pnpm typecheck`, `pnpm lint`, `pnpm test` (89), and `pnpm build` passed.
`pnpm test:e2e --grep 'Generative UI|Markdown preserves table columns|settings expose|Russian auto locale'`
passed all 10 cases on desktop and mobile web, including a delayed theme conflict
and persisted locale changes. The native accessibility hint was not device-tested.

## GUI-02A — Local interactive widgets and diagrams — 2026-12-15 (local)

The opt-in catalog now supports nested interactive blocks with bounded state,
derived expressions, controls, atomic local transitions, progress, and reactive
bar/line/area charts. Six diagram presets use automatic layout and trusted SVG
primitives. The development-only `/ui-playground` demonstrates a calculator,
simulator, quiz, checklist, and diagrams. The same version 1 document streams
and persists through the existing pipeline; no new dependencies, migration, or
credentials are needed beyond GUI-01. In web, inputs restore after reload in the
same tab; native inputs are in-memory only.

Verification on macOS: `pnpm typecheck`, `pnpm lint`, `pnpm test` (95),
`pnpm build`, and `git diff --check` passed. `pnpm test:integration` passed 68
tests on disposable PostgreSQL 15.20, including persisted interactive SSE
blocks. `pnpm test:e2e --grep 'Generative UI|Markdown preserves table columns'`
passed all 10 targeted tests on desktop and mobile web, covering streaming,
compatibility, local updates, reload, and the playground. No native device,
live model, or production checks ran. Nothing was deployed.

Next: finish GUI-02 coverage for additional primitives and persistent native
inputs before GUI-03 model routing, backend actions, and media.

GUI-02A follow-up: sliders share endpoint-aware stops across platforms; deleted
conversations clear widget state and leave the active view before list refresh.
Charts preserve missing categories and break line and area paths at gaps.
Parallel diagram edges use separate lanes, and the text alternative includes
isolated nodes. No configuration or migration changes.

`pnpm typecheck`, `pnpm lint`, `pnpm test` (97), `pnpm build`, and
`git diff --check` passed on macOS. The Playwright filter
`Generative UI|deleting a conversation removes|Markdown preserves table columns`
passed all 12 cases on desktop and mobile web. Native-device testing remains open.

## GUI-02B — Native widget input persistence — 2026-12-15 (local)

iOS and Android now save bounded, account-scoped widget inputs in the app document
directory using the installed Expo filesystem package. Writes coalesce during
interaction and flush when the app leaves the foreground. Relaunch revalidates
saved values; deletion and account changes clear the affected values and cancel
pending writes. Web retains its existing reload-in-tab behavior. No dependencies,
backend changes, migration, or credentials are required.

The native adapter unit test uses a mock filesystem to verify coalescing, reload,
interrupted replacement, size limits, isolation, and deletion. On macOS,
`pnpm typecheck`, `pnpm lint`, `pnpm test` (98), `pnpm build`, and `git diff --check`
passed. `pnpm test:e2e --grep 'Generative UI|deleting a conversation removes'` passed
all 10 desktop and mobile web cases. Expo JavaScript exports for `ios` and `android`
passed; an installed app relaunch on a simulator or physical device was not tested.

Next: extend the GUI-02 component catalog and cover native relaunch on-device.
Cross-device widget-state sync remains out of this increment.

GUI-02B follow-up: native storage no longer replaces the active file. It writes
the other generation and restores the newest valid one. Cleanup commits a
snapshot without the deleted inputs before purging the previous generation.
Failed writes and purges retry with bounded delays and on app-state changes.
An unreadable store is distinguished from an empty store during cleanup; when
conversation-scoped filtering is impossible, it attempts to clear that account's
local widget state. Persistent filesystem failure can still prevent durable cleanup.
After the follow-up, `pnpm typecheck`, `pnpm lint`, `pnpm test` (98), `pnpm build`,
`git diff --check`, the 10 targeted browser tests, and both native Expo JS exports
passed again. The native storage test injects write, read, and deletion failures.

## GUI-02C — Exact numeric input and single choice — 2026-12-15 (local)

The version 1 catalog adds `number_input` and `choice`. Numeric drafts stay
transient and commit validated values on blur or submit. Choice fields enforce
the declared values for user actions, button transitions, and restored state.
The playground calculator uses a service fee and budget selector to update its
chart and conditional warning without another model call. No migration,
dependency, or external configuration changes.

On macOS, `pnpm typecheck`, `pnpm lint`, `pnpm test` (99), `pnpm build`, and
`git diff --check` passed. `pnpm test:integration` passed 68 tests on disposable
PostgreSQL 15.20; the streamed controls round-trip with the version 1 document.
`pnpm test:e2e --grep 'Generative UI|deleting a conversation removes'` passed 10
desktop/mobile-web cases including invalid numeric input, local chart updates,
and reload. Expo JS exports for iOS and Android passed. Installed app and live
model behavior were not exercised.

Next: expand GUI-02 composition and tabular components and verify the native
workflow on-device before marking the phase complete.

GUI-02C follow-up: reset also clears numeric drafts and validation feedback.
Numeric commits from a pre-reset input are ignored, even if blur arrives late.
Selecting an already active choice is a no-op and does not add a log entry.
`pnpm typecheck`, `pnpm lint`, `pnpm test` (99), `pnpm build`, and
`git diff --check` passed. The calculator and playground filter passed all
four desktop/mobile-web tests, and both native Expo JS exports passed.

## GUI-02D — Reactive tables and adaptive groups — 2026-12-16 (local)

The version 1 catalog adds `data_table` nodes with literal and computed cells,
and optional two-column group layout that stacks in narrower containers.
The playground calculator updates its cost breakdown with local inputs.
Tables reuse the existing text-escaped Markdown renderer, give the table a
specific accessible name, and preserve the saved widget summary for older
clients. No migration, dependency, or external configuration changes.

On macOS, `pnpm typecheck`, `pnpm lint`, `pnpm test` (100), `pnpm build`, and
`git diff --check` passed. `pnpm test:integration` passed 68 tests on disposable
PostgreSQL 15.20, including SSE and storage round-trip for the updated widget.
`pnpm test:e2e --grep 'Generative UI|deleting a conversation removes|Markdown preserves table columns'`
passed all 12 desktop/mobile-web cases, with bound cells, inert markup, both
layout modes, and Markdown compatibility. Expo JavaScript exports for iOS and
Android passed; installed app and live model behavior were not exercised.

Next: extend composition with tabs and accordions, and verify device behavior.

## GUI-02E — Tabs and accordion sections — 2026-12-16 (local)

The version 1 catalog now supports `tabs` and `accordion` group layouts with
bounded, labeled section groups. The calculator demonstrates a live breakdown
tab and nested calculation notes. Web tabs use roving focus and arrow, Home,
and End keys; accordion buttons expose their expanded state. Hidden panels stay
mounted, retaining widget inputs and local navigation when revisited. No
dependencies, migration, or external configuration changes.

On macOS, `pnpm typecheck`, `pnpm lint`, `pnpm test` (101), `pnpm build`, and
`git diff --check` passed. `pnpm test:integration` passed 68 tests on disposable
PostgreSQL 15.20 and verified navigation groups in the stored SSE document.
`pnpm test:e2e --grep 'Generative UI|deleting a conversation removes|Markdown preserves table columns'`
passed all 12 desktop/mobile-web cases, including keyboard focus, collapsed
panel visibility, and preservation of calculator and accordion state. Expo
JavaScript exports for iOS and Android passed; installed app and live model
behavior were not exercised.

Next: bounded data iteration and native device verification for GUI-02.

GUI-02D follow-up: Markdown table scrollers are keyboard-focusable on web, and
column sizing uses rendered inline token text instead of Markdown escapes.
Reactive tables reject whitespace-only labels and headers but allow empty cells.
`pnpm typecheck`, `pnpm lint`, `pnpm test` (101), `pnpm build`, and
`git diff --check` passed. The calculator and Markdown table filter passed four
desktop/mobile-web tests, including actual arrow-key scrolling and column width.
Safari and native screen readers were not independently exercised.

GUI-02E follow-up: when a selected tab is removed by a condition, the fallback
selection is retained if the removed tab returns. Web focus moves to the fallback
tab only when the focused control belonged to the removed tab or panel.
`pnpm typecheck`, `pnpm lint`, `pnpm test` (101), `pnpm build`, and `git diff --check`
passed. The calculator and playground filter passed all four desktop/mobile-web
tests, including removal and restoration of the active section. Both Expo native
JS exports passed; native-device focus behavior was not verified.

## GUI-02F — Bounded row templates — 2026-12-16 (local)

The version 1 catalog now supports `repeat`: up to eight labeled rows share a
read-only template. Row bindings are private to each template copy and never
shadow or enter persisted widget state. Widget inputs can filter rows and
recompute their metrics without a model call. Validation rejects nested
repeats and editable descendants, and limits expansion to 96 rendered nodes.
The playground demonstrates plan prices that react to seat count and an
archived-plan switch.

`pnpm typecheck`, `pnpm lint`, `pnpm test` (102), `pnpm build`, and
`git diff --check` passed. `pnpm test:integration` passed 68 tests against
disposable local PostgreSQL, including model-output parsing, event emission,
and structured message history with a `repeat` node. The
`pnpm test:e2e --grep 'Generative UI|deleting a conversation removes|Markdown preserves table columns'`
filter passed 12 tests in Chromium across desktop and mobile-web projects,
including keyboard input, row filtering, and local recalculation. Expo `export --platform
ios --platform android` passed for both JS bundles; installed-app relaunch
and live model generation were not verified.

GUI-02F accessibility follow-up: the empty filter result updates an existing
polite live region without moving focus. iOS queues the announcement only when
the containing sections are visible. Typecheck, lint, 102 unit tests, the web
build, and both native JS exports passed. The
`pnpm test:e2e --grep 'Generative UI playground|Generative UI calculator'` filter
passed four desktop/mobile-web tests, including the empty status and retained
focus. Native screen-reader announcements were not tested on a device.

Next: extend the remaining GUI-02 catalog and verify state restoration on
native relaunch. GUI-03 provider and media integration and GUI-04 release
verification remain open.

## GUI-02G — Reactive scatter charts — 2026-12-16 (local)

Scatter points bind both coordinates to validated widget expressions. The
renderer plots numeric pairs with trusted SVG primitives and lists coordinates
as text. Invalid coordinate values do not produce dots. Existing category
charts keep their original shape. The playground demonstrates a slider that
updates the plotted order estimate without a model call.

`pnpm typecheck`, `pnpm lint`, `pnpm test` (103), `pnpm build`, and
`git diff --check` passed. `pnpm test:integration` passed 68 tests on disposable
PostgreSQL, including structured stream and history persistence of scatter
points. The Generative UI, conversation deletion and Markdown table Playwright
filter passed 12 tests in Chromium (desktop/mobile web), including live
coordinate changes. Expo `export --platform ios --platform android` passed.
An iOS simulator booted, but the AI Chat development build was not installed;
the signed-in relaunch scenario was not exercised. No live model call was made.

GUI-02G follow-up: the playground regression asserts the plotted movement on
both axes. The scatter example remains separate from the calculator fixture.
The playground and calculator filter passed four desktop/mobile-web tests.

Next: extend the chart catalog with pie charts and heatmaps, and exercise
native relaunch with an installed development build and a synthetic session.

## GUI-02H — Pie charts and heatmaps — 2026-12-16 (local)

The chart catalog now supports `pie` with up to eight distinct parts and
`heatmap` with up to four rows and four columns. Both bind to local state.
The playground demonstrates changing pie shares and heatmap intensities,
preserving numeric text, and displaying missing heatmap cells explicitly.

`pnpm typecheck`, `pnpm lint`, `pnpm test` (104), `pnpm build`, and
`git diff --check` passed. `pnpm test:integration` passed 68 tests on disposable
PostgreSQL, including both chart styles in streamed and saved UI. The
Generative UI, conversation deletion and Markdown table Playwright filter
passed 12 tests in Chromium (desktop/mobile web), including changing sector
geometry, a single-slice circle, and changing heatmap cell text and shading.
Expo `export --platform ios --platform android` passed. Installed-app relaunch
and native assistive technology remain unverified; no live provider was used.

GUI-02H follow-up: pie sectors use two arcs to preserve near-full sectors at
native SVG precision, and long legend labels can shrink beside their swatches.
Native heatmap cells carry row and column names in their accessibility labels.
Blank and whitespace-padded category names are rejected. Typecheck, lint,
104 unit tests, 68 integration tests, the web build, and both native JS exports
passed. The playground and calculator filter passed four desktop/mobile-web
tests. Native screen-reader behavior was not verified on a device.

Next: extend the remaining GUI-02 content and developer component catalog and
verify native relaunch with a development build and a synthetic session.

## GUI-02I — Developer artifacts — 2026-12-16 (local)

The standalone V1 `developer` block renders JSON, a unified diff, or inert
terminal output through the existing copyable code surface. The JSON formatter
preserves numeric precision, key order, duplicate keys, and literal escapes.
Validation bounds source, output, nesting and tokens, rejects unsupported
controls, and preserves a fenced fallback. The playground covers all three
kinds. No artifact can run commands, scripts, or tools.

`pnpm typecheck`, `pnpm lint`, `pnpm test` (105), `pnpm build`, and
`git diff --check` passed. `pnpm test:integration` passed 68 tests on disposable
PostgreSQL, including a formatted developer block in streamed and saved UI.
The Generative UI, conversation deletion and Markdown table Playwright filter
passed 12 tests in Chromium (desktop/mobile web); the final diff-renderer
change was additionally covered by four playground/calculator tests.
Expo `export --platform ios --platform android` passed. Native relaunch
and live model generation were not verified.

GUI-02I follow-up: structured artifacts render and copy the normalized source
directly, preserving trailing whitespace and line breaks. Unified diff coloring
tracks hunk line counts so changes that resemble file headers retain their
addition or removal color. Typecheck, lint, 105 unit tests, the web build, and
both native JS exports passed. Four desktop/mobile-web playground and
calculator tests passed, including exact Chromium clipboard contents and hunk
colors.

Next: add the remaining GUI-02 developer components, including file trees and
a non-executing editor, and verify native relaunch.

## GUI-02J — File trees and local editor — 2026-12-16 (local)

The `file_tree` block shows a bounded hierarchy with keyboard-operable folder
disclosures, inert file names, and a fenced Markdown outline. It cannot access
a filesystem. The `developer` editor provides copy and reset for a transient
plain-text draft; editing cannot run code, change the stored message, or make
a model request. The playground demonstrates both blocks.

`pnpm typecheck`, `pnpm lint`, `pnpm test` (106), `pnpm build`, and
`git diff --check` passed. `pnpm test:integration` passed 68 tests on disposable
PostgreSQL, including both new blocks in the stream and stored history. The
Generative UI, conversation deletion and Markdown table Playwright filter
passed 12 tests in Chromium (desktop/mobile web), including nested folder
visibility, exact editor clipboard contents, reset and restoration of the
original source after reload. Expo `export --platform ios --platform android`
passed; installed-app relaunch remains unverified.

GUI-02J follow-up: the shared file-tree schema now rejects invalid hierarchies
at model parsing, SSE ingestion, and history loading. Chat suspends automatic
scroll-to-end while a widget editor is focused and restores normal follow
behavior on blur or unmount. Typecheck, lint, 106 unit tests, 68 integration
tests, the web build, and both native JS exports passed. Four targeted
desktop/mobile-web tests passed, including streaming new blocks while the
focused editor stays visible and retains its draft. Native keyboard behavior
was not tested on a device.

Next: extend the reusable content and form controls in GUI-02 and verify
native relaunch. GUI-03 providers and media remain open.

## GUI-02K — Composable content — 2026-12-16 (local)

Widget text supports headings, paragraphs, quotes and captions. Ordered and
unordered lists, dividers and literal rich-text spans compose with groups,
repeat templates and visibility conditions. The release guide in the
playground combines these primitives with a toggle that reveals a note.
Model strings are rendered as text and cannot introduce HTML or links.

`pnpm typecheck`, `pnpm lint`, `pnpm test` (107), `pnpm build`, and
`git diff --check` passed. `pnpm test:integration` passed 68 tests on disposable
PostgreSQL, including streamed and persisted widgets with content nodes. The
Generative UI, conversation deletion and Markdown table Playwright filter
passed 12 tests in Chromium (desktop/mobile web), including semantics,
formatting, literal markup and conditional visibility. Expo exports for iOS
and Android passed; native screen-reader and relaunch tests remain outstanding.

GUI-02K follow-up: web widget titles and subheadings expose levels two and
three; ordered and unordered lists use native HTML list elements. Blank
headings fail the shared schema without changing existing paragraph behavior.
Typecheck, lint, 107 unit tests, 68 integration tests, the web build, and both
native JS exports passed. Four targeted desktop/mobile-web tests passed,
including heading levels and ordered-list markup.

Next: extend form controls and verify native relaunch.

## GUI-02L — Transient form inputs — 2026-12-16 (local)

The `text_input` node binds to a bounded `text` field and supports single-line
and multiline entry. Expressions compare strings with `eq` or count UTF-16
units with `length`; other numeric operators do not coerce strings. Drafts are
never persisted, restored, logged, or sent to the model. The release brief in
the playground demonstrates reactive feedback and reset. The code editor,
numeric input and text input share focus protection in a streaming chat.

`pnpm typecheck`, `pnpm lint`, `pnpm test` (108), `pnpm build`, and
`git diff --check` passed. `pnpm test:integration` passed 68 tests on disposable
PostgreSQL, including text field definitions in streamed and saved UI. The
Generative UI, conversation deletion and Markdown table Playwright filter
passed 12 tests in Chromium (desktop/mobile web), including live multiline
input, conditional feedback and reset. Expo iOS and Android JS exports passed.
Native keyboard and installed-app relaunch behavior were not verified.

GUI-02L follow-up: reset replaces the text input instance so delayed events
from the previous input cannot restore the draft. Model button actions that
write any persisted field cannot depend on transient text directly or via
derived values, enabled conditions, or ancestor visibility. Typecheck, lint,
109 unit tests, 68 integration tests, the web build, and both native JS exports
passed. Four desktop/mobile-web tests passed, including replacement of the
input element after reset. Late native events were not reproduced on a device.

Next: extend choice and date controls and verify native relaunch.

## GUI-02M — Select, checkbox, and date controls — 2026-12-16 (local)

Choice fields can use a select instead of radios, and boolean fields can use a
checkbox instead of a switch. Web uses native HTML select and checkbox
elements. The date field uses a bounded Gregorian calendar with date-only UTC
arithmetic, leap-day validation, and no calendar or backend access. Selected
dates are transient, like text fields, and are not logged or restored.

`pnpm typecheck`, `pnpm lint`, `pnpm test` (110), `pnpm build`, and
`git diff --check` passed. `pnpm test:integration` passed 68 tests on disposable
PostgreSQL, including date and select definitions in streaming and history.
The Generative UI, conversation deletion and Markdown table Playwright filter
passed 12 tests in Chromium (desktop/mobile web), including keyboard checkbox
activation, changing the select, leap day, date boundaries and reset. Both
Expo native JS exports passed. Native interaction and relaunch remain
unverified on an installed build.

GUI-02M follow-up: transient conditions cannot gate controls that change or
reset persisted inputs. The selected date exposes a pressed state on web.
Hidden widget panels release scroll suppression, and the web calendar
releases it when focus leaves the open control. Typecheck, lint, 110 unit
tests, 68 integration tests, the web build, and both native JS exports passed.
Six targeted desktop/mobile-web tests passed, including exposing the selected
day and resuming stream following after blur. Native screen-reader behavior
was not verified on a device.

Next: extend the remaining structured data primitives and open GUI-03 for
provider routing and media integration.

## GUI-02N — Structured facts, timelines, and badges — 2026-12-16 (local)

The widget catalog now includes reactive named facts (`key_value`), descriptive
status badges, and chronological timelines with an optional reactive
step-by-step mode. The handover example combines these primitives with a slider:
changing the step updates the facts, completion states, and status badge
locally. All three primitives are allowed in bounded read-only repeats.

`pnpm typecheck`, `pnpm lint`, `pnpm test` (111), `pnpm build`, and
`git diff --check` passed. `pnpm test:integration` passed 68 tests on disposable
PostgreSQL, including named facts and timeline definitions in streamed and saved
widgets. The Generative UI, conversation deletion and Markdown table Playwright
filter passed 14 tests in Chromium (desktop/mobile web), including current-step
semantics and reactive values. Expo iOS and Android JS exports passed.
Installed-app relaunch remains unverified.

GUI-02N follow-up: named facts render selectable literal cells preserving
whitespace and line breaks, with a level-three heading on web. A native
timeline row presents its number, label, time, details and status as one
accessibility element. Typecheck, lint, 111 unit tests, the web build and both
native JS exports passed. Four targeted desktop/mobile-web tests passed,
including exact multiline values and level-three headings. TalkBack and
VoiceOver were not run on a device.

Next: GUI-03 provider routing and media integration. Remaining custom vector
visualization and native verification are tracked separately.

## GUI-03A — OpenRouter usage probe — 2026-12-16 (local)

Direct local model routes are deferred. The live probe compares paired
synthetic prompts with the Generative UI catalog off and on, using the existing
OpenRouter streaming adapter and UI frame decoder. It reports provider usage
and whether valid blocks were decoded before the stream ended.

`pnpm typecheck`, `pnpm lint`, `pnpm test` (112), and `git diff --check` passed
on Node 24.2.0 / pnpm 12.18.0. The new synthetic SSE test checks prompt parity,
early decoding, invalid frames, and usage. Running
`node --env-file-if-exists=.env scripts/probe-openrouter-ui.ts` exited 1
with missing configuration and made no network calls. Live usage is blocked
until an authorized sandbox key and explicit model are supplied. Native
JSON-schema output was not added by this probe.

Next: run the paired OpenRouter samples when configured; continue GUI-03
with trusted image search and gallery delivery.

## GUI-03B — Capability-aware OpenRouter streaming — 2026-12-16 (local)

New runs pin whether the fresh model catalog advertises structured output.
The worker negotiates JSON-schema or framed text before submission, accounts
for the schema in the context and projected cost, and reduces the catalog or
uses Markdown when context is tight. Complete structured records feed the
same V1 validator and persisted SSE events as framed output. Existing tool
calls and approvals are unchanged. Rejected or interrupted requests are not
reissued in another format.

The targeted Node 26.13.0 unit check
`pnpm test packages/agent-runtime/src/structured-ui-stream.test.ts packages/integrations/src/openrouter.test.ts`
passed all 18 tests. The live probe still exits before sending a request
without an authorized key and model; live usage remains unverified.

## GUI-03C / GUI-04 — Gallery delivery, reviewed actions, and release checks

The worker can resolve a semantic gallery query through Tavily and stores
sanitized previews in private Storage. History and SSE carry opaque IDs;
the browser obtains signed image URLs on demand. A widget can submit a
reviewed follow-up or form through the existing chat API, or request the
existing exact-argument approval for a Gmail draft. The procedure does not
send email. The diagram renderer accepts bounded typed vector shapes without
raw SVG. The web deployment configuration includes an enforcing CSP.

On Node 26.13.0, `pnpm test:integration` passed 71 tests on disposable
PostgreSQL, including structured records committed mid-stream, gallery
ownership, and the authorized widget intent. The production web export
passed `node deploy/csp-smoke.mjs` in Chromium with synthetic OAuth callback,
signed media and SSE. Staging has not been updated or verified with the new
policy. Live OpenRouter and Tavily verification still needs authorized
sandbox credentials.

On Node 26.13.0, `pnpm typecheck`, `pnpm lint`, `pnpm test` (126),
`pnpm build`, and `git diff --check` passed. The Generative UI, conversation
deletion and Markdown Playwright filter covered 22 desktop/mobile-web cases:
18 passed initially, three hit their overall timeout under build load, and
one incorrectly assumed Chromium would make exactly one HTTP image request
per signed URL. The fixture now tracks distinct URLs and consistently fails
the first signing revision. All eight targeted gallery, calculator, vector,
and playground cases passed on the rerun with `--timeout 90000`. The gallery
and vector headings use level two on web, covered by the same rerun.

`expo export --platform ios --platform android` passed on Node 26.13.0.
The JS exports are not evidence of installed-app state restoration.

The playground now previews both reviewed action types using a local handler
that neither sends a chat message nor creates a Gmail draft. The two
`pnpm test:e2e --timeout 90000 --grep 'Generative UI playground previews actions'`
cases passed on desktop and mobile web; client typecheck and targeted ESLint
passed after this addition.

The installed iOS and Android debug apps both restored native widget state
after a process restart: `quantity=7`, `price=25`, `fee=0`, `budget=50`.
The fresh ARM64 Android debug build also passed an installed-app chat check
on a Pixel Tablet API 35 emulator: rendered control handlers changed the
quantity to `3`, and after `am force-stop` and `am start`, reopening the
synthetic chat restored the quantity and `30 USD` total while the unsent
composer draft was empty. Gestures and screen readers were not tested.
On iOS 27.2 only the storage-adapter check passed; the installed build could
not open the chat because `ExponentImagePicker` was missing. A fresh iOS
debug build with the image picker linked is still needed for the chat check.

GUI-03/04 review follow-up: gallery images have native accessibility labels
without duplicate web image roles. The gallery keeps open previews during
temporary status failures and removes them when access is denied. Gallery
and action controls keep or restore keyboard focus, and reviewed follow-ups
explain known model incompatibilities without disabling Gmail draft approval.
On Node 26.13.0, `pnpm test` passed 126 tests. Targeted Playwright runs
passed eight form, draft and playground cases, plus the two gallery cases
after correcting the web image role, on desktop and mobile web.
`node_modules/.bin/eslint .`,
`node_modules/.bin/tsc --noEmit --project apps/client/tsconfig.json`, and
`git diff --check` passed.

Next: run the OpenRouter probe with a sandbox key, verify the live image
provider with private Storage configured, and exercise the enforcing CSP
on an authorized staging deployment.

## Chat reply suggestion regression — 2026-12-16

Reply suggestions now use the shared send prerequisites without requiring
existing composer text. The regression test reproduced the ignored click
after a reload with an empty composer and passed on desktop and mobile web
after the fix (`pnpm test:e2e --timeout 90000 --grep 'reply suggestions appear|attachments.*ready'`).
The image paste and send scenario (`--grep 'an image pasted into the composer'`)
also passed on desktop and mobile web.
On Node 26.13.0, client typecheck, ESLint, `git diff --check`, and `pnpm test`
(126 tests) passed. This fix is client-only; no migration is needed.

## GUI-03 presentation follow-up — 2026-12-16

The UI prompt now ties component selection to the user's goal even if no
format was named: diagrams for structure and interactions, comparison tables
for multiple criteria, charts for available data, and widgets for useful
what-if calculations, practice, or task tracking. Markdown remains valid
when a block adds no value. The compact fallback still offers only tables
and code.

Graph diagrams use wrapping native text for wider nodes and numbered edge
labels with expandable text details. The existing protocol, saved messages,
and vector renderer are unchanged. Live model output was not checked.
On Node 26.13.0, `pnpm typecheck`, `pnpm lint`, `pnpm test` (126), and
`git diff --check` passed. The Playwright filter
`--grep 'Generative UI (playground composes|diagram wraps|vector has)'`
passed six desktop/mobile-web cases, including wrapped Cyrillic labels,
non-overlapping markers at a self-loop, and keyboard focus on the details
toggle. Native rendering was not rechecked.

The worker prompt now also recommends a compact diagram for short definition
questions when relationships or boundaries are central to the concept.
Agent-runtime typecheck, lint, and all 126 unit tests passed on Node 26.13.0.
Live model behavior for this follow-up has not been verified.

## GUI-05 — Presentation selection in the same model request

The full structured-output catalog now asks the model to choose text,
comparison, diagram, or interactive before drafting the answer. The worker
streams a valid primary block as soon as the opening closes. A missing or
mismatched frame gives the existing unavailable block while valid explanation
segments still render. Plain, compact, and framed fallbacks are preserved.
The change does not add provider calls or change API, database, or client
contracts.

On Node 26.13.0, `pnpm typecheck`, `pnpm lint`, `pnpm test` (139 tests), and
`git diff --check` passed. `pnpm test:integration` passed 72 tests against
disposable PostgreSQL, including both valid and invalid diagram openings,
incremental persistence, and one model request. The strict OpenRouter request
was verified with a synthetic adapter test; live Haiku format selection and
rollout are pending.

## GUI-06 — Enable Generative UI by default

Migration `0018_enable_generative_ui_by_default.sql` enables Generative UI
for existing profiles and changes the default for new profiles. It bumps
the version and timestamp only for profiles it changes. Users can still
turn the setting off. Active runs and saved messages are unchanged.

A disposable PostgreSQL upgrade verified the backfill, unchanged versions
for already-enabled profiles, and the new insert default. On Node 26.13.0,
`pnpm typecheck`, `pnpm lint`, `pnpm test` (139), `pnpm test:integration`
(72), and `git diff --check` passed. The migration has not been applied to
production.

## T13 — Composer focus and send continuity

The composer uses one narrower width on the start screen and in the thread.
Sending shows the user message and pending reply before the network response;
the same rows remain mounted when the server assigns message IDs. The composer
stays mounted as the greeting gives way to the conversation. Chat entry,
navigation, and sending no longer programmatically focus the composer.
Desktop Enter keeps existing focus and a failed send restores the draft if
the composer is still empty. No API or database change is required.

On Node 26.13.0, `pnpm typecheck`, `pnpm lint`, `pnpm test` (139 tests), and
`git diff --check` passed. The targeted Playwright run passed 18 desktop and
mobile web cases covering initial send, draft recovery, replies, attachments,
chat switching, reduced motion, effort, and widget focus. The Settings and
desktop Library-tooltip failures in the broader run also reproduced on
unmodified baseline `557091e`; they are outside this fix.

The navigation follow-up keeps the submitted draft and retry attachments
available when navigating away during a send. A late acknowledgement
updates the conversation cache without reopening it on screen. History and
run polling pause while an optimistic send is visible, preventing a second
copy from arriving before acknowledgement. The composer also has a larger
side inset on small screens. `pnpm typecheck`, `pnpm lint`, `pnpm test`
(139 tests), and the targeted `pnpm test:e2e` run (16 desktop/mobile web
cases, including draft and attachment recovery and late acknowledgement)
passed.

Next: verify the keyboard behavior in installed iOS and Android builds (T13).

## Chat scroll, new-chat focus, narrower composer

Sending while pinned to the bottom keeps following the generating answer.
Content growth no longer clears that pin; only an upward scroll does.
New chat focuses the composer. The composer max width is 560.
Landing on the start screen still does not steal focus.
A running chat in the sidebar uses a twinkling spark instead of the system spinner.
Message edit opens to the text height (one line stays under 96px) and stops growing at 220px.

Checks on Node (client `tsc --noEmit`, eslint on `chat.tsx` and `composer-input.tsx`): passed.
Playwright desktop and mobile-web: first-send mount, new-chat focus, stream follow,
and Generative UI block streaming passed.

## Draft panel edits the document, not Markdown source

The right-hand draft is a document: headings, paragraphs, lists, and tables are edited in place. The toolbar changes the focused block. Autosave still sends those blocks, and Create file is unchanged. The Markdown source field is gone. Inline bold is not offered, because a file block has no inline marks. The system prompt tells the model to put the whole document in `draft_document` and to answer with one short sentence.

Checks: `vitest run apps/client/src/draft-blocks.test.ts` (6 passed); `tsc --noEmit` for the client and agent-runtime; eslint on the touched files. Playwright "a drafted document opens in a side panel, saves edits, and creates the file" passed on desktop and mobile web. Not verified with a live model.

## Prep plan, next steps, and progress panel

One open chat keeps a preparation snapshot in memory. The client sends it with the message and with retry. The worker stores it on the run checkpoint, passes it to the model as data, and merges the `<prep>` block so existing topic order is kept, a removed title stays out unless the user names it, and a named topic is inserted into that order. The merged snapshot is returned on the live `run.completed` event and is not written onto the message. Reopening a chat starts the plan over.

The progress column is 300 px on the right at width 1024 and above, unless the file editor or work tools are open. Then, and below 1024, it is a header button and does not cover the editor. Next steps render under the latest answer. A task-of-the-day step counts down 25 minutes on screen without a notification. Check mode does not clear topics.

Checks: `pnpm typecheck`; eslint on the touched files; `pnpm test` (146). No migration. Not exercised in a signed-in browser or against a live model.

## Release — composer, draft editor, and prep plan — 2026-12-16

Runtime and web release `20261216T103043Z` from commit `3fd4df1` (also includes `10d4df7`). Archive sha256 `c8f7d8226ae5136e5ba55e9dedb621ff2989b885a94674273e95722cfdad52bc`. Previous runtime `20261215T225042Z` and previous web `20261216T012802Z` kept for rollback. No migration. Caddy was not changed. Install switched both symlinks, restarted API and worker, and readiness reported database and queue ok. Public home returned 200 and anonymous profile 401. The hosted bundle contains the progress panel and the document draft editor; the worker copy contains the prep merge rules. Journal showed no error entries after the restart. Not verified in a signed-in browser or against a live model. The release is merged to `master` so the GitHub web deploy keeps this client.

## Progress cards and draft resize — 2026-12-16

The progress column stays closed until the header button opens it. Topics are cards with a mastery bar; choosing one makes it current and returns the previous current topic to not started, while mastered topics stay. A step sends its own title. Start check sends the short line "Check this topic." A new draft opens at half the window width, then keeps a dragged width. On web the resize handle captures the pointer and turns off text selection until the pointer is released.

Checks: `vitest run packages/contracts/src/prep.test.ts` (6 passed); client `tsc --noEmit`; eslint on the touched files. Not exercised in a signed-in browser. The web client is published from `master`; API and worker are unchanged.

## Compact quiz frames — 2026-12-16

A check question is a short `quiz` frame: question, 3 or 4 choices, and the index of the correct one. The parser builds the button widget itself. An extra field no longer rejects the frame. The behavior prompt tells the model to use that frame and not to assemble widget state.

Published as release `20261216T121025Z` (commit `27a2292`). Runtime is `/opt/ai-chat/releases/20261216T121025Z` and web is `/srv/ai-chat/releases/20261216T121025Z`. Archive sha256 `b84be505fdb4975918cf8a16adb38a6afc24efb0d1316110d8522a3c342ce688`. Caddy was not changed. Previous runtime `20261216T114906Z`, previous web `20261216T115349Z`. Readiness returned database and queue ok. The live worker prompt contains `"type":"quiz"`. No migration. A signed-in next-question check was not run.

## Session pool cap — 2026-12-16

Supabase session mode allows 15 clients. The API pool, the worker pool, and pg-boss each defaulted to 10, and open chat traffic keeps those connections checked out. The API and worker pools are now capped at 4, and the queue pool at 3, so a full set is 11. Extra requests wait on the local pool instead of opening another database session.

Published as release `20261216T114906Z` (commit `d4e7aad`). Runtime is `/opt/ai-chat/releases/20261216T114906Z` and web is `/srv/ai-chat/releases/20261216T114906Z`. Archive sha256 `aa72f094b1f1325b43c3b7995745fc2c0ff27b71b9faf616b2aa8343162b23f9`. Caddy was not changed. Previous runtime `20261216T112213Z`, previous web `20261216T112827Z`. Readiness returned database and queue ok. Home returned 200 and an anonymous profile request returned 401. The live source has pool max 4 and queue max 3. No migration.

## Practice attempts and quiz checks — 2026-12-16

A step opens in its card. A written attempt is sent as the learner's answer, with `practice` on that request only. A quiz step and Start check ask for one multiple-choice question. The merged snapshot clears `practice`. The behavior prompt tells the model not to perform the step and, in check mode, to emit one interactive question instead of a review. `practice` is optional so older checkpoints still parse.

Published together as release `20261216T112213Z` (commit `b39674e`). Runtime is `/opt/ai-chat/releases/20261216T112213Z` and web is `/srv/ai-chat/releases/20261216T112213Z`. Archive sha256 `618d48d93a51c4c1c700f4afde5020d402aeab6037c9bc12fa88cb98135a5b02`. Caddy was not changed. Previous runtime `20261216T103043Z`, previous web `20261216T111041Z`. Readiness returned database and queue ok. Home returned 200 and an anonymous profile request returned 401. The live worker source contains “Do not perform the step” and the live web bundle contains “Quiz me with options.” No migration. Signed-in browser check of a live model quiz was not run.

## Source text uploads — 2026-12-16

Photos, Word, PDF, TXT, and Markdown stay as they were. The same upload gate now also accepts source and data text: `js`, `jsx`, `mjs`, `cjs`, `ts`, `tsx`, `html`, `htm`, `css`, `scss`, `sql`, `cs`, `xml`, `json`, `yaml`, `yml`, `py`, `java`, `go`, `rs`, `php`, `sh`, `vue`. The client picker, reserve check, and extractor share one extension list. Those files are decoded as UTF-8 and stored as plain text. Invalid UTF-8 and NUL bytes are rejected. HTML and XML are not parsed.

Checks on Node 26: `vitest run apps/client/src/upload.test.ts packages/integrations/src/extract.test.ts` (13 passed); eslint on the touched files; `tsc --noEmit` for contracts, database, integrations, and client. No migration.

Published as release `20261216T160509Z` (commit `3d42c09`). Runtime is `/opt/ai-chat/releases/20261216T160509Z` and web is `/srv/ai-chat/releases/20261216T160509Z`. Archive sha256 `32c281e10aed5ca69abcb6fe0cf2c9501ed9eb11c0356d591182c81660d96761`. Caddy was not changed. Previous runtime `20261216T121025Z`, previous web `20261216T121454Z`. Readiness returned database and queue ok. Home returned 200 and an anonymous profile request returned 401. The live web bundle contains the source-file hint and the live runtime contains the shared extension list. Journal showed no error entries after the restart. A signed-in file dialog was not clicked.

## iOS launch crash — ExponentImagePicker — 2026-12-17

The 16 Dec archive `1.2.1` (1) closed on launch because `main.jsbundle` imports `expo-image-picker` from the home screen, and `Podfile.lock` from 14 Nov did not link `ExpoImagePicker`. A Debug install on the iPhone 18 Pro simulator (iOS 27.2) reproduced `Cannot find native module 'ExponentImagePicker'` from `upload.ts` → `chat.tsx` → `app/index.tsx`.

`pod install` added `ExpoImagePicker` 58.0.10 and registered `ImagePickerModule` as `ExponentImagePicker`. `Info.plist` now has the camera and photo usage strings from `app.json`. `CURRENT_PROJECT_VERSION` is 2. Debug rebuild succeeded. The same simulator relaunched, stayed running (pid 13506), and Metro logged no further image-picker error. Android was not rebuilt. The phone still has archive build 1 until a new archive is installed. The `apps/client/ios` tree is gitignored.

## VPS self-host cutover — 2026-12-22

Production left hosted Supabase. Runtime and web release `20261222T113316Z` are live at
`https://chat.agent-gabena.site`. Previous runtime `20261216T160509Z` and previous web
`20261216T161527Z` remain on disk. PostgreSQL 17 on the VPS holds the restored public dump:
9 profiles, 146 conversations, 142 file rows, and migration `0019_local_auth.sql`. All 9
Google identities map to existing profiles. The API issues HS256 sessions. Private objects
live under `/var/lib/ai-chat/objects`. Live Caddy kept the `chat.agent-gabena.site` hostname,
now allows same-origin CSP and 21MB bodies, and still proxies `/v1/*`.

Checks: public `/health/ready` returned database and queue ok; home and `/sign-in` returned
200; anonymous `/v1/profile` returned 401; `/v1/auth/google/start` returned a Google URL with
redirect `https://chat.agent-gabena.site/v1/auth/google/callback` and scopes
`openid email profile`. The sign-in page rendered and the Google button reached Google.
Google then returned `redirect_uri_mismatch` because that callback is not registered yet.
A hosted Storage object download still returned 402, so `/var/lib/ai-chat/objects` is empty.
Users must sign in with Google again after the redirect URI is added. Existing file bytes
stay unavailable until Storage download works or the files are uploaded again.

Next: add the Google Cloud redirect URIs, then copy objects if Storage download recovers.

## Google redirect URIs accepted — 2026-12-22

The owner added the production callback URIs. `/v1/auth/google/start` still returns
`https://chat.agent-gabena.site/v1/auth/google/callback` with scopes `openid email profile`.
Google authorize for that URI and for
`https://chat.agent-gabena.site/integrations/google/callback` now lands on the Google
account chooser instead of `redirect_uri_mismatch`. The live sign-in button reached the
same chooser for application "AI Chat". Completing login was not possible here: the listed
Google account is signed out in this browser. Hosted Storage download still returned 402,
and `/var/lib/ai-chat/objects` is still empty.

Next: owner signs in with Google; copy objects if Storage download recovers.

## Attachment recovery after VPS storage cutover — 2026-12-24

PostgreSQL was migrated at cutover; historical Storage bytes were not. Production
release `20261222T113316Z` still serves `/var/lib/ai-chat/objects` with 10 local
files. Ready rows: 124. Missing ready objects: 114 (102 images, 12 documents) in
33 chats and 109 message links. Present post-cutover objects: 10, all images, size
and SHA-256 matched. Local mismatches: 0. Three runs failed `ATTACHMENT_UNAVAILABLE`
on 2026-12-23. Hosted bucket metadata still lists; object download still returns
`402 exceed_egress_quota`. New PNG uploads after cutover succeeded. Six later
`PUT /v1/objects/upload` 500s left no MIME in remaining logs; a JSON content-type
PUT previously hit Fastify's default parser and `Buffer.from(object)`.

Local code now keeps chat history usable when an image object is missing, shows an
unavailable attachment card with a composer remove control, returns 404
`ATTACHMENT_UNAVAILABLE` after the owner check, reads signed PUT bodies as raw
bytes for every allowed type, and includes an idempotent restore script. Restore
was tested on synthetic files only.

Checks on Node v24.2.0, local PostgreSQL `localhost:54329`: `pnpm typecheck`,
`pnpm lint`, `pnpm test` (154), `DATABASE_URL=postgres://postgres@127.0.0.1:54329/ai_chat pnpm test:integration`
(76). Signed-in browser verification of the unavailable card was not run. Native
builds were not run.

Backup before any later production change:
`/var/backups/ai-chat/pre-attachment-fix-20261224T162413Z/postgres.dump`
sha256 `22fea5395c857c298cf0ddbacbf62d20caa1993b002d5555e1e36d66fcb92547`;
`objects.tar.gz` sha256 `5ab439b33d32998795c4f54be7da2a560fd9d247d27ec4036122dada7bc914b3`.
`pg_restore -l` succeeded. Production services remained active.

Published as release `20261224T162944Z` from commit `5992be1`. Runtime is
`/opt/ai-chat/releases/20261224T162944Z` and web is
`/srv/ai-chat/releases/20261224T162944Z`. Archive sha256
`bd0ec0613a2c8b64b4de43d22b7ae18429c0e284d743b7c7a6515f0f0d1b18ea`. Previous
runtime and web `20261222T113316Z` remain on disk. Caddy was not changed.
No migration. Readiness returned database and queue ok. Home and `/sign-in`
returned 200; anonymous `/v1/profile` returned 401. A present PNG capability
download returned 200. A missing ready object capability download returned 404
`ATTACHMENT_UNAVAILABLE`. The live API source contains `ATTACHMENT_UNAVAILABLE`
and the live web bundle contains `Attachment temporarily unavailable`. Journal
showed no error entries after the restart. `/var/lib/ai-chat/objects` still has
10 files. A signed-in browser check of an old chat was not run.

Next: copy objects if Storage download recovers. Rollback is the previous
release pair `20261222T113316Z` plus the dump and object archive above.

## T13 / UI-01 through UI-08 — Open UI chat redesign — 2026-12-24

Owner request: adapt the [Open UI ChatGPT collection](https://github.com/21ar/open-ui/blob/main/browse/app-chatgpt-49526526.md)
and interactions from clips 2200, 2053 and 1977. The existing app identity, Expo client,
provider contracts and approval flows remain in place.

- UI-01: shared geometry, typography, blue action color and elevation. The dark canvas
  and history are black, with charcoal surfaces.
- UI-02: the empty composer fits on one line and expands for typing on narrow screens.
  The input reserves the measured width of the actions and stays mounted during layout
  changes. New concise English and Russian placeholders.
- UI-03: adjusted bubble padding and thread spacing. Web animates entry with opacity
  and translation. Animating row geometry on the web left a streaming response shorter
  than its children. The scroll handler distinguishes a height correction from scrolling up.
- UI-04: compact header icons on narrow screens, rounded model selector, history rows,
  accessible history actions, disabled-row hover feedback and search surface.
- UI-05: tools and model selection use grouped rows. Tap the effort button in an
  existing supported chat to open a horizontal track or use the labeled options. Only
  the default and the selected model's advertised choices are shown.
- UI-06: narrow dialogs open from below. Settings fills the narrow viewport and groups
  preferences. Desktop keeps centered dialogs.
- UI-07: hold effort for 350 ms and move vertically to preview choices, release to apply.
  Drag the grip above the narrow composer up 76 points to open a fresh draft. Reversing
  below the threshold cancels. The grip is absent during uploads, pending sends, expanded
  editing and when files are attached. Ordinary navigation remains available. Web uses
  backdrop blur on the effort picker. Native uses a dimmed background.
- UI-08: consistent widget cards, tabs, accordions, charts and question choices. Existing
  contracts, saved state and review boundaries are unchanged.

Validation on macOS, Node 26.13.0 and pnpm 12.18.0, using synthetic data:
`pnpm typecheck`, `pnpm lint`, `pnpm test` (154 passed in 38 files) and `git diff --check` passed.
The first full browser run had 77 passes and 17 failures. Updated stale navigation,
localization and pin fixtures. The existing Projects sidebar entry is disabled by design,
so workspace tests verify this and exercise the workspace directly via its route.
Fixed the history menu semantics, tooltip and web streaming scroll behavior.
`EXPO_OFFLINE=1 pnpm exec playwright test --workers=2 -g 'resumes following|streams blocks|sidebar row menu'`
passed all six cases on desktop and mobile web.

Final run: `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts --workers=2`
passed 94/94 (desktop Chrome and Chromium mobile emulation, 2 minutes). This includes
mouse dragging, long press, keyboard Enter/Escape, short and full touch pulls through
Chromium, theme, localization, attachment, settings, approval and widget checks.
Reviewed screenshots of the composer, active conversation, settings, tools, pull gesture
and slider. `EXPO_OFFLINE=1 EXPO_PUBLIC_API_URL=http://localhost:3001 EXPO_PUBLIC_SUPABASE_URL=https://synthetic.supabase.co EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=synthetic-public-key pnpm --filter @ai-chat/client exec expo export --platform all --max-workers 2 --output-dir /tmp/ai-ui6-export`
passed for web, Android and iOS. No new configuration, migrations, live provider calls
or release. Next: T13 native verification on installed iOS and Android clients with
synthetic sessions, including keyboard, safe areas, haptics, screen reader and gestures.

## T13 / T19 — Post-redesign build verification — 2026-12-24

Local macOS ARM64, Node 26.13.0, pnpm 12.18.0. No deployment, installation on a
device, signing for distribution, migration or provider call.

- `pnpm build` passed (API and worker typecheck plus the Expo web export). Used
  synthetic client configuration for the initial build. Repeated the web export
  with the API origin required by deploy-web.yml and the local public Supabase
  settings, without modifying .env. The workflow origin and forbidden-pattern
  checks passed. GitHub secrets and the remote pipeline were not exercised.
- `pod install --no-repo-update` synchronized the ignored iOS project with the
  client, including ExpoImagePicker 58.0.10. On Xcode 26.2, Swift 6.2.3 failed in
  JavaScriptObject.swift:946 with the known Expo #52754 diagnostic. Added a narrow
  pnpm patch based on Expo PR #54073 to wrap the pointer borrowed only by the
  synchronous actor closure. No SDK version changes or global Swift flag changes.
  The ExpoModulesJSI xcframework then compiled successfully.
- `pnpm install --lockfile-only --ignore-scripts`, `pnpm install --frozen-lockfile`,
  `pnpm typecheck`, `pnpm lint`, `pnpm test` (154 passed), `git diff --check` passed.
  From apps/client, `pnpm exec expo export --platform ios --platform android --output-dir /tmp/ai-ui-native-check --max-workers 2`
  and `node --env-file=../../.env node_modules/expo/bin/cli export --platform web`
  passed after the patch. No additional application configuration is needed.
- Android with JDK 17 and Gradle 9.4.1: first offline attempt lacked the Foojay
  resolver. From apps/client/android, `./gradlew :app:assembleDebug -PreactNativeArchitectures=arm64-v8a --max-workers=3`
  passed in 5m29s. Repeating with `--offline` passed in 8s. `unzip -tq app/build/outputs/apk/debug/app-debug.apk`
  passed. Gradle reported deprecations for a future 10.x upgrade.
- iOS after the patch, from apps/client/ios: `pod install --no-repo-update` then
  `xcodebuild -workspace AIChat.xcworkspace -scheme AIChat -configuration Debug -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' -jobs 3 ARCHS=arm64 CODE_SIGNING_ALLOWED=NO build`
  passed with BUILD SUCCEEDED on Xcode 26.2. The generated module provider imports ExpoImagePicker.
- Next: T13 native interaction checks. Debug compilation does not verify installed
  behavior or signed release builds. Database integration tests were not repeated
  in this build check (no local Docker daemon).

## 2026-12-24 — T13, T19, CHAT-206, CHAT-207, GUI-02, GUI-04 review follow-up

Addressed the 14 review findings across session retries, deleted draft visibility,
versioned DOCX creation, model and branch validation, pending settings, effort on
edit and retry, slow scrolling, sidebar routes, photo history, late uploads, draft
flush on navigation, unsupported effort, waiting-input alerts and expanded input.
The desktop composer allows 760 px of actual field width. Wide hierarchies use
an indented outline with an optional full graph. Other diagrams have a fitted view.
Improved widget overflow, labels and accessible controls. Practice cards require an
explicit request in the current turn. English and Russian phrase matching can miss
unusual wording.

Verified on macOS with Node 26.13.0 and pnpm 12.18.0 using synthetic fixtures.

- `pnpm typecheck`, `pnpm lint` and `pnpm test` passed, 159 tests across 39 files.
- `DATABASE_URL=postgres://scratch@127.0.0.1:56437/postgres pnpm test:integration`
  passed 74 tests across 16 files on isolated PostgreSQL 17, including migration
  0019 (renumbered to 0020 during integration), concurrent DOCX creation and retry after storage failure. Stopped the temporary server.
- `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts --workers=2 --output=/tmp/chat-reg-browser`
  passed 108 desktop and mobile-web cases after fixing the effort radio checked state.
- After refining practice matching and screenshot positioning,
  `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts --workers=2 -g 'practice cards|wide hierarchy|pending effort|slow upward|late upload|switching chats flushes' --output=/tmp/chat-reg-new`
  passed 14 cases. Inspected the mobile hierarchy with six branches.
- With offline Expo and synthetic public configuration, `pnpm build` and
  `pnpm --filter @ai-chat/client exec expo export --platform ios --platform android --output-dir /tmp/reg-mobile-final --max-workers 2` passed.
- `git diff --check` passed.

Before rollout run `pnpm migrate` and coordinate client and API updates for the
required If-Match header on new draft exports. Storage and database commits are
separate, so a process crash after upload can leave an unlinked object.
No remote migration or deployment performed. Next T13 and GUI-04 installed-device
checks and T19 live provider verification require a configured test environment.

## 2026-12-24 — GUI-03B, GUI-04 live model and layout follow-up

Used the OpenRouter streaming adapter with an ephemeral owner-authorized test
key and synthetic Russian prompts only. Checked the catalog and parameter support
before sampling anthropic/claude-haiku-5.5 and deepseek/deepseek-v4.1-flash-1214.
The live harness ran with `node --input-type=module -e`, using
`fetchModelCatalog`, `planUiOutput` and `createOpenRouterModel().complete`.
No external tools were offered. The first eight calls used a short probe prompt
and 3,200 output tokens. One Claude calculator stopped at that cap. Eight more
used the runtime system prompt, empty preparation context and an 8,192-token
test ceiling. Both produced a tree, calculator, comparison and plain answer.
Two additional hierarchy calls checked the direction of reporting relationships
after Claude described it backwards once. Across 18 calls the adapter estimated
about USD 0.0265. No user messages, keys or provider transcripts were added to Git.

Fixed mixed prose and standalone UI frames, duplicate primary blocks and missing
tree titles observed in DeepSeek samples. Preserved schema validation, fenced
examples and text fallback. Reused the chat card surface, responsive grouped
hierarchies, measured chart geometry, short comparison columns, and themed controls.
The initial full browser pass exposed two long-cell scrolling regressions and
a layout assertion that sampled two different frames during scroll. Kept wide
cells scrollable and sampled both branches together.

Checks on macOS, Node 26.13.0 and pnpm 12.18.0

- `pnpm typecheck`, `pnpm lint`, `git diff --check` and `pnpm test` passed (163 tests).
- `DATABASE_URL=postgres://scratch@127.0.0.1:56437/postgres pnpm test:integration`
  passed 74 tests. Stopped the temporary PostgreSQL 17 instance.
- `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts --workers=2 --output=/tmp/gui-full`
  passed 109 of 112 before the corrections above.
- `EXPO_OFFLINE=1 REPLAY_DIR=/tmp/live-gui-IsEmZm pnpm exec playwright test e2e/local-replay.spec.ts e2e/chat.spec.ts -g 'live .*json|Generative UI calculator|three-level hierarchy|responsive generated card|wide hierarchy|Generative UI streams' --workers=2 --output=/tmp/gui-verified`
  passed 32 of 32 after corrections, including all three previous failures.
  The temporary harness replayed 11 captured responses through the structured
  decoder and chat fixture on desktop and mobile-web Chrome. Verified the
  six-seat result of 72 and inspected the light and dark screenshots.
  Removed the temporary replay spec. Permanent regression cases use synthetic data.
- `pnpm build` and `pnpm --filter @ai-chat/client exec expo export --platform ios --platform android --output-dir /tmp/gui-mobile-export --max-workers 2`
  passed with offline Expo and synthetic public configuration.

Next GUI-04 and T13 installed-device checks. Live adapter and browser replay were
separate. No signed release, authenticated live chat or production deployment.

## 2026-12-24 — T13 / T19 master integration

Rebased the local review changes on bf0c9b3. Preserved the mobile model header,
local login and attachment recovery, including both attachment test groups.
Guarded refresh and sign-out completion against a changed local session and
passed the draft upload abort signal through to the filesystem write.
Migration 0019 is already used by local auth. Apply 0020_draft_visibility.sql
via `pnpm migrate` before updating the API and client. Preview screenshots stay local.

On macOS with Node 26.13.0 and pnpm 12.18.0, `pnpm install --frozen-lockfile`,
`pnpm typecheck`, `pnpm lint`, `pnpm test` (169 passed), `git diff --cached --check`
and `EXPO_OFFLINE=1 EXPO_PUBLIC_API_URL=http://localhost:3001 pnpm build` passed.
`DATABASE_URL=postgres://scratch@127.0.0.1:56437/postgres pnpm test:integration`
passed 78 tests on disposable PostgreSQL 17. The server was then stopped.
`EXPO_OFFLINE=1 ./node_modules/.bin/playwright test e2e/chat.spec.ts --workers=2 --output=/tmp/merge-web`
passed all 112 desktop and mobile-web Chrome tests. Next T13 installed-device
verification. No live OAuth, remote migration or production deployment in this integration.

## 2026-12-24 — T13 short replies

Added a default-on Short replies switch to Tools & conversation. Each conversation
stores the preference, including creation before first send and branch copies.
The worker uses the run snapshot for concise, direct answers with detail on
explicit request. Turning it off removes the previous general length restriction.

Verified on macOS with Node 26.13.0 and pnpm 12.18.0. `pnpm typecheck`,
`pnpm lint`, `git diff --check` and `pnpm test` passed (169 tests).
`DATABASE_URL=postgres://scratch@127.0.0.1:56437/postgres pnpm test:integration`
passed 79 tests on disposable PostgreSQL 17, including the actual system messages
sent to a scripted model on initial send, retry and edit. Stopped the test server.
`EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts --workers=2 -g 'short replies|sidebar row menu|pending effort' --output=/tmp/brief-web`
passed 8 cases. Inspected English light and Russian dark desktop and mobile-web
screenshots. Next T13 installed-device checks and T19 live model sampling.
Apply 0021_short_replies.sql via `pnpm migrate` before updating the API, worker
and client. No remote migration, live model calls or deployment in this task.

## 2026-12-24 — T13 / T19 short reply calibration

Added the three length targets and explicit override to the enabled prompt only.
On macOS, Node 26.13.0 and pnpm 12.18.0, `pnpm typecheck`, `pnpm lint`,
`pnpm test` (170 passed), `git diff --check` and
`DATABASE_URL=postgres://scratch@127.0.0.1:56437/postgres pnpm test:integration`
(79 passed) succeeded. Stopped the temporary PostgreSQL 17 server.

Live check via `node --input-type=module -e` with the project OpenRouter adapter,
Generative UI enabled, no tools or history, and an ephemeral test key. Repeated
the previous four Russian prompts on anthropic/claude-haiku-5.5 and
deepseek/deepseek-v4.1-flash-1214 against saved enabled-mode samples. Total
words for six ordinary answers fell from 300 to 126. Explicit detail changed
from 199 to 203 and 405 to 407 words. An additional offline note sync question
used both prompt versions on both models. Claude went from 168 to 51 words.
DeepSeek went from 265 (text projection including a table, invalid block omitted)
to 61. The model exceeded the target by one word and overstated a scattering
ratio in a different answer. One sample per condition, 12 new requests,
estimated USD 0.0158. No remote migration or deploy. Next T13 device checks.

## 2026-12-24 — GUI-04 follow-up, citations and map requests

Grouped neighboring source references into a single localized button. The evidence
sheet preserves source order, deduplicates IDs and shows the publisher hostname.
Updated runtime instructions for illustrative images, conceptual diagrams and
dated factual maps with verified links. IDs belong to the current run. The worker
now routes image-only outputs advertised in the model catalog to the Images API.
Provider reference https://openrouter.ai/docs/guides/overview/multimodal/image-generation

Local checks on macOS, Node 26.13.0 and pnpm 12.18.0
- `pnpm typecheck`, `pnpm lint`, `git diff --check` passed.
- `pnpm test` passed 172 tests including provider fixtures and prompt assertions.
- `pnpm test:integration` passed 79 tests against isolated PostgreSQL 17.
- `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts --workers=2 -g 'citation|Markdown preserves|gallery loads' --output=/tmp/cite-web` passed 10 desktop and mobile web cases. Inspected both citation and evidence screenshots.

No production trace for the reported message, live image generation, GIS layer
or deployment. Next T13 native checks and a live image smoke test with a funded
sandbox key and an available image model.

## 2026-12-24 — GUI-04 geographic maps and direct citations

Replaced the evidence sheet with independent direct links to validated web
sources, owned documents and files. Added local SVG maps to both model formats,
stream validation, saved UI and Markdown projection. Country outlines and 27
Ukrainian subdivisions come from Natural Earth. The map uses local gestures,
numbered markers, highlighted regions, an interactive legend and a reset control.
No remote tile service, live boundary overlay or schema migration is required.

Local checks on macOS, Node 26.13.0
- `python3 scripts/build-atlas.py /tmp/chat-natural.geojson /tmp/chat-natural1.geojson` generated the atlas and matching codes.
- `pnpm typecheck`, `pnpm lint`, `git diff --check` passed.
- `pnpm test` passed 184 tests. `pnpm test:integration` passed 79 on isolated PostgreSQL 17.
- `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts --workers=2 -g 'citation|Generative UI map' --output=/tmp/map-web` passed 10 Chromium desktop and mobile web cases after correcting web pointer handling and pressed state. Checked dark and light screenshots, zoom, focus, drag, reset, reload and direct source navigation.

Next T13 installed-device checks and a live OpenRouter prompt check with a
sandbox key. Browser tests used synthetic conversations. No deployment.

## 2026-12-24 — GUI-04 proactive explanations

Prefer one useful block for substantive explanations even without a format request.
Keep brief facts, explicit text-only answers and practice opt-in behavior intact.
The compact catalog now offers tabs, diagrams and reactive calculations alongside
maps, tables and code. Use the structured presentation selector when it fits.
The minimal fallback still offers interactive tabs. Validated panel shorthand
expands into existing widgets, retaining static views in the text projection.
Removed duplicate group headings and corrected the web tab font.

Local macOS checks with Node 26.13.0 and pnpm 12.18.0
- `pnpm typecheck`, `pnpm lint` and `git diff --check` passed.
- `pnpm test` passed 188 tests, including example calculations and both stream protocols.
- `pnpm test:integration` passed 80 tests against isolated PostgreSQL 17, including a scripted 32k context with short replies enabled.
- `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts --workers=2 -g 'Generative UI explainer|Generative UI calculator|Generative UI map|Generative UI streams' --output=/tmp/explain-web` passed 10 Chromium desktop and mobile web cases. Inspected both explainer screenshots.

No deployment. No current sandbox OPENROUTER_API_KEY in the local environment.
Actual model selection frequency remains unmeasured. Next GUI-04 live evaluation
on ordinary prompts and T13 installed-device checks.

## 2026-12-24 — GUI-04 live comparison of ordinary prompts

Ran `node .local/gui-ab-1224/run.mjs --dry` then `node .local/gui-ab-1224/run.mjs`
with a sandbox credential via stdin. The ignored local harness reconstructed
the pre-proactive prompt from da2c9af plus map support (31,461 estimated units
vs 33,101 now). Used the project adapter and parser, short replies, full catalog,
structured output, no history or tools, 4096 output limit, alternating order.
One sample per condition on 10 Russian prompts including two simple controls.
Claude Haiku 5.5 returned usable UI on 1/10 then 5/10. DeepSeek V4.1 Flash
1214 returned 2/10 then 3/10. Overall 3/20 then 8/20 including maps or
calculators on 1/20 then 3/20. One new DeepSeek map followed an invalid frame.
DeepSeek also emitted numeric chart points instead of expressions and exhausted
the output budget on the hierarchy in both conditions. Estimated USD 0.05948.
No production traffic or changes to runtime code.

`EXPO_OFFLINE=1 pnpm exec playwright test e2e/local-ab-1224.spec.ts --workers=2 --output=/tmp/ab1224`
passed 22 checks on Chromium desktop and mobile web using saved model blocks,
including slider and zoom actions. Temporary replay test removed. The mobile
coffee table required horizontal scrolling. Next GUI-04 address invalid structured
frames and rerun a larger sample. Native checks remain T13.

## 2026-12-24 — GUI-04 component selection and recovery

Added direct structured explainer panels, task-specific selection guidance,
validated numeric chart literals and recovery for complete frames with
envelope mistakes, delayed matching blocks and duplicate panels. No extra
model calls, schema migration or deployment.

- `node .local/gui-ab-v2/run.mjs` made 20 sandbox OpenRouter calls with the
  same 10 Russian prompts and settings as the previous run. Used the saved
  previous 20 enabled responses for comparison. Estimated USD 0.03434.
- `node .local/gui-ab-v2/replay.mjs` decoded both batches through the final
  parser. Old samples improved from 8 to 9 usable answers with parser changes
  alone. New samples yielded 14/20 (Claude 5 to 7, DeepSeek 3 to 7), including
  7 tab sets, 3 calculators, 2 maps, 1 diagram and 1 table. The final decoder
  recovered a complete DeepSeek calculator and removed redundant unavailable
  notices. Claude truncated a braking chart. DeepSeek promised a lookup without
  answering a hierarchy question. No tools or history. One sample per condition.
- `pnpm typecheck`, `pnpm lint`, `git diff --check` passed. `pnpm test` passed 194
  tests. `pnpm test:integration` passed 80 with isolated PostgreSQL 17.
- `EXPO_OFFLINE=1 pnpm exec playwright test e2e/local-ab-v2.spec.ts --workers=2 --output=/tmp/abv2`
  passed 32 desktop and mobile web checks on 14 new and 2 recovered prior
  responses. Temporary harness moved out of the source tree before final lint.
  Browser tests covered tabs, sliders and zoom. No installed-device checks.
  Next GUI-04 evaluate truncation on longer calculations and T13 native checks.

### GUI-04 — Compact calculations and hierarchies, expanded live comparison

- Added bounded calculator, hierarchy and diagram presentations, initial value
  checks, same-response fallback handling and tool-aware search guidance.
  No additional runtime model request. The two previous failures produced
  usable blocks on both models. The new baseline already succeeded on braking.
- Local harness commands with sandbox key supplied privately were
  `node .local/gui-ab-v3/run.mjs before` and `node .local/gui-ab-v3/run.mjs after`
  (pilot saved separately, then repeated after calibration),
  `node .local/gui-ab-v3/replay.mjs`, `python3 .local/gui-ab-v3/stats.py`.
  Compared the pre-edit workspace with the revised selector and prompt on
  30 Russian questions per model, short replies, full catalog, no web or
  history, 4096 output tokens. One sample per cell. Estimated total $0.26373
  including 60 pilot responses excluded from the 120-response comparison.
- Replies with usable UI fell from 36/60 to 33/60. anthropic/claude-haiku-5.5
  went from 21 to 17 and deepseek/deepseek-v4.1-flash-1214 from 15 to 16.
  Sliders fell from 7 to 3, diagrams rose from 2 to 5. Output tokens fell
  from 70231 to 48501. Limit hits fell from 3 to 0. Rejected blocks fell
  from 4 to 2 (airplane ear pressure and an extra block on Git merge/rebase).
  Results measure rendering and selection only, not factual accuracy.
- Node 26.13.0, pnpm 12.18.0. `pnpm typecheck`, `pnpm lint`, `git diff --check`
  passed. `pnpm test` passed 212. `pnpm test:integration` passed 80 on
  isolated PostgreSQL 17.
  `EXPO_OFFLINE=1 VERSION=0 pnpm exec playwright test e2e/local-ab-v3.spec.ts --workers=4 --fully-parallel --output=/tmp/ab3-web0`
  passed 72 and
  `EXPO_OFFLINE=1 VERSION=1 pnpm exec playwright test e2e/local-ab-v3.spec.ts --workers=4 --fully-parallel --output=/tmp/ab3-web1`
  passed 66 on desktop and phone-width Chromium, including tab, slider and
  zoom checks. Local harness moved out of e2e after testing. No deployment.
- Next GUI-04 improve selection for adjustable calculations and repeat across
  seeds. T13 remains for installed-device verification.

### GUI-04 — Explainer rows and desktop chat width

- Static text explainers now open one inline disclosure at a time. Stateful
  tabs retain keyboard navigation. Thread and composer share 88% of available
  desktop width. Phone gutters are unchanged. At 1720 px with a 260 px sidebar
  both measured 1284.8 px.
- Node 26.13.0, pnpm 12.18.0. `pnpm typecheck`, `pnpm lint`, `git diff --check`
  passed. `pnpm test` passed 212.
  `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts -g 'the first send keeps|explainer switches|calculator updates|browser steps' --workers=2 --output=/tmp/chat88b`
  passed 8 in local Chrome on desktop and phone-width web after retrying
  outside the sandbox. Synthetic fixtures only. No external setup required.
  Next T13 installed-device checks and GUI-04 calculator selection.

### GUI-04 — Desktop width adjustment

- Reduced the shared desktop column to 80% (1168 px at 1720 px with a 260 px sidebar). Preserved mobile gutters.
- Node 26.13.0. `pnpm typecheck`, `pnpm lint`, `git diff --check` passed. `pnpm test` passed 212.
  `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts -g 'the first send keeps|explainer switches|browser steps' --workers=2 --output=/tmp/chat80` passed 6 desktop and mobile-width Chrome checks. No external setup. Next T13 installed-device checks.

### GUI-04 — Desktop column at 70%

- Thread and composer now use 70% of remaining desktop width (1022 px at 1720 px with a 260 px sidebar). Mobile gutters unchanged.
- Node 26.13.0. `pnpm typecheck`, `pnpm lint`, `git diff --check` passed. `pnpm test` passed 212.
  `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts -g 'the first send keeps|explainer switches|browser steps' --workers=2 --output=/tmp/chat70` passed 6 desktop and mobile-width Chrome checks. No external setup. Next T13 installed-device checks.

### GUI-04 — Desktop column at 60% with an 876 px minimum

- The thread and composer use 60% of the space left by side panels, at least 876 px when it fits. Narrow desktop panes preserve 16 px gutters. Mobile layout unchanged.
- Node 26.13.0. `pnpm typecheck`, `pnpm lint`, `git diff --check` passed. `pnpm test` passed 212.
  `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts -g 'the first send keeps|explainer switches|browser steps' --workers=2 --output=/tmp/chat60min` passed 6 Chrome checks including 1024, 1280, 1720, 1920 px and mobile web. No external setup. Next T13 installed-device checks.

### T13 / GUI-04 — iOS simulator smoke check

- Booted the selected iPhone 16e (iOS 26.3). Node 26.13.0. From apps/client/ios,
  `xcodebuild -workspace AIChat.xcworkspace -scheme AIChat -configuration Debug -sdk iphonesimulator -destination "platform=iOS Simulator,id=$UDID" -jobs 4 build`
  returned BUILD SUCCEEDED. From apps/client, `EXPO_OFFLINE=1 CI=1 node --env-file-if-exists=../../.env node_modules/expo/bin/cli start --localhost --port 8081 --max-workers 3`.
  `xcrun simctl install "$UDID" "$APP"` and `xcrun simctl launch "$UDID" app.aichat`
  succeeded. Standard launch reached Google sign-in. Metro warned about the ui.tsx / sidebar.tsx import cycle.
- In an isolated ignored client copy at .local/ios60, used in-memory test session storage and synthetic chat data from e2e/chat.spec.ts.
  `node fixture.mts` and `EXPO_PUBLIC_API_URL=http://127.0.0.1:3407 EXPO_OFFLINE=1 CI=1 node node_modules/expo/bin/cli start --localhost --port 8097 --max-workers 2`.
  `xcrun simctl launch --terminate-running-process "$UDID" app.aichat -RCT_jsLocation 127.0.0.1:8097`,
  `MAESTRO_CLI_NO_ANALYTICS=1 maestro --device "$UDID" test /tmp/chat60ios.yaml`
  passed history, conversation, disclosure open/close/switch and typing without sending.
  Restored ordinary launch via `xcrun simctl launch --terminate-running-process "$UDID" app.aichat`.
- Next T13 align generated app.aichat with Expo app.bnu4ka.chat, configure EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID and URL scheme, start the API and verify Google OAuth and live chat. No live sign-in, provider request or physical device test in this run.

### UI-08 / T13 — Pull down for a new conversation and centered sign-in

- Replaced the composer grip with a pull from the top of the mobile thread. iOS uses overscroll, mobile web tracks touch movement and Android uses the native refresh gesture. The new conversation enters from below, including when replacing a deep link. Centered sign-in copy and notices. Extracted the brand constant to remove the sidebar/UI require cycle shown on iOS.
- Node 26.13.0. `pnpm typecheck`, `pnpm lint`, `git diff --check` passed. `pnpm test` passed 212.
  `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts -g 'reasoning effort is chosen|Google sign-in uses|new chat focuses|browser steps|pulling down in long|slow upward scroll' --workers=2 --output=/tmp/pullweb` passed 11, skipped the touch-only case on desktop.
- iPhone 16e simulator, iOS 26.3. Reused the isolated T13 fixture above with the updated UI. `maestro --device "$UDID" test /tmp/chatPull.yaml` and `maestro --device "$UDID" test /tmp/deepPull.yaml` passed short and long swipes from history and a deep link. `maestro --device "$UDID" test /tmp/demoPull.yaml` recorded the transition. Verified upward entry from the bottom in video frames. Recording predates the require-cycle fix.
  Restarted standard Metro, ran `xcrun simctl launch --terminate-running-process "$UDID" app.aichat` and `xcrun simctl io "$UDID" screenshot /tmp/ioscenter.png`. Confirmed centered sign-in and no cycle warning.
- No new credentials required. Next T13 Android device gestures and previously blocked live iOS sign-in.

### UI-08 / T13 — Interactive new chat transition

- The home greeting follows the downward pull from below, with resistance beyond the release threshold. A short or reversed gesture settles back. The composer stays in place. Disable the second navigation animation when committing a deep-linked chat. Reduced motion keeps the hint only.
- Node 26.13.0. `pnpm typecheck`, `pnpm lint`, `git diff --check` passed. `pnpm test` passed 212.
  `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts -g 'reasoning effort is chosen|Google sign-in uses|new chat focuses|browser steps|pulling down in long|slow upward scroll' --workers=2 --output=/tmp/pullweb` passed 11, skipped one mobile-only test on desktop. Checked intermediate positions, reversal, release and history scrolling.
- Using the isolated synthetic test setup above on iPhone 16e simulator iOS 26.3, `maestro --device "$UDID" test /tmp/dragPull.yaml` and `maestro --device "$UDID" test /tmp/chatPull.yaml` passed for direct navigation and sidebar history. Inspected the recording at 100 ms intervals with AVFoundation. Reopened the test conversation and left the local fixture and Metro running for manual testing. No new configuration required. Next T13 Android device verification.

### UI-08 — Model picker chevron

- Pinned the chevron to the right inner edge of the model picker. The label can still truncate.
- Node 26.13.0. `pnpm typecheck`, `pnpm lint`, `git diff --check` passed. `pnpm test` passed 212.
- iPhone 16e simulator, iOS 26.3. Reused the isolated test server with short and long synthetic model labels. `xcrun simctl launch --terminate-running-process "$UDID" app.aichat -RCT_jsLocation 127.0.0.1:8097` and `xcrun simctl io "$UDID" screenshot /tmp/chevron-$size.png` confirmed equal chevron positions. Left the short-label chat open. No new configuration. Next T13 Android verification.

### UI-08 / T13 — Mobile sheets and dark conversation preview

- Shared app dialogs, menus, attachment sources, chat panels and pickers now use a common
  phone sheet with a dimmed blur backdrop and safe internal padding. Android uses a blur
  target on SDK 31+ and dimming on older versions. The OS still owns file and camera pickers.
  The workspace header respects the status bar and names the active sidebar destination.
  The sidebar search dialog includes message results.
- The effort trigger captured touches from the iOS picker. Moved the modal outside its
  responder. On iPhone 16e (iOS 26.3), the High tap issued a reasoning_effort PATCH.
  The isolated preview HTTP wrapper previously rejected every non-GET request. Enabled
  synthetic chat updates, submissions and event streams there. The summary action produced
  one POST and displayed the streamed demo reply. No production service was replaced.
- Local preview only: 15 prompt/response pairs from saved synthetic model examples and
  app widget fixtures. No provider, OAuth, physical device, camera capture or Android run.
- Node 26.13.0: `pnpm typecheck`, `pnpm lint`, `git diff --check` passed. `pnpm test`
  passed 212 tests. `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts --workers=3 --fully-parallel --output=/tmp/panelpw`
  passed 127 with one mobile-only gesture skipped on desktop. Added regression checks for
  single summary submission, sheet geometry and backdrop blur, and updated sidebar flows.
- From apps/client/ios, `pod install --no-repo-update` installed ExpoBlur 58.0.7.
  `xcodebuild -workspace AIChat.xcworkspace -scheme AIChat -configuration Debug -sdk iphonesimulator -destination "platform=iOS Simulator,id=$UDID" -jobs 4 build`
  succeeded. Installed with `xcrun simctl install "$UDID" "$APP"` and set
  `xcrun simctl ui "$UDID" appearance dark`. `maestro --device "$UDID" test /tmp/qaNight.yaml`
  passed for the effort tap, summary and Projects. Verified the header and response screenshots.
- `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts -g 'summarize sends|reasoning effort is chosen|short replies default|sidebar collapses|workspace matches|response tools save|drafted document|expanded input|Russian workspace|workspace persists|Google sign-in uses|choose model|model picker' --workers=3 --fully-parallel --output=/tmp/panelend` passed 26 targeted cases on mobile web and desktop.
  `maestro --device "$UDID" test /tmp/qaFinal.yaml` opened attachments, effort and Progress
  in sequence. Matched the Progress and draft surfaces to the sheet background after review.
- `maestro --device "$UDID" test /tmp/qaScroll.yaml` passed. Verified the dark Progress sheet
  and scrolling from the map to the adjustable chart and comparison table. Next: T13 native
  Android checks and real-device verification of the system picker handoff.

### UI-08 / T13 — Android dark conversation comparison

- Pixel 9 Pro AVD, Android 16 arm64. `emulator -avd Pixel_9_Pro -no-boot-anim -no-audio`,
  `adb shell cmd uimode night yes`. In apps/client/android, `./gradlew :app:assembleDebug -PreactNativeArchitectures=arm64-v8a -PreactNativeDevServerPort=8097 --max-workers=4`
  succeeded (390 tasks). `adb install -r app/build/outputs/apk/debug/app-debug.apk` succeeded.
  Used the same isolated Metro setup as iOS via `adb reverse tcp:8097 tcp:8097`.
- Used `adb reverse tcp:3407 tcp:3408` for a disposable copy of the demo API. Verified via
  `adb shell input tap`, `adb shell input keyevent 4`, `adb exec-out screencap -p` and test
  request logs that High and Default sent the expected updates, summary received a streamed
  reply, and the attachment sheet opened the Android file picker and returned on cancel.
  Checked the blurred sheets for Progress, tools, work tools, model, search and chat menu.
  Opened Projects, Documents, Scheduled tasks and Notifications from the drawer. Headers
  cleared the status bar and the duplicate workspace tabs were absent.
- Reproduced a Settings crash. Native Switch refs exposed an HTMLElement-like object without
  setAttribute. Bind the DOM description ref only on web and preserve native accessibilityHint.
  Adjusted Android blur reduction to better match iOS. Reopened Settings, verified the
  Generative UI toggle PATCH and opened the nested timezone sheet.
- Node 26.13.0: `pnpm typecheck`, `pnpm lint`, `git diff --check` passed. `pnpm test` passed 212.
  `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts -g 'Generative UI streams blocks|late theme conflict|settings expose|workspace matches|reasoning effort is chosen|summarize sends|short replies default' --workers=3 --fully-parallel --output=/tmp/pixelpw` passed 16.
- Restored `adb reverse tcp:3407 tcp:3407` and stopped the disposable copy. Reopened
  `aichat://chat/20000000-0000-4000-8000-000000000002` on both simulators. Verified map
  zoom/reset and slider changes from 2 to 6 (50% to 75% and matching table), then restored
  2 and returned to the last map in the 30-message conversation on both devices.
  Debug emulation slowed during concurrent browser tests. No release performance claim.
  Next: T13 physical device checks, camera and live provider verification.

### UI-08 / T13 — Workspace header and empty notifications

- Centered the mobile workspace title between matching drawer and close controls. Kept desktop
  navigation. Empty notifications now show a centered bell, title and explanation in English
  and Russian only after a successful empty response.
- Added layout regression checks for narrow and desktop viewports in light and dark themes.
  `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts -g 'empty notifications|workspace matches|Russian workspace|workspace persists' --workers=2 --fully-parallel --output=/tmp/notifpw` passed 12.
  `pnpm typecheck`, `pnpm lint`, `git diff --check` passed. `pnpm test` passed 212.
- Verified the dark empty state on the Pixel 9 Pro Android 16 AVD with the synthetic API using
  `adb shell am start -W -a android.intent.action.VIEW -d 'aichat://workspace?tab=notifications' -n app.aichat/.MainActivity`
  and `adb exec-out screencap -p`. Next: T13 physical device checks.

### UI-08 / T13 — Sidebar sections and mobile settings

- Reused the centered Notifications layout for Projects, Library and Scheduled. Creation
  forms open on demand with Cancel at the top. Project and document rows show a preview
  or version. Settings uses a centered mobile header, inline switch and timezone control,
  and a vertical list of subpages. The standalone routes share the same header.
- English and Russian copy. Added regression coverage for opening and canceling creation,
  updated save/version/pause flows and checked navigation back from mobile settings.
- Node 26.13.0: `pnpm typecheck`, `pnpm lint`, `git diff --check` passed. `pnpm test` passed 212.
- Installed Debug clients on iPhone 16e (iOS 26.3) and Pixel 9 Pro (Android 16), refreshed
  from isolated Metro with synthetic data. Checked dark empty states using
  `xcrun simctl openurl "$UDID" "aichat://workspace?tab=$TAB"` and
  `adb shell am start -a android.intent.action.VIEW -d "aichat://workspace?tab=$TAB" -n app.aichat/.MainActivity`.
  The first iOS run exposed a clipped final menu item. Reduced card padding and kept
  48-point navigation rows. `maestro --device "$UDID" test /tmp/sideFinal.yaml` then passed
  all three form openings and the settings/account return flow. Used `adb shell input tap`
  and `adb exec-out screencap -p` to check forms and the same account navigation on Android.
- `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts --workers=2 --fully-parallel --output=/tmp/finalSidebar`
  passed 139, skipped the mobile-only pull gesture on desktop. Checked populated sections on
  both devices with local in-memory examples. Left both on Projects. No production writes,
  live scheduling, physical devices or release builds. Next: T13 physical device checks.

### T13 follow-up — launcher artwork and cold start

- Added opaque launcher and favicon PNGs, a padded Android adaptive/monochrome foreground,
  and a transparent splash mark. The native splash hands off to two animated SVG stars.
  A 1.1 s cycle precedes a 200 ms fade. Reduced motion skips the cycle. The fallback starts
  dismissal after 3 s from component mount, excluding native startup and bundle loading.
- Ran `EXPO_OFFLINE=1 CI=1 node node_modules/expo/bin/cli prebuild --no-install` in an
  isolated copy with the existing simulator ID. Synced generated assets, storyboard and
  Android splash registration into ignored native projects. Both Debug builds succeeded:
  `xcodebuild -workspace AIChat.xcworkspace -scheme AIChat -configuration Debug -sdk iphonesimulator -destination "platform=iOS Simulator,id=$UDID" -jobs 4 build`
  and `./gradlew :app:assembleDebug -PreactNativeArchitectures=arm64-v8a -PreactNativeDevServerPort=8097 --max-workers=4`.
- Installed on iPhone 16e (iOS 26.3) and Pixel 9 Pro (Android 16) with the synthetic test
  server. Used `xcrun simctl launch --terminate-running-process "$UDID" app.aichat -RCT_jsLocation 127.0.0.1:8097`,
  `adb shell am force-stop app.aichat` and `adb shell am start -n app.aichat/.MainActivity`.
  Captured frames with simctl and adb, corrected the overlay position and verified both
  launches reached chat. Recorded iOS video. Android emulator showed severe frame delays.
- Moved the Node PNG regression test to scripts after the client typecheck rejected node:fs.
  Final `pnpm typecheck`, `pnpm lint`, `pnpm test` (213 passed), `git diff --check` passed.
  No external services needed. Next T13: check release startup, reduced motion and animation
  smoothness on physical devices.

### T13 follow-up — move the first movement before JS initialization

- Previous implementation waited for JS, navigation, layout and one 1100 ms cycle.
  Added a local Expo config plugin with matching 860 ms counter-rotating scale keyframes.
  iOS animates the Expo loading view using Core Animation after the static OS storyboard.
  Android 12+ uses an animated vector in the starting window. A native activity overlay
  continues the motion until the ready tree mounts (12 s failsafe). Android <12 retains
  the post-layout animation. No minimum JS wait on modern native platforms.
- Reproduced a gap on Pixel 9 Pro when Android retired the system window at ~3.5 s before
  debug content appeared at ~6.1 s. Verified the native continuation with screen recordings.
  The original emulator also had extensive system-wide jank (System UI 61.64%, app 78.48%
  over different cumulative windows). Restarted with temporary 4-core/4 GB parameters,
  no snapshot load or data wipe. One intermediate cold run had 17 ms median app frames,
  but system load and delays recurred. These are app statistics, not system splash FPS.
- Ran isolated `EXPO_OFFLINE=1 CI=1 node node_modules/expo/bin/cli prebuild --no-install --clean`
  and repeated the preceding T13 Xcode and Gradle commands. Fixed the iOS intrinsic size
  after clearing the image and Expo's generated Kotlin import. Both Debug builds passed.
  Used `adb shell am start -S -W -n app.aichat/.MainActivity`, `adb shell dumpsys gfxinfo app.aichat`,
  `adb shell dumpsys gfxinfo com.android.systemui`, logcat, `adb shell screenrecord`,
  `xcrun simctl io "$UDID" recordVideo` and AVFoundation frame inspection. Verified synthetic
  chat on Android 16 (original and separate clean AVD) and the iOS 26.3 simulator. Initial
  debug Metro connection errors cleared on relaunch. No provider configuration needed.
- `pnpm typecheck`, `pnpm lint`, `pnpm test` (214 passed including prebuild hook regression)
  and `git diff --check` passed. Next T13: measure release builds on physical devices,
  including reduced motion and Android <12. Stable frame-rate parity is unverified.

### T13 follow-up — match Android chat typography to iOS

- Kept the platform system fonts and accessible scaling. Removed extra Android font padding
  for localized text, inputs, Markdown paragraphs and list markers. Shared the empty-chat
  greeting style and constrained native phone wrapping. The model label now uses a shared
  16/22 size and line height with 0.2 tracking adjustment on Android. Compact left padding
  increased from 9 to 15, with 9 on the right and unchanged desktop padding.
- Verified native Debug via the local synthetic Metro fixture. Ran
  `xcrun simctl ui "$UDID" content_size` (large), `adb shell settings get system font_scale`
  (1.0), `xcrun simctl openurl "$UDID" "$CHAT_URL"` and
  `adb shell am start -a android.intent.action.VIEW -d "$CHAT_URL" -n app.aichat/.MainActivity`.
  Compared home and the same Russian map thread using `xcrun simctl io "$UDID" screenshot`
  and `adb exec-out screencap -p`. iPhone 16e and Pixel 9 Pro at 3x show matching line breaks
  for these samples. First bright label pixels at x=68 and 67.67 logical units respectively.
  System glyphs still differ. The Pixel needed extra time to finish loading test data.
- `pnpm typecheck`, `pnpm lint`, `pnpm test` (214 passed), `git diff --check` passed.
  `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts -g 'conversation sidebar collapses|model picker shows' --workers=2 --fully-parallel --output=/tmp/typographyPW`
  passed 4/4 including mobile and desktop padding checks. No external configuration.
  Next T13: physical device and large accessible text verification.

### T13 follow-up — Android Inter and live route response check

- Kept the iOS system face and web defaults. Apple SF Pro is not bundled on Android.
  Embedded Inter variable regular and italic from Google Fonts (ofl/inter) with the SIL
  notice in the APK. Expo Font maps weights 400–800. Shared native text styling covers
  UI labels, inputs, messages and widget labels without translating model output.
- Ran `pnpm --filter @ai-chat/client add expo-font@~58.0.11 --offline --ignore-scripts`,
  isolated `EXPO_OFFLINE=1 CI=1 node node_modules/expo/bin/cli prebuild --no-install --clean`,
  `./gradlew :app:assembleDebug -PreactNativeArchitectures=arm64-v8a -PreactNativeDevServerPort=8097 --max-workers=4`
  and `adb -s emulator-5554 install -r apps/client/android/app/build/outputs/apk/debug/app-debug.apk`.
  Verified both TTF files, XML family and license via `unzip -l`. Production builds require
  native prebuild and rebuild. No external font service is needed.
- `node .local/gui-ab-v3/route-test.mjs after` ran a one-off OpenRouter probe with the
  current short-reply prompt and structured parser, no tools or search. Both Claude Haiku
  5.5 and DeepSeek V4.1 Flash returned HTTP 200 and a valid map for the Warsaw to Paris
  request. Four vs thirteen markers. No road geometry or live journey verification.
  Replayed Claude's returned segments in the synthetic chat and checked dark-mode renders
  on iPhone 16e and Pixel 9 Pro using simctl screenshot and adb screencap.
- `pnpm typecheck`, `pnpm lint`, `pnpm test` (215 passed), `git diff --check` passed.
  `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts -g 'conversation sidebar collapses|model picker shows|Generative UI map fits|Markdown preserves|Generative UI streams blocks|branching Generative' --workers=2 --fully-parallel --output=/tmp/interPW`
  passed 12/12. Next T13: physical device checks, including font scaling and older Android.

### T13 follow-up — schematic routes and clarification verification

- Added optional map routes as up to three ordered paths of one-based marker references.
  Validated bounds, lengths and consecutive repeats for model and persisted data. Added
  readable route order to Markdown. The client draws scale-adjusted SVG lines under the
  pins and labels the result as schematic. Legacy maps can use a single explicit arrow
  chain in the preceding Markdown if it identifies every pin uniquely. No routing API,
  road geometry, traffic data or new external configuration.
- `node .local/gui-ab-v3/check-questions.mjs after` ran four tool-enabled OpenRouter probes
  with the short-reply prompt and Generative UI parser. Claude Haiku 5.5 produced a valid
  1–2–3–4 map and asked about the unspecified exam. DeepSeek V4.1 Flash asked about transport
  but put an exam question inside an unsupported UI frame instead of calling ask_user.
  The probe used only ask_user and preceded the final compact prompt wording adjustment.
  Clarification behavior was inspected without changing it.
- `DATABASE_URL=postgres://scratch@127.0.0.1:56439/postgres pnpm test:integration questions.integration.test.ts questions-expiry.integration.test.ts`
  passed 5 tests in isolated PostgreSQL with scripted models. `pnpm typecheck`, `pnpm lint`,
  `pnpm test` (226 passed), `git diff --check` passed. The first longer prompt exceeded
  a structured-output budget. Shortened it and confirmed all existing context tests pass.
  `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts -g 'Generative UI map|agent question shows' --workers=2 --fully-parallel --output=/tmp/routePW`
  passed 8/8 on desktop and mobile web. Verified the previous Warsaw–Paris message on
  iPhone 16e via `xcrun simctl openurl "$UDID" "$CHAT_URL"` and `xcrun simctl io "$UDID" screenshot`.
  Next T13: physical device checks. Models can still omit or misformat a tool call.
- Pixel 9 Pro initially hit an ANR before loading Metro. Relaunched with
  `adb shell am start -n app.aichat/.MainActivity`, reopened the thread by deep link and
  verified the same four linked stops with `adb exec-out screencap -p`.

## T13 follow-up — interactive clarifications with structured output

- DeepSeek previously emitted an ask_user frame instead of calling the function.
  Replaying the saved provider response through createStructuredUiStream now recovers
  both exam and date questions. Accept only validated questions when ask_user is
  offered and unused. Native calls take priority. Route the structured alternative
  through the existing authorization, checkpoint, waiting_input and answer flow.
- Ran `node .local/gui-ab-v3/clarify.mjs before`, `node .local/gui-ab-v3/clarify.mjs after`
  and `node .local/gui-ab-v3/clarify.mjs final` with a local synthetic OpenRouter
  harness (short answers, full UI, only ask_user offered, one first turn per prompt).
  All 60 requests succeeded, total reported cost USD 0.097412. The intermediate
  prompt-only change produced four empty DeepSeek replies and was superseded.
  For exam, laptop, undecided job reply, itinerary and family budget prompts,
  validated interactive question batches rose from 3/5 to 5/5 for
  deepseek/deepseek-v4.1-flash-1214 and 1/5 to 5/5 for anthropic/claude-haiku-5.5.
  On arithmetic, translation, DNS, a specified route and a specified refusal,
  unnecessary batches fell from 2/5 to 0/5 for DeepSeek and stayed at 0/5 for Claude.
  Counts measure valid batches, not relevance of every subquestion. Some optional
  details were still requested. Live continuations were not measured.
- `pnpm typecheck`, `pnpm lint`, `pnpm test` (230 passed), `git diff --check` passed.
  `pnpm test:integration questions.integration.test.ts questions-expiry.integration.test.ts execute.integration.test.ts`
  passed 29 tests on isolated PostgreSQL with scripted providers.
  `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts -g 'agent question shows' --workers=2 --fully-parallel --output=/tmp/clarifyPW`
  passed 2/2 on desktop and mobile web with fixtures. No new configuration.
  Next T13: physical device verification.

## T13 follow-up — live clarification continuations

- Ran `node .local/gui-ab-v3/resume.mjs` and `node .local/gui-ab-v3/repeat.mjs`
  with isolated PostgreSQL, synthetic data and the live OpenRouter adapter through
  executeRun, answerAgentQuestion and getSnapshot. Same Claude Haiku 5.5 and
  DeepSeek V4.1 Flash 1214 models as above. 15 successful calls across eight
  completed conversations, estimated USD 0.02191. Seven entered waiting_input
  and all seven completed after one response with no second pending card.
  Both generated Lisbon maps with two routes after custom input, drafted a refusal
  after explicit clarification and option selection, and gave study frameworks
  after skip. DeepSeek verbally requested skipped information again and on the
  original undecided offer prompt generated a neutral draft without a card.
- Parallel run creation for one owner hit PostgreSQL 40P01 at the profile lock
  before the exam requests. Reran sequentially. This concurrency issue remains
  open. No UI or native device test in this pass. No new configuration.
  Next T13: reproduce concurrent run creation separately and verify physical devices.

## T13 — skip, paragraph boundaries, concurrent starts and composer alignment

- Remove ask_user after the first question. Give explicit continuation instructions
  after a choice or skip, and suppress reply suggestions on skipped turns. Insert
  paragraph breaks between structured records when the provider omits them.
  Replaying the saved DeepSeek exam and Lisbon outputs through
  createStructuredUiStream restored all three previously joined boundaries.
- Use FOR NO KEY UPDATE for profile serialization so idempotency FK KEY SHARE
  locks do not cause upgrade deadlocks. Added an integration test holding KEY SHARE
  while two chats start. Initially the shared test owner hit USER_RUN_LIMIT; the
  regression now uses an isolated owner. Center the empty composer vertically with
  a one-pixel optical adjustment; typed multiline content retains its position.
- Passed `pnpm typecheck`, `pnpm lint`, `pnpm test` (231),
  `pnpm test:integration questions.integration.test.ts questions-expiry.integration.test.ts execute.integration.test.ts branching.integration.test.ts`
  (32 on isolated PostgreSQL), `git diff --check` and
  `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts -g 'empty composer optically|agent question shows' --workers=2 --fully-parallel --output=/tmp/fixPW`
  (4 desktop/mobile web). Native rendering was not checked.
- Local OpenRouter harnesses `node .local/gui-ab-v3/fixed.mjs` and
  `node .local/gui-ab-v3/verified.mjs` ran two live batches, followed by
  `node .local/gui-ab-v3/paired.mjs` replaying six prior first responses and
  submitting identical answers for six fresh continuations. Same Claude Haiku
  5.5 and DeepSeek V4.1 Flash 1214 models, 28 live calls total, estimated USD
  0.04301. Nine concurrent pairs started without 40P01. Paired skips yielded
  14- and 28-day plans with no re-ask or chips. Both refusals were delivered.
  DeepSeek produced a 12-marker map and separated prose. Claude exhausted 4096
  output tokens mid-map. Both produced maps with prose in the preceding live
  batch. Other observed provider issues include an empty first reply, an invalid
  question with zero options, a deferred draft and a truncated map explanation.
  Next T13: investigate incomplete provider responses and check native alignment.
  No new configuration required.

## T13 — provider length stops and clarification recovery

- The older local probe forced 4096 tokens even for models advertising larger
  limits. The app already honored catalog limits up to 65536. Share a single
  reserve calculation between API estimates and runtime. For unknown provider
  caps use 8192 on contexts of at least 65536, otherwise 4096. Never override
  smaller explicit caps. Updated the outdated architecture table accordingly.
- Propagate OpenRouter finish_reason length. Preserve complete records and usage,
  suppress unfinished tool calls, fail incomplete or empty terminal turns with
  PROVIDER_ERROR, and leave paid retries manual. Handle non-streaming adapters
  that return text without deltas. Require a substantive answer in the text
  presentation. Empty, duplicate or placeholder-only choices now use custom
  input when permitted. Verified against OpenRouter parameter documentation
  https://openrouter.ai/docs/api_reference/parameters and structured outputs
  https://openrouter.ai/docs/guides/features/structured-outputs .
- Ran local synthetic OpenRouter probes via `node .local/gui-ab-v3/mapsfix.mjs`,
  `node .local/gui-ab-v3/mapsfinal.mjs`, `node .local/gui-ab-v3/mapspaired.mjs`
  and `node .local/gui-ab-v3/mapscheck.mjs`. 35 live calls, estimated USD
  0.05373. Compared prior verified vs mapsfinal first turns: 4/6 to 6/6
  waiting_input. An intermediate single-option city card led to the custom-only
  fallback. After a deferred letter, moved the continuation instruction to
  the end of the system text and required the deliverable in answer.
  Paired vs mapscheck: same six saved initial cards and identical user choices,
  six new live continuations per comparison arm. 1/2 to 2/2 complete Lisbon maps
  with prose. Claude Haiku 5.5 produced 6 markers and two routes (3149 tokens);
  DeepSeek V4.1 Flash 1214 produced 13 and two routes (5230 tokens). Both
  delivered drafts and study plans. Probe cap 8192 vs prior 4096; prompt also
  changed. Small sample, no guarantee of future provider compliance.
- Passed `pnpm typecheck`, `pnpm lint`, `pnpm test` (235), `git diff --check`,
  `pnpm test:integration questions.integration.test.ts questions-expiry.integration.test.ts execute.integration.test.ts branching.integration.test.ts`
  (36 on isolated PostgreSQL) and
  `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts -g 'free-text clarification|Generative UI map|agent question shows' --workers=2 --fully-parallel --output=/tmp/mapsPW`
  (10 desktop and mobile web fixture tests). No new configuration required.
  Next T13: physical device checks. No native run in this pass.

## T13 — iOS composer placeholder

- Applied a 3 pt upward offset only to the empty iOS multiline input. Android
  and web retain their existing offset. Typed text is unchanged.
- The previous CI Metro fixture did not pick up edits on reload. Started an
  isolated iOS fixture with `EXPO_PUBLIC_API_URL=http://127.0.0.1:3407 EXPO_OFFLINE=1 CI=1 node node_modules/expo/bin/cli start --localhost --port 8098 --max-workers 2`,
  then `xcrun simctl launch --terminate-running-process booted app.aichat -RCT_jsLocation 127.0.0.1:8098`
  and `xcrun simctl openurl booted aichat://chat/20000000-0000-4000-8000-000000000002`.
  Compared `xcrun simctl io booted screenshot` captures using pngjs on iPhone 16e,
  iOS 26.3 at 3x. Placeholder glyph bounds moved from center y=2330.5 to
  y=2321.5, matching the plus icon at y=2321.5. Left the test chat open.
- Passed `pnpm typecheck`, `pnpm lint`, `pnpm test` (235), `git diff --check`.
  No configuration changes required. Next T13: physical device checks.

## CHAT-207 / T13 — restore review before DOCX/PDF export

- For explicit creation and short format replies in a document exchange, require
  the draft tool when available, including after a format card. Exclude the
  competing direct creation tool when the draft port exists. Suppress unsupported
  promises during forced calls and acknowledge a persisted draft without another
  model round. Verified the named tool_choice contract against
  https://openrouter.ai/docs/api_reference/parameters .
- Track the submitted run until draft metadata arrives, including fast completion
  and late snapshot refresh. Link saved drafts to their assistant messages. Keep
  export behind Create file. Prior text-only promises have no draft to recover.
- Passed `pnpm typecheck`, `pnpm lint`, `pnpm test` (237), `git diff --check`,
  `pnpm test:integration questions.integration.test.ts questions-expiry.integration.test.ts execute.integration.test.ts branching.integration.test.ts file-tools.integration.test.ts file-actions.integration.test.ts`
  (51, isolated PostgreSQL, scripted models and synthetic storage), and
  `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts -g 'drafted document|new document draft|draft debounce' --workers=2 --fully-parallel --output=/tmp/docPW`
  (6 desktop/mobile web fixture tests). No new configuration. No live model,
  production deployment or native run. Next T13: physical device checks.

## CHAT-207 / T13 — responsive document editor

- Reworked the draft as one editable page with inline title, focused block marker,
  fixed toolbar, save status and explicit export. Kept desktop resizing and used a
  tall mobile sheet. Added bounded undo/redo for title and blocks, serialized
  pending saves on exit and localized editor actions. Tables scroll independently.
- Passed `pnpm typecheck`, `pnpm lint`, `pnpm test` (239) and
  `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts -g 'draft canvas|drafted document|new document draft|draft debounce' --workers=2 --fully-parallel --output=/tmp/canvasPW`
  (8 desktop/mobile web fixture tests), plus `git diff --check`.
- Used `xcrun simctl io booted screenshot` and `adb exec-out screencap -p`
  with an isolated Expo fixture and synthetic draft on iPhone 16e and Pixel
  emulators in dark mode. Checked Android keyboard and iOS focus. The iOS
  simulator did not display a software keyboard. Android logged a missing
  blur target warning in the isolated host. No native export or live API check.
  No new configuration. Next T13 — physical device keyboard and export checks.

### T13 — Stable Settings dimensions

- Kept the working tree's 740 × 620 desktop panel within available space and the tall phone sheet. Sized the scrolling body independently of each tab's contents.
- Passed `pnpm typecheck`, `pnpm lint`, `pnpm test` (239), `pnpm exec eslint e2e/chat.spec.ts` and `git diff --check -- apps/client/src/settings-modal.tsx e2e/chat.spec.ts docs/PROGRESS.md`.
- After sandbox port restrictions, ran `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts -g 'settings keeps|nested modal dismissal' --workers=2 --fully-parallel --output=/tmp/settingsBoundsWeb` locally. All four Chrome fixture tests passed on desktop and mobile web, including equal bounds across five tabs.
- No external configuration. Next T13 — native device checks remain pending.

### T13 — Modal dismissal, gestures and reduced motion

- Kept the outgoing panel and its last contents for a 170 ms exit after the
  210 ms entrance. Added a dedicated phone drag handle with cancellation,
  preserved the editor save gate and delayed compact composer remount until
  exit. Removed overlapping web key and animation handlers, enlarged close
  targets, stabilized settings and timezone panels, and disabled toast motion
  when reduced motion is enabled.
- Passed `pnpm typecheck`, `pnpm lint`, `pnpm test` (239) and `git diff --check`.
  Passed `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts -g 'slow upward scroll|reduced motion keeps|nested modal|reasoning effort is chosen|sidebar row menu|draft canvas|draft debounce|workspace matches shared styling in light' --workers=2 --fully-parallel --output=/tmp/panel25verified`
  (16 desktop/mobile Chrome tests). An earlier run found a missed web drag
  and a hold attempted during exit. Switched web dragging to pointer capture
  and waited for the picker to hide. An alternate-port run was discarded
  because fixture CORS expects port 8092.
- Verified fresh synthetic Expo bundles on port 8104 with an isolated Metro cache.
  `maestro --device "$UDID" test /tmp/p25-ios.yaml` on iPhone 16e (iOS 26.3)
  and two `adb shell input swipe 640 367 640 1760 600` gestures with
  `adb exec-out screencap -p` on the Pixel 9 Pro emulator showed timezone
  picker → settings → home in dark mode. Used ADB after Android Maestro stalled.
  Inspected native and browser screenshots. Native captures precede the
  concurrent settings flex adjustments and composer remount refinement, both
  covered on web. No live accounts or additional configuration.
- Next T13 — physical-device motion, keyboard and accessibility checks.

### T13 — Image generation preview

- Active generate_image calls show a photo-sized animated sky and localized status, preserving any streamed content. Motion pauses when hidden or reduced. Other tools retain the thinking skeleton.
- Passed `pnpm typecheck`, `pnpm lint`, `pnpm test` (239) and `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts -g 'image generation replaces|first send keeps' --workers=2 --fully-parallel --output=/tmp/imageGenPW` (4 Chrome desktop/mobile web fixture tests). Inspected mobile screenshot. Passed `git diff --check -- apps/client/src/live-message.tsx apps/client/src/translations.ts apps/client/src/attachment.tsx e2e/chat.spec.ts`.
- No new configuration or live provider call. Next T13 — verify native motion and handoff to a real generated attachment.

### T13 — Sidebar contrast and hierarchy

- Updated the shared sidebar palette, inset navigation and account dividers, date heading contrast, full-row selection and 150 ms web hover with reduced-motion support. Kept the chat backgrounds unchanged.
- Passed `pnpm typecheck`, `pnpm lint`, `pnpm test` (241), `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts -g 'conversation sidebar collapses|sidebar row menu|switching chats keeps' --workers=2 --fully-parallel --output=/tmp/navPW` (6 desktop/mobile Chrome tests) and `git diff --check -- apps/client/src/{sidebar,theme,web-effects.web}.tsx docs/UX_SPEC.md docs/PROGRESS.md e2e/chat.spec.ts`. Reviewed both desktop theme screenshots.
- No external configuration. Next T13 — native drawer checks remain pending.

### CHAT-207 / T13 and GUI-04 — document routing and streaming review

- Restricted forced drafts to single-purpose prompts and format choices. Kept normal tool access and continuation for research and multiple deliverables. Extracted tool selection and model output. Clear superseded UI in storage and terminal events.
- Text presentations use paragraph segments. Legacy answer strings stream complete characters across split JSON escapes. Verified the OpenRouter structured outputs and tool calling guides.
- Node 26.13.0 passed `pnpm test structured-ui-stream.test.ts` (39), `pnpm test document-request.test.ts` (7), `pnpm --filter @ai-chat/agent-runtime typecheck`, and `pnpm test:integration questions.integration.test.ts execute.integration.test.ts` (37, isolated local PostgreSQL, synthetic models).
- No new credentials. Next T13 — draft conflict recovery and chat hooks.

### CHAT-207 / T13 and GUI-04 — conflict recovery and chat hooks

- Added local text copy, explicit discard and reload after draft version conflicts. Reload resets undo/redo and adopts the server version. Discard suppresses the unmount save. Added a version-aware fixture and a two-conflict test.
- Extracted navigation, attachment handling, composer and document drafts, and message submission from ChatWorkspace. Covered stale structured UI in the saved message and completion event. Added tool access tests for web, Gmail, Calendar and files.
- Passed `pnpm typecheck`, `pnpm lint`, `pnpm test` (252) and `git diff --check` on Node 26.13.0. Full `pnpm test:integration` passed (92, isolated PostgreSQL, synthetic data). First run failed a budget fixture that assumed a 4096-token default. Verified both the 8192 fallback blocking before submission and the explicit 4096 cap blocking the second call. Production budget behavior unchanged.
- Passed `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts --workers=2 --fully-parallel -g 'first send|late send|first-send|new chat focuses|pasted into|dropped onto|late upload|attaches a photo|drafted document|draft conflict|draft canvas|draft debounce|new document draft|switching chats keeps|conversation sidebar collapses|summarize sends|reply suggestions|incompatible model submissions' --output=/tmp/chat25hooks` (38 desktop/mobile Chrome tests). No new external configuration, live provider requests or native runs. Next T13 — physical-device keyboard, draft recovery and export checks.

### T14 — master and existing VPS release procedure

- Current domain and pinned Actions host verified. Direct personal SSH was unavailable. Added an explicit master tip subject for full releases through the existing deploy job. Reviewed migrations 0020 and 0021. The updater checks the ledger, backs up PostgreSQL and objects, and retains both previous symlinks. See AGENT_DEPLOY.md.
- Addressed the previous Linux CI map style type error with web-specific styles. Passed Node 26.13.0 `pnpm typecheck`, `pnpm lint`, `pnpm test` (252), `bash -n deploy/update-runtime.sh`, workflow YAML and shell parsing, and an isolated runtime archive install with `pnpm install --offline --prod --frozen-lockfile --ignore-scripts` using the local store. Runtime import passed.
- Next T14 — check the matching CI and Deploy web jobs, revision, readiness and anonymous access. Existing Actions secrets only. Native releases remain separate.

### T14 — clean checkout type declarations

- CI 51798175687 stopped on the web backdropFilter style before deployment. Reference Expo types from the tracked declaration so CI does not depend on generated expo-env.d.ts.
- Passed `pnpm exec tsc --noEmit -p "$check/apps/client/tsconfig.json"` on an isolated client archive with linked dependencies and no generated Expo files, `pnpm typecheck`, `pnpm lint`, `pnpm test` (252). Next T14 — verify replacement push CI and release.

### T13 / GUI-04 — continuous draft editing and resilient explanations

- Replaced per-block text inputs with one ProseMirror body in an Expo DOM component. The separate title supplies file metadata. Existing document blocks remain the persistence and export format. Covered multi-paragraph formatting, removing a selection across a heading, empty-list exit, tables, history, autosave and conflict recovery.
- Static explanations can keep multiple sections expanded. Bounded static panel data can degrade to escaped text on both model paths. Invalid widgets no longer produce successful placeholder-only responses. Older messages show saved text or a retry notice. No production transcript was accessed.
- Node 26.13.0 passed `pnpm typecheck`, `pnpm lint`, `pnpm test` (258), `git diff --check` and `DATABASE_URL=postgres://postgres@127.0.0.1:55439/postgres pnpm test:integration` (94, disposable local PostgreSQL). The initial integration run hit the shared test account's rate limit. Isolated the two new cases with synthetic profiles and reran without changing production limits.
- Passed `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts -g 'draft canvas|drafted document|draft conflict|draft debounce|new document draft|explainer opens|canvas selection|legacy unavailable' --workers=2 --fully-parallel --output=/tmp/ai-canvas-web` (16 desktop and mobile web tests). From apps/client, `CI=1 EXPO_OFFLINE=1 EXPO_NO_DOTENV=1 EXPO_PUBLIC_API_URL=http://127.0.0.1:3001 node node_modules/expo/bin/cli export --platform ios --platform android --platform web --max-workers 3 --output-dir /private/tmp/ai-canvas-export` exported all three platforms including the DOM bundle.
- No new credentials. Next T13 — rebuild the native client with the DOM dependency and check keyboards, selection and file creation on devices. GUI-04 — verify against a live provider separately. No production changes.

### T13 — draft file format selection

- The editor offers DOCX and PDF until creation. Selection follows the existing versioned draft save queue, survives closing, resets on conflict reload and is flushed before creation. The created file shows a fixed format. No schema or configuration changes.
- Node 26.13.0 passed `pnpm typecheck`, `pnpm lint`, `pnpm test` (258), `DATABASE_URL=postgres://postgres@127.0.0.1:55439/postgres pnpm test:integration` (94 on isolated PostgreSQL) and `git diff --check`.
- Passed `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts -g 'draft canvas|drafted document|draft conflict|draft debounce|new document draft|canvas selection|draft format' --workers=2 --fully-parallel --output=/tmp/ai-canvas-web` (14 desktop and mobile web cases with synthetic API data) after fixing the radio checked state on web. Next T13 — verify format selection and file opening on physical devices.

### T13 — Halftone image generation and reveal

- Compared both owner recordings. Replaced the star card with a moving RGB halftone cover for generate_image and edit_image. Keep the tool-keyed attachment through tool completion and image decode. Resize to a bounded photo aspect ratio and uncover the photo from right to left over 820 ms. History skips the effect. Reduced motion uses a static cover. The DOM canvas only draws the overlay and receives no file URL.
- Passed `pnpm typecheck`, `pnpm lint`, `pnpm test` (258), `git diff --check` and `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts -g 'image generation replaces|first send keeps|drafted document|sidebar row menu|a user attaches a photo|photo attachment' --workers=2 --fully-parallel --output=/tmp/dotPW` (12 desktop/mobile Chrome tests). Inspected desktop loading and mid-reveal screenshots. The fixture delays a synthetic landscape image and exercises reduced motion on mobile web.
- No new configuration. Next T13 — verify transparent DOM overlay, motion and decode on native devices with the existing Expo DOM dependency. Live provider generation and deployment were not performed.

### T13 — Inline reply activity

- Reserved reply skeleton lines for history loading. Added localized thinking, document and image labels with a 1.8 s highlight sweep, static reduced-motion text and a single accessible phrase. Streaming content replaces the thinking label.
- Passed `pnpm typecheck`, `pnpm lint`, `pnpm test` (258), `git diff --check` and `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts -g 'first send keeps|document tool shows|image generation replaces|switching chats keeps|sidebar row menu' --workers=2 --fully-parallel --output=/tmp/replyPW` (10 desktop and mobile Chrome fixture tests).
- No external configuration. Next T13 — check native motion and screen reader behavior on physical devices.

### T13 — Thinking icon

- Replaced the thinking ellipsis with an outline brain. Its pulse follows the label highlight and stops for reduced motion. Image and document labels stay unchanged.
- Passed `pnpm typecheck`, `pnpm lint`, `pnpm test` (258), `git diff --check` and `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts -g 'first send keeps|document tool shows|image generation replaces|switching chats keeps|sidebar row menu' --workers=2 --fully-parallel --output=/tmp/replyPW` (10 Chrome desktop/mobile web tests after removing an unsupported SVG accessibility attribute that triggered a warning overlay).
- No configuration changes. Next T13 — native motion and screen reader checks.

### T14 — Web release from 5c78e15

- Prepared the shared UI changes, image transitions, reply activity and document format selector for the owner's master push. The API change is a test only. Web deployment leaves the runtime, database and native builds untouched.
- Node 26.13.0 and pnpm 12.18.0 passed `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm lint`, `pnpm test` (258), `DATABASE_URL=postgres://postgres@127.0.0.1:55449/postgres pnpm test:integration` (94 on a temporary local cluster, stopped) and `git diff --cached --check`.
- Passed `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts -g 'first send keeps|document tool shows|image generation replaces|switching chats keeps|sidebar row menu|draft format|drafted document|photo attachment' --workers=2 --fully-parallel --output=/tmp/chat-release-pw` (16) and `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts -g 'settings keeps|nested modal dismissal|conversation sidebar collapses|workspace matches' --workers=2 --fully-parallel --output=/tmp/chat-release-panels` (10 after aligning the workspace assertion with the shared pill radius).
- Next T14 — verify both GitHub jobs and public revision, readiness, sign-in and anonymous profile for this release. No new configuration.

### T14 — Production web verification

- `git push origin master` published e42ad21efe5032b404099f4428ea3483b2bce664. [CI](https://github.com/BNU4KA/ai-chat/actions/runs/51810072256) and [Deploy web](https://github.com/BNU4KA/ai-chat/actions/runs/51810280572) succeeded, including the publish step. Web release 20261225T155426Z inferred from the publish step start and revision file Last-Modified, without direct VPS symlink inspection.
- `git ls-remote origin refs/heads/master` matched `curl -fsS https://chat.agent-gabena.site/revision.txt`. Public JS returned 200 with thinking-brain and image-generation markers. GET /health/ready reported database and queue ok, GET /sign-in returned 200 and anonymous GET /v1/profile returned 401.
- No live sign-in, API/worker redeployment or native publication. Next T13 — validate separate client edits made after release staging before their own release.

### T13 — UI-09 through UI-18

- UI-09 and UI-10 expanded shared type, spacing, icon, target and transition values across the chat, settings, navigation and common controls.
- UI-11 aligned sheet behavior below 1024 px, including the account menu. Desktop menus remain anchored. The history drawer stays on the left.
- UI-12 shared the frame for approvals, questions and widgets and the horizontal file row for drafts and attachments.
- UI-13 separated search and draft loading, errors, retries and successful empty responses. A connection notice follows browser connectivity and failed API transport.
- UI-14 moved the compact header summary action into the conversation menu. UI-15 enlarged editor controls and kept the save status stable. The most recent draft body cursor and scroll offset stay in memory while the chat remains mounted.
- UI-16 added Russian labels, localized dynamic actions, focus rings and accessible selection and status feedback. UI-17 added elapsed-time Markdown reveal independent of chunk delivery, reply fade-in, reduced-motion handling and phone selection feedback.
- UI-18 created 34 macOS Chrome reference images for desktop and mobile web. After the sandbox blocked localhost, ran the synthetic Expo server with local port access. Passed 16 tests with `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts --workers=3 --fully-parallel --output=/tmp/ui18pw -g 'UI-18|authenticated user creates|agent question shows|draft format' --update-snapshots=missing`.
- The concurrent e42ad21 release picked up early shared component edits. Later changes are local. No new credentials. Next T13 — verify the complete web suite and physical devices.

### T13 — UI-09 through UI-18 verification

- Node 26.13.0 and pnpm 12.18.0 passed `pnpm typecheck`, `pnpm lint`, `pnpm test` (260) and `git diff --check`. The client export passed from apps/client with `CI=1 EXPO_OFFLINE=1 EXPO_NO_DOTENV=1 EXPO_PUBLIC_API_URL=http://127.0.0.1:3001 node node_modules/expo/bin/cli export --platform ios --platform android --platform web --max-workers 2 --output-dir /private/tmp/ai-ui18-final`.
- Ran `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts --workers=3 --fully-parallel --output=/tmp/ui18pw --update-snapshots=none` on macOS Chrome. 176 passed, the desktop pull gesture case was skipped and the synthetic desktop sign-in timed out. All reference images matched.
- Blocked chat submission when the browser reports offline. Added checks for recovery, tablet dismissal and focus, and restored draft scroll. Passed 30 cases including the previous timeout and all 34 images with `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts --workers=3 --fully-parallel --output=/tmp/ui18pw --update-snapshots=none -g 'Google sign-in|UI-11|UI-13|UI-15|UI-18|authenticated user creates|agent question shows|draft format|reasoning effort is chosen|first send keeps|summarize sends'`.
- Passed `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts --workers=3 --fully-parallel --output=/tmp/ui18pw --update-snapshots=none -g 'UI-17|reasoning effort is chosen'` (6). Observed intermediate text with regular motion, immediate display with reduced motion and well-formed Unicode throughout. Kept extra touch padding on the effort trigger only.
- No new credentials. Next T13 — physical iOS and Android checks for keyboard, haptics, screen readers and nested sheet dismissal. Browser offline events are supplemented by API transport failure reporting on native. No live OAuth or release of the remaining changes.

### T13 — Native startup smoke on 2634b5a

- Built an isolated archive of master with Node 26.13.0, `pnpm install --frozen-lockfile --offline` and, from apps/client, `node node_modules/expo/bin/cli prebuild --no-install`. Used app.bnu4ka.chat from app.json because the existing ignored native projects still target app.aichat. No changes to those projects. Started `node node_modules/expo/bin/cli start --localhost --port 8081` with EXPO_OFFLINE=1, EXPO_NO_DOTENV=1 and EXPO_PUBLIC_API_URL=http://127.0.0.1:30891.
- Android 16 Pixel 9 Pro emulator passed. From android, `./gradlew :app:assembleDebug -PreactNativeArchitectures=arm64-v8a -PreactNativeDevServerPort=8081 --max-workers=3 --offline` succeeded. Ran `adb -s emulator-5554 reverse tcp:8081 tcp:8081`, `adb -s emulator-5554 install -r app/build/outputs/apk/debug/app-debug.apk` and `adb -s emulator-5554 shell am start -W -S -n app.bnu4ka.chat/.MainActivity`. Cold activity start returned ok. Inspected adb screencap after Metro loaded and the process log. Sign-in visible, no ReactNativeJS or AndroidRuntime errors observed.
- iOS 26.3.1 iPhone 16e simulator passed. From ios, `pod install --no-repo-update`, `xcodebuild -workspace AIChat.xcworkspace -scheme AIChat -configuration Debug -destination "id=$UDID" -derivedDataPath ../../../derived -jobs 4 CODE_SIGNING_ALLOWED=NO`, `xcrun simctl install "$UDID" ../../../derived/Build/Products/Debug-iphonesimulator/AIChat.app`, `xcrun simctl launch --terminate-running-process "$UDID" app.bnu4ka.chat -RCT_jsLocation 127.0.0.1:8081`. Inspected the simctl screenshot and confirmed the app process remained active on sign-in.
- Local screenshots under .local/verification/2634b5a. No credentials required for startup. Next T13 — sandbox Google sign-in with configured native OAuth clients and physical device checks. No live OAuth, authenticated chat or standalone release build tested.

### T13 — Smoother image generation and full-screen photo viewing

- Cached the halftone texture, wave mask and highlight, removed the 31 ms frame gate and eased the reveal. Filtered standalone English and Russian generated image filename labels from assistant text and Markdown blocks with photos. Replaced the generic sheet with a dark full-screen viewer sized from decoded image dimensions.
- Node 26.13.0 passed `pnpm typecheck`, `pnpm lint`, `pnpm test` (262), `git diff --check` and `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts -g 'image generation replaces|photo attachment opens|a user attaches a photo|first send keeps' --workers=2 --fully-parallel --output=/tmp/photo-fix-pw` (8 desktop/mobile Chrome tests after moving the web fade to CSS so Escape works immediately). Desktop recorded 45 texture draws in 45 animation callbacks over 735 ms. Inspected both landscape fixture viewer screenshots.
- No new configuration or deployment. Next T13 — check frame pacing and the viewer on physical iOS and Android devices. No live image generation.

### T14 — Photo web release from 2634b5a

- Owner authorized the master push and web publication. The remote branch and public revision both started at 2634b5a. No runtime, schema or environment changes.
- Node 26.13.0 and pnpm 12.18.0 passed `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm lint`, `pnpm test` (262), `DATABASE_URL=postgres://postgres@127.0.0.1:55449/postgres pnpm test:integration` (94 on a temporary local PostgreSQL instance, stopped), `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts -g 'image generation replaces|photo attachment opens|a user attaches a photo|first send keeps' --workers=2 --fully-parallel --output=/tmp/photo-release-pw` (8 synthetic Chrome cases) and `git diff --check`.
- Verify CI, Deploy web, revision and public health in the release report. Next T13 — physical device checks for photo viewing and motion.

### T13 — Curved image generation wave

- Replaced the straight highlight with an animated curve. Varying width, reflected light and shifting colors add depth beneath the cached dot texture. The frame test counts one texture draw per frame.
- Node 26.13.0 passed `pnpm typecheck`, `pnpm lint`, `pnpm test` (262), `git diff --check` and `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts -g 'image generation replaces|photo attachment opens|a user attaches a photo|first send keeps' --workers=2 --fully-parallel --output=/tmp/waves-pw` (8 desktop/mobile web cases, 45 desktop texture draws in 45 callbacks over 749 ms).
- From apps/client, `EXPO_PUBLIC_API_URL=http://127.0.0.1:8137 EXPO_NO_DOTENV=1 EXPO_OFFLINE=1 CI=1 node node_modules/expo/bin/cli export --platform web --output-dir /tmp/ai-wave/site` succeeded. Started `node /tmp/ai-wave/server.cjs` with a temporary synthetic profile and pending image tool. Inspected four Chrome frames. No live model calls, deployment or new configuration. Next T13 — check motion on physical devices.

### T13 — Local wave comparison

- Added a temporary local-only WebGL comparison to the synthetic web export. The current wave, fabric, pulse and vortex can be previewed with a sample coast photo. The baseline uses a simple preview wipe. No production controls or service changes.
- Passed `node --check .local/wave-preview/demo.js`, `pnpm typecheck`, `pnpm lint`, `pnpm test` (262) and `git diff --check`. Local Chrome via Playwright exercised all four choices at 1080×770 and confirmed replay completion at 390×740. No live generation or native device checks. Next T13 — integrate the selected variant after visual review.

### T13 — Single-wave preview refinement

- Replaced the local comparison with narrow, wide (default), mist and relief versions of one wave. All use the same dot-to-photo reveal. Local preview only.
- Passed `node --check .local/wave-preview/demo.js`, `pnpm typecheck`, `pnpm lint`, `pnpm test` (262) and `git diff --check`. Inspected all four Chrome previews and the intermediate photo frame, and verified automatic replay at 390×740. No configuration changes. Next T13 — apply the chosen motion to the client after review.

### T13 — Cool mist preview

- Made mist the local preview default with dark-theme info blue (#63a8f8), cyan and violet. Motion and photo colors are unchanged. Passed `node --check .local/wave-preview/demo.js`, `pnpm typecheck`, `pnpm lint`, `pnpm test` (262) and `git diff --check`. Checked the palette, photo transition and replay in local Chrome. No configuration or production changes. Next T13 — client integration after preview review.
- T13 local follow-up — increased minimum mist width from 0.29 to 0.36. Verified maximum remains 0.42. Passed `node --check .local/wave-preview/demo.js`, `pnpm typecheck`, `pnpm lint`, `pnpm test` (262) and `git diff --check`. Next T13 remains client integration.

### T13 — Local motion comparison

- Added silk (default), aurora and liquid light alongside the current mist reference in the local preview. Kept the cool palette and photo reveal. No production changes or configuration.
- Passed `node --check .local/wave-preview/demo.js`, `pnpm typecheck`, `pnpm lint`, `pnpm test` (262) and `git diff --check`. Local Chrome via Playwright exercised each mode at 1080×770 and verified replay at 390×740. Next T13 — integrate selected motion after review.

### T13 — Aurora preview variations

- Local preview keeps the original aurora and adds a moving glint, soft veil and stronger rays on the same timeline. Photo reveal unchanged. No production or configuration changes.
- Passed `node --check .local/wave-preview/demo.js`, `pnpm typecheck`, `pnpm lint`, `pnpm test` (262) and `git diff --check`. Local Chrome via Playwright exercised all four modes at 1080×770 and glint replay at 390×740. Next T13 — integrate the chosen variant following review.

### T13 — Local veil comparison

- Kept the original veil alongside deeper folds, a pearl highlight and softer focus. Motion timing, palette and reveal remain shared. No production or configuration changes.
- Passed `node --check .local/wave-preview/demo.js`, `pnpm typecheck`, `pnpm lint`, `pnpm test` (262) and `git diff --check`. Local Chrome via Playwright exercised all four modes at 1080×770 and verified replay at 390×740. Next T13 — integrate selected motion after review.

### T13 — Silver fog preview

- Local comparison now defaults to silver highlights over blue shadows alongside the original fog. Geometry, timing and photo colors are unchanged. No production changes.
- Passed `node --check .local/wave-preview/demo.js`, `pnpm typecheck`, `pnpm lint`, `pnpm test` (262) and `git diff --check`. Local Chrome via Playwright exercised both palettes at 1080×770 and verified replay at 390×740. Next T13 — integrate selected motion after review.
- T13 local preview recovery — `lsof -nP -iTCP:8137` showed six established browser connections while `curl -sSIL --max-time 4 http://127.0.0.1:8137/` returned 302 then 200. Moved the synthetic run stream into the preview page. Passed `node --check server.cjs` and `node --check site/preview-stream.js` in the temporary preview directory. Restarted `node /tmp/ai-wave/server.cjs`. Eight simultaneous tabs in one Playwright Chrome context loaded silver fog with zero network event streams. No client or production changes. Next T13 remains visual review.

### T13 / T14 — Silver fog integration and authorized web release

- Replaced the generated image cover with the selected WebGL silver fog. A 54 by 54 sample of the decoded photo colors the dots before the 1.65 s reveal exposes the original underneath. Without pixel access, the dots reveal the photo via transparency. Without WebGL, a gradient fades out. Reduced motion skips the transition. Preview controls and synthetic data stay outside the release.
- Node 26.13.0 passed `pnpm typecheck`, `pnpm lint`, `pnpm test` (262), `DATABASE_URL=postgres://postgres@127.0.0.1:55449/postgres pnpm test:integration` (94 on isolated PostgreSQL, stopped), `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts -g 'image generation replaces|photo attachment opens|a user attaches a photo|first send keeps' --workers=2 --fully-parallel --output=/tmp/silverClient-pw` (8 synthetic desktop/mobile Chrome cases) and `git diff --check`. Inspected the silver cover and sampled landscape reveal. Desktop rendered 45 draws in 45 animation callbacks over 764 ms.
- Owner requested push and deployment. Master and the public revision matched 1c3a6a4 before release. No new configuration, runtime or schema changes. Verify publication and public health in the release report. Next T13 — check on physical devices. No live model calls.

### T13 — Continuous silver fog on long runs

- The previous shader had a prominent roughly 12-second sweep and no explicit short timer. Made the full motion periodic over 120 seconds with matching angular velocities and an integer dot-grid drift. A shared phase survives web component remounts and caps stalls at 50 ms. The 1.65-second photo reveal remains independent.
- Node 26.13.0 passed `pnpm typecheck`, `pnpm lint`, `pnpm test` (262), `git diff --check` and `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts -g 'image generation replaces|photo attachment opens|a user attaches a photo|first send keeps' --workers=2 --fully-parallel --output=/tmp/seam-pw` (8 synthetic Chrome cases). Desktop measured 45 draws in 45 frames. Direct shader comparison at the two loop endpoints yielded mean absolute channel difference 0.00095 out of 255 versus 30.45 halfway through.
- Local Expo web export passed. No live model calls or production deployment. Next T13 — physical device motion checks.

### T14 — Continuous silver fog web release

- Owner authorized the master push and web deployment of the tested T13 changes above. Remote master and public revision both matched 632d499 before publication. Database and queue readiness returned ok. No new configuration, runtime or schema changes.
- Verify CI, Deploy web, the public revision and the served shader in the release report. Next T13 — physical device motion checks.

### T13 — Conversation motion and scrolling

- Opening a saved chat animates the thread once. Only optimistic rows enter individually, and the first send keeps its mounted thread through acknowledgement. Added web transitions to home, workspace sections and the jump control. The desktop rail keeps its existing 52/260 px endpoints and 220 ms timing. Chat and workspace move using transforms while sidebar content is clipped at a fixed layout width. The mobile drawer starts mounting on gesture activation and settles once per swipe.
- Replaced duplicate instant scroll requests with native animated following and a single time-based web animation that tracks the changing bottom. Web observes the content border box because the initial padding-only growth test missed the composer resize with the default content-box observer. Manual upward scrolling, focus, highlighted messages and reduced motion are respected.
- Node 26.13.0 passed `pnpm typecheck`, `pnpm lint`, `pnpm test` (262) and `git diff --check`. Local Chrome with synthetic data ran `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts -g 'conversation sidebar|slow upward scroll|first send|resumes following|pulling down in long|loading indicator and composer|a running chat shows|switching chats keeps|sidebar row menu|chat follows growing|workspace matches shared' --workers=2 --fully-parallel --output=/tmp/motion-pw`.
- 25 passed, one mobile-only pull test skipped on desktop. Sidebar expansion sampled only two chat layout widths. For 360 px of growth, scroll-frames.json recorded 18 callbacks over 283 ms on desktop and 19 over 300 ms on mobile web, maximum intervals 16.7 and 16.8 ms respectively. Reduced motion had no intermediate offsets. This measures browser callback cadence only. No configuration changes or deployment. Next T13 — profile native release builds on physical iOS and Android devices with 120 Hz displays.

### T14 — Conversation motion web release

- Owner authorized the master push and web deployment. Local HEAD, remote master and the public revision matched 6774fc7 before publication. Database and queue readiness were healthy. No backend, schema or environment changes.
- In addition to the T13 checks above, passed `pnpm install --frozen-lockfile` and `DATABASE_URL=postgres://postgres@127.0.0.1:55449/postgres pnpm test:integration` (94 tests on temporary isolated PostgreSQL, stopped). Record CI, Deploy web and public checks in the release report. Next T13 — physical device profiling.

### T13 — Published web client motion audit

- Verified public revision 10d1c82. Used local Chrome with synthetic API responses, 30 sidebar chats, 390×664 mobile emulation at DPR 3, normal and 4× CPU slowdown, and a 1280×720 desktop comparison. Sampled animation callback intervals at approximately 60 Hz. No authenticated production API requests or deployment.
- Local diagnostic commands in the ignored motion-audit directory: `node run.mjs m-1-50-a m-4-50-a`, `node run.mjs m-4-6-s m-4-50-s m-1-50-s d-1-50-s`, `node tap.mjs m-4-50-c m-4-6-c m-1-50-c m-4-50-t`, `node tap.mjs m-4-50-no1 m-4-50-base1 m-4-50-base2 m-4-50-no2 m-4-50-no3 m-4-50-base3`, `python3 summarize.py`.
- On 4× CPU slowdown, opening 50 messages created 1,877 DOM descendants and 125 button animations. Median worst gap across three fresh opens was 233 ms, versus 217 ms with button animations suppressed locally. A fresh six-message sample peaked at 100 ms. Sending peaked at 67–83 ms and opening the drawer at 50–67 ms. Touch scrolling and incremental synthetic output stayed below 17 ms in the sampled runs. Next T13 — prioritize rendering the visible history first, then profile on physical 120 Hz devices with the software keyboard.

### T13 — Mobile conversation rendering and paired measurements

- Web renders eight recent rows first, then prepends three per lower-priority update, preserving the existing row offset across commits. Message deep links bypass staging. Narrow native layouts request 12 rows per history page with the existing cursor. Fast queries skip the loading skeleton. The drawer prepares its hidden list after navigation and reuses unchanged rows. Sending updates edit controls independently of past message bodies. The first web send reuses an empty scroll container. Copy feedback still animates, while history buttons no longer run 125 simultaneous entrance animations.
- Node 26.13.0 passed `pnpm typecheck`, `pnpm lint`, `pnpm test` (262), `git diff --check`. Passed `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts -g 'conversation sidebar|slow upward scroll|first send|resumes following|pulling down in long|loading indicator and composer|a running chat shows|switching chats keeps|sidebar row menu|chat follows growing|workspace matches shared|opening a long chat|a late send failure|an authenticated user creates|editing a user message|a long message|search|drafted document|response tools save|settings expose|nested modal dismissal|reduced motion keeps|new chat|photo attachment opens|image generation replaces' --workers=3 --fully-parallel --output=/tmp/motion-pw` (55 passed, desktop skipped the touch-only test). The first run exposed a race in the account menu test helper. It now waits for navigation before selecting the account. The new history test verifies position during prepends, jump to latest, pending send and edit protection.
- From apps/client, `EXPO_OFFLINE=1 EXPO_PUBLIC_API_URL=http://localhost:3001 node node_modules/expo/bin/cli export --platform web --output-dir ../../.local/motion-audit/before` at 10d1c82 and the same command with output directory candidate passed. Also passed `EXPO_OFFLINE=1 EXPO_PUBLIC_API_URL=http://localhost:3001 node node_modules/expo/bin/cli export --platform ios --platform android --output-dir ../../.local/motion-audit/native --max-workers 2`.
- Local ignored measurement directory, Chrome 390×664 DPR 3, 30 conversations, 50 messages, synthetic API. Ran `node paired.mjs before candidate candidate before before candidate`, `node stable.mjs before candidate candidate before before candidate`, `python3 report.py`. Median of three peak animation callback intervals at 4× CPU slowdown in ms: open 233.3 → 66.6, send within history 149.9 → 50.0, drawer 49.9 → 33.3, first send 50.0 → 50.0. With sidebar IDs replaced on each refresh, first-send gaps above 25 ms rose from two to four. With stable IDs, first send peaked at 66.6 → 50.1 ms with three such gaps in both builds. Normal-speed open 33.4 → 16.8 ms. All measurements are local, without real accounts or deployment.
- No new configuration. Next T13 — profile first-send work with a real keyboard and verify high-refresh native frame pacing on physical hardware.

### T14 — Mobile rendering web release

- Owner authorized the master push and web deployment. Local HEAD, remote master and the public site matched 10d1c82 before publication. Database and queue readiness were healthy. No backend, migration or configuration changes.
- In addition to the T13 browser checks, Node 26.13.0 and pnpm 12.18.0 passed `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm lint`, `pnpm test` (262), `DATABASE_URL=postgres://postgres@127.0.0.1:55449/postgres pnpm test:integration` (94 on isolated temporary PostgreSQL, stopped) and `git diff --check`. Record CI, Deploy web and public checks in the release report. Next T13 — physical device profiling.

### T13 — Session refresh and tool activity

- Concurrent 401s share a refresh. Web Locks coordinate supported tabs and the client rechecks stored credentials before rotation. Only a rejected refresh (401) clears the matching session. Transport errors, throttling, server failures and a second resource 401 preserve it. Server lifetimes are unchanged.
- All 22 tools have English and Russian labels and icons. Only successful calls show a check. Waiting pauses the thinking indicator and updates the matching tool immediately on streamed questions and approvals.
- Node 26.13.0 passed `pnpm typecheck`, `pnpm lint`, `pnpm test` (269) and `git diff --check`. Local Chrome with synthetic API responses passed `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts -g 'two tabs share|an agent question|sidebar row menu|a document tool|an authenticated user creates' --workers=2 --fully-parallel --output=/tmp/act-pw` (10 desktop and mobile-web cases including two simultaneous tabs). The sandboxed Expo server did not start in time, so the browser checks ran outside the sandbox. The subsequent streamed status update is covered by two unit tests.
- No new configuration or deployment. Next T13 — verify background recovery on physical devices and long-lived sandbox sessions. Live Google login was not tested.

### T13 — Tool icons matching Thinking

- Shared the original brain's 24-unit SVG canvas, 1.7 stroke and round joins and caps with 22 tool drawings and two outcome marks. Kept the brain animation and retained the tool icon during waits.
- Node 26.13.0 passed `pnpm typecheck`, `pnpm lint`, `pnpm test` (269), `git diff --check` and `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts -g 'an agent question|sidebar row menu|a document tool' --workers=2 --fully-parallel --output=/tmp/icons-pw` (6 passed, Chrome desktop and mobile web with synthetic data). Inspected question, web search and file reading screenshots.
- No configuration changes or deployment. Next T13 — native device checks.

### T13 — Match tool activity to Thinking

- Executing tools reuse ActivityLabel for the native and web 1.8-second text sweep and icon pulse. All tool rows use the same typography and trailing icon layout without a pill background or outline. Queued, waiting and terminal states remain static and retain outcome colors.
- Node 26.13.0 passed `pnpm typecheck`, `pnpm lint`, `pnpm test` (269), `git diff --check` and `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts -g 'an agent question|sidebar row menu|a document tool' --workers=2 --fully-parallel --output=/tmp/icons-pw` (6 passed). Desktop and mobile Chrome tests compared computed styles with Thinking and verified both animations switch off under reduced motion.
- No new configuration or deployment. Next T13 — verify motion on physical iOS and Android devices.

### T14 — Session and activity web release

- Owner authorized master push and web deployment. Local HEAD, fetched master and public revision matched 6422a16 before release. Database and queue were healthy. Client-only release with no runtime, schema or configuration changes.
- Node 26.13.0 and pnpm 12.18.0 passed `pnpm install --frozen-lockfile` (retried with registry access), `pnpm typecheck`, `pnpm lint`, `pnpm test` (269), `DATABASE_URL=postgres://postgres@127.0.0.1:55449/postgres pnpm test:integration` (94, isolated temporary PostgreSQL stopped), `EXPO_OFFLINE=1 pnpm exec playwright test e2e/chat.spec.ts -g 'two tabs share|an agent question|sidebar row menu|a document tool|an authenticated user creates' --workers=2 --fully-parallel --output=/tmp/act-pw` (10, synthetic Chrome desktop and mobile web), and `git diff --check`. Record Actions and public verification in the release report. Next T13 — physical device and live session checks.

### T13 / T02 — Review stage 0, C01 account isolation

- Reproduced the original two-tab failure on the local web export with a synthetic login callback and intercepted POST. Bound requests to the UI owner and a cancellable lifetime. Storage, focus and page restoration now recheck the session. Rotation, local logout and session writes use the same lock. Account changes discard the private React tree, query client, drafts and pending work, including uploads and editor cleanup. The composer uses the authenticated owner immediately (also H07).
- macOS, Node 26.13.0, pnpm 12.18.0. Passed `pnpm typecheck`, `pnpm lint`, `pnpm test` (275), `git diff --check` and `EXPO_OFFLINE=1 EXPO_NO_TELEMETRY=1 pnpm exec playwright test e2e/chat.spec.ts -g 'C01|two tabs share|an authenticated user creates|first send|late send failure|settings expose|Google sign-in|reopens a draft' --workers=3 --fully-parallel --output="$FIX/stage0" --update-snapshots=none --reporter=list` (20/20 Chrome desktop and mobile web). FIX denotes the temporary output directory outside the repository throughout this review. Logout was held open, and separate delayed chat creation was released after a second login. No cross-account POST.
- No new configuration. No live OAuth or physical-device checks. Next T04–T07, stage 1 operation integrity.

### T04–T07 — Review stage 1, H01–H03, M08, M09

- The final model result, usage and terminal state commit together. Interrupted requests keep the uncertain-call boundary. A cancellation before submission closes under the current lease, and refusal of a second question persists before resuming. DELETE checks If-Match against the locked row before any destructive changes. The client clears associated data only after acceptance. Retry consumes confirmation synchronously. Pending sends preserve IDs across chat changes and web reloads, scoped to owner and chat, with a 24-hour limit.
- Passed `pnpm typecheck`, `pnpm lint`, `pnpm test` (282), `git diff --check`. The first partial integration run exposed the missing second-question checkpoint. After correction, `DATABASE_URL=postgres://postgres@127.0.0.1:55372/stage1 pnpm test:integration` passed (104/104, isolated PostgreSQL 17 with synthetic providers, including rollback, lease recovery and cancellation at submission). No live writes.
- Passed `EXPO_OFFLINE=1 EXPO_NO_TELEMETRY=1 pnpm exec playwright test e2e/chat.spec.ts -g 'H02|H03|deleting a conversation|failed first send|late send failure|first send keeps|settings expose|sending after recovery|C01' --workers=3 --fully-parallel --output="$FIX/stage1" --update-snapshots=none --reporter=list` (22/22), then the same command with `-g 'H02|H03|late first-send|first send|sending after recovery|user attaches|switching chats flushes'` and output `$FIX/stage1b` (20/20 including reload with lost acknowledgment). No new configuration. Next T13 stage 2, context and drafts.

### T13 / T15–T19 — Review stage 2, H04–H08, M07, M14, L02

- Branch selection and response attempts now share turn IDs, active history and summary boundaries. Search, navigation and project defaults are scoped to the current route. Chat settings gate sends until acknowledged, with optional If-Match for existing clients and replay before validation. Profile writes serialize and coalesce. Per-account composer drafts retain local edits on quota failures. Document edits survive tab changes in memory and version conflicts need explicit resolution. Reload restores the Workspace section and selection, but does not persist unsaved document text.
- Passed `pnpm typecheck`, `pnpm lint`, `pnpm test` (293), `git diff --check` and `DATABASE_URL=postgres://postgres@127.0.0.1:55372/stage2 pnpm test:integration` (106/106). Also passed `EXPO_OFFLINE=1 EXPO_NO_TELEMETRY=1 pnpm exec playwright test e2e/chat.spec.ts -g 'H06|M07|pending effort|late theme|settings expose|Russian auto|short replies default|a late first-send' --workers=3 --fully-parallel --output="$FIX/stage2a" --update-snapshots=none --reporter=list` (16/16), repeated with `-g 'H05|H07|H08|L02|M14|H02|H03|workspace persists|document citation|response tools save|switching chats keeps|new chat focuses|C01'` to stage2b (38/38) and `-g 'H04|H05|M14|editing a user|an agent question|a failed first send|H06|M07'` to stage2c (20/20). Includes delayed history, a completed remote turn and editing while saving. The next regression run will include the additional optimistic turn guard.
- No new configuration. Next T12 / T13 stage 3, reachable actions and recovery.

### T12 / T13 — Review stage 3, H09, H10, M04–M06

- Meeting search validates the time zone, aborts on edits and uses the submitted zone for a suggestion. The question dock scrolls independently and reacts to the available viewport. Space now activates radio choices on web. Failed reads distinguish a confirmed missing conversation from service interruptions, including key and Google setup. Resize accounts for the sidebar, preserving draft state and editor selection. The history drawer and account disclosure now handle layered focus and dismissal.
- Passed `pnpm typecheck`, `pnpm lint`, `pnpm test` (293), `git diff --check` and `DATABASE_URL=postgres://postgres@127.0.0.1:55372/stage3 pnpm test:integration` (106 including the extra legacy summary guard). After restarting Metro to pick up a new module, `EXPO_OFFLINE=1 EXPO_NO_TELEMETRY=1 pnpm exec playwright test e2e/chat.spec.ts -g 'H09|H10|research citations|an agent question|free.text|H02|H04|a failed first send|a late send failure' --workers=3 --fully-parallel --output="$FIX/stage3a2" --update-snapshots=none --reporter=list` passed 20/22. Corrected the long-question fixture to start a real synthetic turn. Repeated with `-g 'H10|M05|M04|M06|draft format persists|UI-15 reopens|draft conflict|document editor|conversation sidebar|UI-11|settings expose|nested modal'` to stage3b (24/28). Fixed Space and focus restoration. Repeated with `-g 'H10|H09|M05|M06|M04|C01 sign-out|H02 retry|conversation sidebar|settings expose|UI-11'` to stage3c (26/26, including the strengthened resize case).
- No new configuration. Real device keyboards and assistive technologies remain unverified. Next T05–T06 / GUI-01 stage 4, history, streams and cold loads.

### T05 / T06 / GUI-01 — Review stage 4, H11–H14, M01–M03, M13

- Paged history keeps its anchor, batches web layout and blocks duplicate loads. The initial snapshot shares a query with stream recovery. The server records only the acknowledged turn as seen and returns run metadata and sequence numbers without checkpoints. Delta writes serialize at 100 ms or 2 KiB. Markdown reuses stable blocks and reparses on completion. Search materializes visible IDs once per matching chat. Documents have a paged summary view, and the legacy list still returns full bodies. Hidden tabs defer requests. The automatic context warning still estimates a loaded thread. PDF links wait for a click. Photo loading uses visibility on web and mount on native. Admin search debounces, cancels and pages. Maps and the editor load separately on web.
- Passed `pnpm typecheck`, `pnpm lint`, `pnpm test` (305), `git diff --check`, `DATABASE_URL=postgres://postgres@127.0.0.1:55372/stage4 pnpm test:integration` (112/112) and `EXPO_OFFLINE=1 EXPO_NO_TELEMETRY=1 pnpm exec playwright test e2e/chat.spec.ts -g 'H11|M01|M02|M13|long chat|long-context|H08|H04|UI-17|M05|Generative UI map|UI-15|draft format|draft conflict|image generation replaces|photo attachment|a user attaches|workspace persists|document citation|response tools save|switching chats keeps|chat follows growing|reconnect|waiting for the first' --workers=3 --fully-parallel --output="$FIX/stage4a" --update-snapshots=none --reporter=list` (56/56). The initial typecheck rejected Promise.withResolvers in the worker test, corrected before verification.
- From apps/client, `EXPO_OFFLINE=1 EXPO_NO_TELEMETRY=1 EXPO_PUBLIC_API_URL=http://localhost:3001 node node_modules/expo/bin/cli export --platform web --max-workers 3 --output-dir "$FIX/perf/web"` followed by `cd "$FIX/perf" && node streaming.mjs && node perf.mjs` with the original synthetic review harness. Chrome CPU ×4, three trials, median peak frame gap on prepend 100 → 16.8 ms. Anchor movement 21,436 → 0 px in all six trials. Delayed opening 100 → 49.9 ms. Normal opening at ×4 was essentially unchanged at 50 ms. List streaming 166.7 → 33.3 ms and 33–38 → 0 long tasks, final answer complete. One legacy 50 × 30k draft trial had zero gaps over 25 ms vs seven before. Database-only first delta median 109.7 ms in five trials, excluding SSE delivery. A 1,000-match PostgreSQL search returned identical first 30 rows in 4.0 ms median vs 516.5 ms.
- Export repeated to `$FIX/release/web` after code splitting. Initial scripts dropped from 4,405,432 to 3,720,888 bytes (1,150,198 → 890,323 local gzip). `cd "$FIX/release" && node cases.mjs branch && node more.mjs media admin` confirmed 15 vs 23 API calls, one snapshot, one seen receipt, no automatic PDF links, 1 vs 28 additional admin GETs and 1,358 vs 5,256 DOM nodes. The web publishers now link only the previous release's original JS chunks. Passed `bash -n deploy/update-runtime.sh`, `bash -n deploy/publish-web.sh` and an isolated three-directory simulation of each link block. No live release or proxy changes. The checked-in proxy sets no-cache for index.html, without an explicit immutable policy for JS.
- No new credentials or schema migration. The API, worker and client should ship together. Next T13 → T14 / T19 / GUI-04 stage 5.

### T13 / T14 / T19 / GUI-04 — Review stage 5, M10–M12, L01 and acceptance

- Gmail and Calendar approvals label actions and fields in both languages, preserve user text and show times in the event zone. Error codes have readable messages. Semantic text, background and badge colors now have contrast tests for both themes. Shared icon actions expose keyboard and hover hints, and Workspace uses the same versioned rename and deletion dialog as chat. A shared motion subscription reacts to preference changes and resumes, including a missing conversation. Fixed the narrow header, the default model name before catalog resolution, and a 46 px map placeholder shift on wrapped mobile labels.
- Rechecked C01 with a stalled refresh. A rotation now uses a separate lock and a 15-second timeout. Login and logout can change local ownership immediately. A rotated token that arrives after local logout is discarded and revoked. The original stage 0 single lock no longer covers network I/O during login or logout.
- Passed `pnpm typecheck`, `pnpm lint`, `pnpm test` (313), `git diff --check` and `DATABASE_URL=postgres://postgres@127.0.0.1:55372/finalcheck pnpm test:integration` (112). The early stage 5 browser checks identified a wrong role in the forced colors test, a fixture returning the old theme, and a test pressing Enter during dismissal. Updated the fixtures and waited for focus restoration. The first full run `EXPO_OFFLINE=1 EXPO_NO_TELEMETRY=1 pnpm exec playwright test e2e/chat.spec.ts --workers=3 --fully-parallel --output="$FIX/final" --update-snapshots=none --reporter=list` had 261 passed, one touch-only skip on desktop and eight home screenshot mismatches. Corrected the header layout and model label. Repeated with `-g 'UI-18|L01|M12|C01|M06|M07|M11|H03|H04|H06|H11|long-context|a user attaches|workspace matches shared|Generative UI map|conversation sidebar|reasoning effort is'` to `$FIX/accept5`, 60/60 passed. The reference images and tolerances did not change.
- Passed `EXPO_OFFLINE=1 EXPO_NO_TELEMETRY=1 EXPO_PUBLIC_API_URL=http://127.0.0.1:8098 node node_modules/expo/bin/cli export --platform web --max-workers 2 --output-dir "$FIX/frozen/web"` from apps/client, then `node deploy/csp-smoke.mjs "$FIX/frozen/web"` in Chrome 159.0.8154.113. Ran `DATABASE_URL=postgres://postgres@127.0.0.1:55372/stage5 node "$FIX/smoke/run.mjs"` twice with fresh synthetic owners, including the final export. The temporary harness used the actual HTTP API, locally issued test credentials, PostgreSQL, SSE and executeRun with scripted output and catalog. It created a chat, edited a turn, selected the original variant, reloaded, continued and reloaded again. Three complete runs, three SSE connections and no browser or API errors per pass. The harness called the worker entry point directly after HTTP acceptance. It did not test a production queue or any external provider.
- Repeated the stage 4 web export to `$FIX/measured/web`. Initial scripts total 3,739,235 bytes (895,907 local gzip). `cd "$FIX/measured" && node check.mjs && node cases.mjs branch && node more.mjs media admin` passed. Aborted the first map and editor imports on desktop and mobile web. Try again restored both without height changes. Sign-in and an empty chat requested neither module. Confirmed one request per completed snapshot and seen receipt, no PDF prefetch and one extra admin query for a seven-letter search.
- From apps/client passed `EXPO_OFFLINE=1 EXPO_NO_TELEMETRY=1 EXPO_PUBLIC_API_URL=http://localhost:3001 node node_modules/expo/bin/cli export --platform ios --platform android --max-workers 3 --output-dir "$FIX/native-final"` including both DOM bundles. Started Metro with `CI=1 EXPO_OFFLINE=1 EXPO_NO_DOTENV=1 EXPO_NO_TELEMETRY=1 EXPO_PUBLIC_API_URL=http://127.0.0.1:38081 node node_modules/expo/bin/cli start --localhost --port 8081`. Used existing app.aichat debug shells in isolated iPhone 17 Pro (iOS 26.3.1) and Pixel 5 (Android 12 API 31) simulators. The Android shell used `adb reverse tcp:8097 tcp:8081`. Inspected light and dark sign-in screens with `xcrun simctl io` and `adb exec-out screencap -p`. The Android UI hierarchy reported the sign-in button as named, enabled, clickable and focusable. Stopped the temporary simulators, Metro and test PostgreSQL.
- No new credentials, deployments or signed builds. Next T13 physical device and provider checks, then release acceptance. Native authenticated flows, physical keyboards, VoiceOver and TalkBack, live OAuth, provider calls, an actual proxy cutover and store builds remain unverified.

#### T13 — Final regression checks

- The next full Chrome run (output `$FIX/all5`) had 270 passes, one desktop touch skip and one failure. After a rapid change back from reduced motion the sidebar retained a zero inline duration. Moved its width transition into the existing web motion stylesheet and extended the test to check three consecutive preference switches. Repeated `pnpm typecheck`, `pnpm lint`, `pnpm test` (313/313) and `git diff --check` successfully. `EXPO_OFFLINE=1 EXPO_NO_TELEMETRY=1 pnpm exec playwright test e2e/chat.spec.ts --workers=4 --fully-parallel --output="$FIX/all6" --update-snapshots=none --reporter=list` passed (271 passed, one touch-only skip on desktop, the gesture passed on mobile web). No reference images changed.
- From apps/client, repeated `EXPO_OFFLINE=1 EXPO_NO_TELEMETRY=1 EXPO_PUBLIC_API_URL=http://localhost:3001 node node_modules/expo/bin/cli export --platform web --max-workers 2 --output-dir "$FIX/verified/web"` and the same export with `--platform ios --platform android` to `$FIX/verified/native`. Both passed. The CSP harness rejected the cross-origin localhost:3001 API as expected for that configuration. Exported again with `EXPO_PUBLIC_API_URL=http://127.0.0.1:8098` to `$FIX/verified/csp`. `node deploy/csp-smoke.mjs "$FIX/verified/csp"` passed with no policy changes. `cd "$FIX/verified" && node check.mjs && node cases.mjs branch && node more.mjs media admin` confirmed unchanged selection after reload, stable map/editor heights through failed imports and retry, 15 initial API requests, no PDF prefetch and one extra admin query.

- Final synthetic probes `cd "$FIX/verified" && node streaming.mjs && node perf.mjs` on the exported app, iPhone 13 viewport in Chrome. Initial JS 4,405,432 → 3,739,078 bytes (1,150,198 → 895,854 local gzip). All six history trials retained the row at exactly the same Y coordinate, compared with a 21,436 px jump. At CPU ×4, median peak frame gap across three runs 100 → 16.8 ms during prepend and 166.7 → 33.4 ms for a 15,008-character Markdown list. All list answers reached the end with 2,406 descendants and zero long tasks. The 50 × 30k legacy draft sample recorded 0 vs 7 frame gaps over 25 ms. Delayed opening peak 100 → 66.7 ms. The trade-off is incremental mounting. On prepend the first three older messages appeared at 133 ms median and all 50 at 1,000 ms, compared with 100 ms for all at once before. These are local browser observations, not device or network guarantees.

#### T13 — History follow-up

- In the preceding build, the ordinary history opening peak at CPU ×4 differed between series. Compared both exports using `cd "$FIX/verified" && node opening.mjs "$AUDIT" page`, six pairs in alternating order and a fresh Chrome context per trial. AUDIT denotes the temporary original review export. Median first content and all 50 rows were unchanged at 133 ms and 1,083 ms but the median peak gap increased from 50.1 to 66.6 ms.
- The web history now starts with four messages on narrow displays when the last two turns contain enough text, keeps eight for short messages and larger displays, and gives later batches a 16 ms delay. Added an assertion that the completed initial load is at the bottom before testing upward scrolling. Repeated the web export under `$FIX/tuned/web`. Passed `cd "$FIX/tuned" && node perf.mjs && node opening.mjs "$AUDIT" page && node streaming.mjs && node check.mjs && node cases.mjs branch && node more.mjs media admin`. In the six new pairs the first batch appeared at 125 ms in both versions, all 50 messages at 1,050 → 808.5 ms, and the median peak gap was 41.65 → 50 ms. In the three original-style trials ordinary opening was 49.9 → 50 ms. No consistent improvement to the peak on ordinary opening. With 1.1 s delayed data the peak was 100 → 33.3 ms. Prepend now shows its first three messages at 117 ms and all 50 at 567 ms (100 ms for all at once before), median peak 100 → 16.8 ms and 0 px movement. List streaming 166.7 → 33.3 ms, no long tasks. No change in request counts.
- Passed `pnpm typecheck`, `pnpm lint`, `pnpm test` (313), `git diff --check` and repeated the previous native and CSP exports into `$FIX/tuned`. `node deploy/csp-smoke.mjs "$FIX/tuned/csp"` exposed an intermittent M04 crash during login. The generic synthetic response HTTP 200 with null data reached a success-only credential check. Next T13 recheck invalid credential responses before acceptance.

#### T13 — M04 response validation and acceptance

- The full run to `$FIX/all7` passed (271 passed and one touch-only skip on desktop) after the history adjustment. Credential reads now validate the existing shared schema. An invalid HTTP success response uses the same localized read failure and retry as a temporary error. Onboarding requires a known version to save, keeps input through refetch and allows skipping. Corrected the synthetic missing-key response to match the server and added a separate null-response test covering both chat and onboarding.
- Passed `pnpm typecheck`, `pnpm lint`, `pnpm test` (313/313) and `git diff --check`. Repeated all three Expo export commands above to `$FIX/last/web`, `$FIX/last/csp` and `$FIX/last/native` successfully. Passed `node deploy/csp-smoke.mjs "$FIX/last/csp"` three times with the original policy and harness. Repeated `DATABASE_URL=postgres://postgres@127.0.0.1:55372/stage5 node "$FIX/smoke/last.mjs"` with the latest same-origin export, a fresh synthetic user, real local HTTP and PostgreSQL, scripted worker and SSE. Three completed runs, three SSE connections, no browser or API errors. Stopped the temporary database. The latest server integration suite remains 112/112. These last changes are client-side only.
- Passed `cd "$FIX/last" && node check.mjs && node cases.mjs branch && node more.mjs media admin`. Initial scripts total 3,739,495 bytes and 896,086 bytes with local gzip. No change in request counts, height preservation or retry results. Frame timings above were captured before this last credential parsing change.

- Final `EXPO_OFFLINE=1 EXPO_NO_TELEMETRY=1 pnpm exec playwright test e2e/chat.spec.ts --workers=4 --fully-parallel --output="$FIX/all8" --update-snapshots=none --reporter=list` completed with 273 passes, zero failures, one desktop skip for the gesture exercised on mobile web. Both projects passed all C01 and M04 cases. No migration or new external configuration for these changes. Next T13 physical-device, accessibility and sandbox provider acceptance before a coordinated API, worker and client release. No commit, push or deployment.

### T13 — Full runtime release preparation after review stages 0–5

- The owner authorized a master push and full API, worker and web release. `git fetch origin master`, `git merge-base --is-ancestor origin/master HEAD`, `git diff --stat origin/master` and the public revision check confirmed 838830a as the starting point. Readiness reported database and queue ok. No new migrations. The full updater checks the live ledger, verifies backups and waits for active runs before switching services. Unrelated Xcode changes stayed out of the release.
- In an isolated checkout of the staged tree with Node 26.13.0 and pnpm 12.18.0, passed `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm lint`, `pnpm test` (312, excluding the separate local iOS plugin test), `DATABASE_URL=postgres://postgres@127.0.0.1:55372/masterreview pnpm test:integration` (112, fresh isolated PostgreSQL database, server stopped), `bash -n deploy/update-runtime.sh` and `bash -n deploy/publish-web.sh`. Passed `EXPO_OFFLINE=1 EXPO_NO_TELEMETRY=1 pnpm exec playwright test e2e/chat.spec.ts -g 'C01|H02 a lost|H03 stale|H04 switches|H08 Library|M04 a null|H11 M01|M12 switching|L01 Workspace|an authenticated user creates|a user attaches|Generative UI map|conversation sidebar collapses' --workers=3 --fully-parallel --output="$FIX/release-pw" --update-snapshots=none --reporter=list` (34, desktop and mobile web). From apps/client passed `EXPO_OFFLINE=1 EXPO_NO_TELEMETRY=1 EXPO_NO_DOTENV=1 EXPO_PUBLIC_API_URL=https://chat.agent-gabena.site node node_modules/expo/bin/cli export --platform web --max-workers 2 --output-dir "$FIX/master-export"` and the workflow's forbidden-marker and origin checks. `git diff --cached --check` passed. Record the resulting SHA, Actions URLs, runtime verification notice and public status in the release report. Next T13 physical device and live provider acceptance.

### CHAT-205 / CHAT-206 — automatic titles and reasoning effort

- The generator accepted incomplete streams, sliced overlong phrases and could rerun on a successful retry. The title now uses one bounded request after the first successful answer to the original message, including a standalone draft. It asks for a specific phrase in the user's language. The default title model gets low effort and a 384-token cap. A custom model keeps its own effort default. Checked the public OpenRouter model catalog and the reasoning and completion documentation. No paid calls.
- Reject incomplete provider finishes, unsuitable one-word labels, dangling conjunctions, multiline or oversized results. Keep the existing first-message or filename fallback. Recheck ownership, the active branch and automatic title at write time. Do not refresh old names in bulk. Check the current conversation after 2, 6 and 16 seconds while its first title is provisional. Merge only the changed title into normal and pinned rows. Preserve activity and newer edits.
- The effort picker now animates the thumb, fill and label highlight from one continuous position, snaps on release, respects reduced motion and blocks input while settings save. Allow a supported effort before sending the first message via the optional conversation creation field. A new chat resets to Default. The selected level only applies to supported future runs. The title request is separate.
- Passed `pnpm typecheck`, `pnpm lint`, `pnpm test` (316, including the independent local iOS version test), `git diff --check` and `DATABASE_URL=postgres://postgres@127.0.0.1:55372/topicchecktwo pnpm test:integration` (117/117, fresh local PostgreSQL). An initial standalone draft test inadvertently requested a multi-step document. Changed its input to the existing single-deliverable form and verified the dedicated completion path. Tests cover late manual rename, truncation, provider timeout, retries and all four effort values through HTTP, persisted settings, run execution and the outbound OpenRouter request with synthetic responses.
- Passed `EXPO_OFFLINE=1 EXPO_NO_TELEMETRY=1 pnpm exec playwright test e2e/chat.spec.ts -g 'reasoning effort|pending effort|H06|H05 search' --workers=3 --fully-parallel --output="$FIX/effortC" --update-snapshots=none --reporter=list` (12 desktop/mobile-web tests). Inspected both picker screenshots. The browser test samples intermediate frames and verifies a single write after fractional dragging.
- From apps/client passed `EXPO_OFFLINE=1 EXPO_NO_TELEMETRY=1 EXPO_PUBLIC_API_URL=http://127.0.0.1:8098 node node_modules/expo/bin/cli export --platform web --max-workers 2 --output-dir "$FIX/topic-web2"` and the same command with `--platform ios --platform android --max-workers 2 --output-dir "$FIX/topic-native"`. Passed `DATABASE_URL=postgres://postgres@127.0.0.1:55372/stage5 node "$FIX/smoke/topic2.mjs"` with the exported client, local Fastify, synthetic owner, PostgreSQL, actual run executor, browser SSE and OpenRouter adapter with simulated provider responses. The delayed name appeared without reload. Medium on the first send, High on edit and after reload, low only for the title. Three completed runs and no browser or API errors. Stopped the database.

- Passed `EXPO_OFFLINE=1 EXPO_NO_TELEMETRY=1 pnpm exec playwright test e2e/chat.spec.ts --workers=4 --fully-parallel --output="$FIX/topicreg" --update-snapshots=none --reporter=list` (277 passed, one desktop skip for touch-only history pull tested on mobile web).
- Native component check on a temporary iPhone 17 Pro simulator with iOS 26.3.1. Installed the existing debug shell with `xcrun simctl install "$UDID" "$APP"`. Ran an isolated synthetic screen importing the real picker, theme and modal, from its temporary directory using `CI=1 EXPO_OFFLINE=1 EXPO_NO_DOTENV=1 EXPO_NO_TELEMETRY=1 EXPO_PUBLIC_API_URL=http://127.0.0.1:38081 node node_modules/expo/bin/cli start --localhost --port 8081 --max-workers 2`. Passed `maestro --device "$UDID" test demo.yaml --debug-output "$FIX/effort-native-maestro"` and the same command with `demo-video.yaml` from the temporary directory. Selected High, dragged to Low, returned to Default, dragged to High, tapped Low, dragged to Medium. All six changes triggered exactly one callback each. Recorded a local MP4 and inspected the dark picker screenshot. Stopped Metro and removed the temporary simulator.
- No migration, new service or credentials required. Next T13 acceptance on physical devices and with live sandbox model responses. Native checks here covered the isolated component. Exact production titles, provider response quality and reasoning cost or latency changes have not been verified. Release API and worker together with updated clients because the prior create schema rejects unknown fields. No push or deployment for this follow-up.

### CHAT-205 / CHAT-206 — full release preparation

- Owner authorized the master push and full VPS release. The public revision matched 22e4931 after `git fetch origin master`, `git merge-base --is-ancestor origin/master HEAD` and `git diff --stat origin/master`. Public database and queue readiness were ok. No new migrations. Keep the unrelated Xcode work local.
- In an isolated checkout of the staged source, Node 26.13.0 and pnpm 12.18.0 passed `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm lint`, `pnpm test` (315 tests), `DATABASE_URL=postgres://postgres@127.0.0.1:55372/topicrelease pnpm test:integration` (117 tests in a fresh temporary database, stopped), `bash -n deploy/update-runtime.sh` and `bash -n deploy/publish-web.sh`. Passed `EXPO_OFFLINE=1 EXPO_NO_TELEMETRY=1 pnpm exec playwright test e2e/chat.spec.ts -g 'reasoning effort|pending effort|H06|H05 search|C01|an authenticated user creates|conversation sidebar collapses|H02 a lost|H03 stale' --workers=3 --fully-parallel --output="$FIX/topic-release-pw" --update-snapshots=none --reporter=list` (26 desktop and mobile web tests). From apps/client passed `EXPO_OFFLINE=1 EXPO_NO_TELEMETRY=1 EXPO_NO_DOTENV=1 EXPO_PUBLIC_API_URL=https://chat.agent-gabena.site node node_modules/expo/bin/cli export --platform web --max-workers 2 --output-dir "$FIX/topic-prod"` and the workflow origin and forbidden-marker checks. Passed `git diff --cached --check`. Record the resulting SHA, run URLs, runtime verification notice and independent public checks in the release report. Next T13 physical device and sandbox provider acceptance.
