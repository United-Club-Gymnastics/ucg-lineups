# Provenance: files copied from ucg-platform

Source: `~/Developer/ucg-platform` (read-only), commit `32fb372`. Every copied file carries the header
`// Copied from ucg-platform@<sha> <path> — keep in sync by hand`.

| Platform path @ sha | Local path | What changed |
|---|---|---|
| `src/lib/competition-order.ts` @32fb372 | `src/lib/competition-order.ts` | Header only |
| `src/lib/squad-builder.ts` @32fb372 | `src/lib/squad-builder.ts` | `APPARATUS` import now from `./apparatus` |
| `src/lib/types.ts` @32fb372 | `src/lib/apparatus.ts` | Only `Discipline` and `APPARATUS` extracted |
| `tests/competition-order.test.ts` @32fb372 | `tests/competition-order.test.ts` | Header only |
| `tests/lib/squad-builder.test.ts` @32fb372 | `tests/lib/squad-builder.test.ts` | Header only |
| `src/components/ui.tsx` @32fb372 | `src/components/ui.tsx` | Only `Field`, `Modal`, `Badge`, `Tabs`; `Field` no longer auto-wires `Combo` (not copied) |
| `src/index.css` @32fb372 | `src/index.css` | Font-faces, `:root` tokens, base styles, and the `.btn`/`.badge`/`.field`/`.input`/`.tabs`/`.modal` rules only. Step 3: closed a dangling `H7` comment that hid the `.badge` rules, and appended the `.co-apparatus-grid` / `.co-drop-*` rules from @e57754a |
| `src/components/CompetitionOrderCard.tsx` @e57754a | `src/components/CompetitionOrderCard.tsx` | Controlled component: props `athletes`, `discipline`, `groups`, `sections`, `editable`, `apparatus`, `onChange`. Removed the platform store, Supabase pushes, toasts, event lock, people slices, the level `<select>` and card shell, and the reconcile-and-persist effect. Deviation: one `DndContext` for all groups of the shown apparatus (one `SortableContext` + droppable per group) so athletes can be dragged between groups (`dropAthlete` in `club-order-model.ts`); one apparatus shown at a time. Drop line, sensors, announcements and the "→ B" buttons kept |
| `tests/components/competition-order-groups.test.tsx` @e57754a | `tests/components/competition-order-groups.test.tsx` | Rewritten around a state harness for the controlled card; lock/toast/store tests dropped; read-only, apparatus filter and `membershipChanged` tests added; cross-group drag in `tests/components/cross-group-drag.test.tsx` (new) |
| `src/assets/brand/mark.svg` @d4fd8ba | `src/lib/pdf/logo-mark.ts` | Step 6: only the seven path outlines, as strings (viewBox 126), so jsPDF draws the UCG mark as black vectors and the preview fills the same paths black. No font, no `mark.png`; the "United Club Gymnastics" wording beside it is set in Helvetica |

## Ported from nationals-tools (read-only), commit `0b8116a`

Not byte copies: a React rewrite of the vanilla-JS dropdown, keeping its look and keyboard behaviour.

| nationals-tools path @ 0b8116a | Local path | What changed |
|---|---|---|
| `public/shared/select.js` | `src/components/Select.tsx` | Rewritten as a React component (`value` / `onChange(value)` / `options`). Kept: button with `role=combobox`, `aria-haspopup/expanded/controls/activedescendant`, `role=listbox` / `role=option` / `aria-selected`, Up/Down/Home/End, Enter/Space, Escape, Tab closes, focus stays on the button. Added: multi-letter typeahead (the original matched one letter), disabled options skipped, Escape handled in the window capture phase so an enclosing dialog does not close too, a hidden input carrying the value (forms; a dialog notices the change), the list drawn in a fixed-position portal that shifts and flips to stay on screen |
| `public/shared/enhance-selects.js` | `src/components/Select.tsx` | Its label wiring (`label[for]` or `aria-label` names the box) is covered by `Field` recognising `Select` (`src/components/ui.tsx`) plus the `aria-label` prop; its "hide the native select" mechanism is not needed (we replace the `<select>` elements instead) |
| `public/shared/styles.css` lines ~96-113 (`select` rules) and ~335-375 (`.dd-*`, `.combo-list`) | `src/components/select.css` | `.dd-button`, `.dd-list` (was `.combo-list`), chevron, coral focus ring, bold selected, light-blue active/hover. Changed: focus border is `--coral-text` (5.2:1 on white) instead of `--coral-500` (2.9:1); `position: fixed` list; `.dd-sm` compact size; ellipsis on the box, wrapping in the list |

Config copied and simplified (not provenance-tracked code): `tsconfig*.json`, `eslint.config.js`.

## Not copied (decided in step 4)

- `src/components/ClubGroupSquadBuilder.tsx` @32fb372: built fresh instead as `src/components/SquadBoard.tsx` (it is wired to the platform store, Supabase pushes and toasts; the layout, labels and swap/specialist behaviour follow the approved prototype). `SquadBoard.tsx` carries a header saying so. Its `squad-builder.ts` helpers are reused unchanged through `src/lib/squad-balance.ts`.

## Not copied

Fonts: the licensed woff2 files are never committed; `@font-face` rules point at the platform's public `brand` bucket.

- `src/index.css` `.badge`: radius changed from 99px to `var(--radius-sm)` and `line-height: 1.35` added (2026-10-18), because wrapped badges looked like ovals.

- `public/favicon.svg`: white mark paths from ucg-platform `src/assets/brand/mark-white.svg` (@32fb372, public artwork) on a #184b56 circle; PNG icons resized from Julia's supplied image (2026-10-19).

## Session reminder email (ucg-platform `5824208e`, 2026-10-30)

| Platform path @ 5824208e | Local path | What changed |
|---|---|---|
| `supabase/functions/_shared/session-reminder-email.ts` | `src/lib/email/session-reminder-email.ts` | Header only |
| `supabase/functions/_shared/email-layout.ts` | `src/lib/email/email-layout.ts` | Header only |
| `supabase/functions/_shared/session-time.ts` | `src/lib/email/session-time.ts` | Header only |
| `supabase/functions/_shared/session-date.ts` | `src/lib/email/session-date.ts` | Header only |
| `tests/session-reminder-email.test.ts` | `tests/lib/session-reminder-email.test.ts` | Header; import path |

## Session assignments (2026-12-12)

All from ucg-platform `e62f98a5`. Every `.ts` file carries the header; the fixture JSON files cannot (they are byte copies). Shared files had their `./x.ts` import suffixes dropped (lineups style); otherwise a file says "Header only" unless noted. Spec: `docs/spec.md` §9a.

| Platform path @ e62f98a5 | Local path | What changed |
|---|---|---|
| `supabase/functions/_shared/session-assignments/types.ts` | `src/lib/session-assignments/types.ts` | Header, import suffixes. Platform-only fields (`account`, `combos`, `host`, `platform`, `source: 'platform'`, `SaHostState`, `SaPlatformLedger`) left in place, unused |
| `.../defaults.ts`, `format.ts`, `lines.ts`, `rules.ts`, `synchro.ts` | `src/lib/session-assignments/{defaults,format,lines,rules,synchro}.ts` | Header, import suffixes. Replace the platform's one-line re-export shims in `src/lib/session-assignments/` |
| `.../publish.ts` | `src/lib/session-assignments/publish.ts` | Header, import suffixes; `renderEmail` now from `../email/email-layout`; `esc` defined locally (the platform imports it from `sanction-emails.ts`, not copied) |
| `.../stored-plan.ts` | `src/lib/session-assignments/stored-plan.ts` | Header, import suffix. Whole file (pure, 54 lines): `plan-state.ts` needs `parseStoredPlan` / `StoredPlanParts` |
| `.../platform.ts` (only `splitMessage`, `hostLineWarnings`) | `src/lib/session-assignments/host-warnings.ts` | Just those two functions; `status.ts` and `review.ts` call `hostLineWarnings` (always `[]` here, since `host` is never set) |
| `src/lib/session-assignments/{scoreflippers,assign,compare,plan-state,prior-file,row-details,request-chips,synchro-filter,sa-tabs,sa-worker,sa-worker-protocol,index,test-helpers,workbook,sheets}.ts` | same names in `src/lib/session-assignments/` | Header only |
| `src/lib/session-assignments/status.ts`, `review.ts` | same | Header; `hostLineWarnings` imported from `./host-warnings` instead of `./platform` |
| `src/lib/session-assignments/plan-state.ts` | same | Header; `stored-plan` imported from `./stored-plan` |
| `src/lib/session-assignments/export.ts` | same | Header; `SheetModel` interface declared in the file (copied from `src/lib/host-export.ts`) instead of imported |
| `src/lib/session-assignments/__fixtures__/load.ts` and `__fixtures__/2026/*.json` | same | Header on `load.ts` only. Checked anonymised: every name is `Athlete NNNN` / `Club NNN`, every address `*@example.test` |
| `src/lib/session-assignments/*.test.ts` (assign, engine.fixture, export, format, line-splits, plan-state, publish, request-chips, review, row-details, rules, sa-tabs, scoreflippers, sheets, synchro-filter, workbook) | `tests/lib/session-assignments/*.test.ts` | Header; import paths point at `src/lib/session-assignments/` (lineups runs only `tests/**`). `publish.test.ts` and `line-splits.test.ts`: the `contentHash` (publish-run.ts) assertions and the `matchLateReg` "late placement" test removed |

Not copied: `platform.ts` (adapter), `platform-read.ts`, `publish-run.ts`, `late-placement-*.ts`, `layout-settings.ts` (platform-only); their tests `platform.test.ts`, `platform-publish.test.ts`, `publish-run.test.ts`, `review-fixes.test.ts`, `layout-settings.test.ts`.

## Session assignments T2 (2026-12-12)

From ucg-platform `e62f98a5`. "Ported" files are substantially rewritten; each carries the header saying so.

| Platform path @ e62f98a5 | Local path | What changed |
|---|---|---|
| `src/components/session-assignments/use-sa-plan-doc.ts` | `src/components/session-assignments/use-sa-doc.ts` | Ported. Firestore load/save through `src/lib/data/sa-store.ts`, the shared `Autosaver` and `SaveIndicator` instead of the platform's own save state; part-level change detection (`doc-codec.ts`); stale `updatedAt` handled by a transaction |
| `src/components/session-assignments/SessionAssignmentsTab.tsx` | `src/components/session-assignments/SessionAssignmentsTab.tsx` | Ported. Lineups `Tabs` (pill), sub-tab remembered in `localStorage` per meet, no URL deep-link, no MFA/capability gate, no worker (`useSaAssign`), no toast; Assignments / Synchro / Gym load / Review are placeholders until T3 |
| `src/components/session-assignments/SaDataPanel.tsx` | `src/components/session-assignments/SaDataPanel.tsx` | Ported. "Use platform registrations" card, `usePlatformRead`, `eventId`, `savePending`, busy fieldset, icons and the host-moved wording removed; styled `Select` for the mapping pickers; Badge tones mapped to lineups' (`good`->`ok`, `attention`->`warn`, `urgent`->`err`, `label`/`neutral`->`info`) |
| `src/components/session-assignments/SaSetupPanel.tsx` | `src/components/session-assignments/SaSetupPanel.tsx` | Ported. Read-only Sessions table replaced by the new editor (`SaSessionsEditor.tsx`, not from the platform); level-group locks moved to their own card; styled `Select` for native selects; local `disciplineLabel` |
| `src/components/session-assignments/sa-shared.tsx` | `src/components/session-assignments/sa-shared.tsx` | Header only |
| `src/components/session-assignments/setup-helpers.ts` | `src/lib/session-assignments/setup-helpers.ts` | Header, import path only |
| `src/index.css` `.sa-*` block (lines ~2893-3022) | `src/components/session-assignments/session-assignments.css` | Only the classes Data and Sessions & gyms use; lineups tokens; `.card-title` -> `.sa-title`, `.status-note` -> `.sa-note`; `.sa-scroll` made `position: relative` (contains `.sr-only` header text); sticky first column and status-colour classes not ported |

Written for lineups (no platform source): `src/lib/session-assignments/{doc-codec,sessions-editor,time-text,sa-labels}.ts`, `src/lib/data/sa-store.ts`, `src/components/session-assignments/{SaSessionsEditor,SaTimeInput}.tsx`, `src/pages/AdminSessionAssignments.tsx`.

## Session assignments T3 (2026-12-12)

From ucg-platform `e62f98a5`. "Ported" files carry a header saying what changed.

| Platform path @ e62f98a5 | Local path | What changed |
|---|---|---|
| `src/components/session-assignments/use-sa-assign.ts`, `download-helpers.ts` | same names in `src/components/session-assignments/` | Header only |
| `src/components/session-assignments/SaAssignPanel.tsx` | same | Ported. Styled `Select` for the filters and each line's session; Badge tones mapped; no toast (errors go to an `onError` prop), no icons, no "Placed by host" badge; the download is `SaDownload` |
| `src/components/session-assignments/SaSplitDialog.tsx` | same | Ported. "Move to" is the styled `Select` |
| `src/components/session-assignments/SaSynchroPanel.tsx`, `SaLoadPanel.tsx` | same | Ported. Styled `Select`, Badge tones, no icons, empty state is `SaEmpty` |
| `src/components/session-assignments/SaReviewPanel.tsx` | same | Ported. The Publish card is lineups' own `SaPublishCard` (T4), no `usePlatformRead` / `onReadAgain`, no host-changes card; added the Export card and the email preview |
| `src/components/session-assignments/SessionAssignmentsTab.tsx` | same | (T2 file, extended) derives model / plan / statuses / synchro as the platform does and holds the Assignments and Synchro filters |
| `src/components/session-assignments/sa-shared.tsx` | same | (T2 file) added `SaEmpty` |
| `src/components/session-assignments/SaDataPanel.tsx`, `SaSetupPanel.tsx` | same | (T2 files) `busy` prop: the panel is a disabled fieldset with a note while an assignment run is going |
| `src/lib/xlsx-download.ts` | same | Ported. `SheetModel` imported from `session-assignments/export`; workbook creator "UCG Lineups" |
| `src/index.css` `.sa-*` block (rest of it) | `src/components/session-assignments/session-assignments.css` | Assignments rows, chips, legend, split list, stacked cards (`@container`), gym-load bands, hand-set cell. Tokens mapped (`--ucg-navy` -> `--navy-800`, `--ucg-blue-green` -> `--bluegreen`, `--ucg-golden-yellow` -> `--gold`, `--line-soft` -> `--line`); hand-set is `--gold` + navy text (platform: `--gold-100`); load bands use the badge fills; no sticky first column |
| `tests/components/session-assignments-{panels,split,tab-filters,download}.test.ts*` | `tests/components/` | Header; styled `Select`s driven with `choose`; new props; platform-only cases dropped; email preview, Export card and `draftDownload` cases added |

Written for lineups (no platform source): `src/components/session-assignments/{SaDownload,SaEmailPreview}.tsx`, `src/lib/session-assignments/draft-download.ts`.

## Session assignments T4 (2026-12-12)

No file is copied in T4; the Publish card and the iContact export are written for lineups. Behaviour is modelled on the platform (ucg-platform `e62f98a5`):

| Platform reference | Local file | What it takes from it |
|---|---|---|
| `src/components/session-assignments/SaPublishCard.tsx`, `supabase/functions/publish-session-assignments/index.ts` | `src/components/session-assignments/SaPublishCard.tsx` | Same preconditions (blockers disable Publish; waits for a pending save), the status wording ("Changed since publish"), the https-only "View Sessions Live" field whose change is not a plan change, and "published again meanwhile = stale". No emails, no test send, no reply-to, no per-club results |
| `supabase/functions/_shared/session-assignments/publish.ts` (already copied as `publish.ts`) | `src/lib/session-assignments/icontact.ts` | Reuses `buildSnapshot`, `changedRecipientKeys`, `sortedSnapshotLines`, `validSessionsUrl`, `renderEmail`; the email wording and the plain-text line format are repeated from `renderAssignmentEmail` (tests assert they match) |
| `supabase/functions/_shared/session-assignments/publish-run.ts` ("any edit flips status to draft") | `src/lib/data/sa-store.ts` `saveSaFields` | A save of a published doc sets `status: 'draft'`; only the publish write keeps `published` |

Written for lineups (no platform source): `src/lib/session-assignments/icontact.ts`, `src/components/session-assignments/{SaPublishCard.tsx,icontact-download.ts}`, tests `tests/lib/session-assignments/icontact.test.ts`, `tests/components/session-assignments-publish.test.tsx`.
