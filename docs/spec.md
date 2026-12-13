# UCG Lineups — spec

Stopgap meet-day tool for UCG Nationals: clubs set competing order, UCG builds squads, and the
app prints scorecards and rotation sheets. It will be replaced by the UCG platform
(`~/Developer/ucg-platform`), so the exports must look like what the platform will produce, and
layout logic lives in pure modules the platform can take over.

Approved prototype: https://claude.ai/artifact/4ar1y7fF9f19xrYYfwzBvX (mock data only).
Decisions below are Julia's unless marked *(assumption)*; they came from the prototype comment
threads on 2026-10-18.

## 1. Stack

- React 19 + TypeScript + Vite, hosted on **GitHub Pages** at `lineups.unitedclubgymnastics.org`
  (repo `United-Club-Gymnastics/ucg-lineups`). Push to `main` → test → build → deploy.
- **Firebase project `ucg-lineups`** (UCG Google Cloud): Firestore + Firebase Auth (Google).
  Security lives in `firestore.rules`. Rules are deployed by hand with Julia's go-ahead.
- Admins: any verified `@unitedclubgymnastics.org` Google account, or an `admins/{email}` doc.
- Sign-in uses `signInWithPopup` through `ucg-lineups.firebaseapp.com` (GitHub Pages has no
  `/__/auth` handler; same as gymact-waiver).
- Email: the signed-in admin's own Gmail via the Gmail API (`gmail.send` scope requested by a
  re-auth popup, short-lived token, nothing stored), From = the admin's *Send mail as* alias
  `info@unitedclubgymnastics.org`. Same pattern as nationals-tools
  (`public/shared/firebase.js` `connectGmail`, `public/registration/admin-email.js`).
- PDFs: jsPDF; "separate PDFs" downloads use JSZip. Spreadsheet import: ExcelJS.
- Synchro pairs are read directly from the Synchro partner tool's public Firestore collection
  `synchroPairs` in project `ucg-nationals-tools` (second Firebase app instance, read-only).

## 2. Import (admin)

Source files are ScoreFlippers/INSIGHT exports. **Never use `NAIGC Nationals_AthleteList`** (it
comes from SF Events and goes stale).

| File | Gives |
|---|---|
| `Athletes_Export.xlsx` | every entry: Bib, FirstName, LastName, Type (WAG/MAG/T&T), Club (**full name — always print this, never Team/short name**), Level, Session (`<session name> - <location>`: `Session 1 - Orange`, `MAG Finals - Orange`, `MAG Session 1 - Dupont`), `Athlete_Email` (kept for the Session details email, §7; admin-only, never in a club link or on a sheet) |
| `WAG_Export.xlsx`, `MAG_Export.xlsx` | per-apparatus `*_Event_Status`: **Included or Excluded = competing that event**, Scratched or blank = not → the athlete's apparatus list |
| `TnT_Export.xlsx` | per-event level and status: Tumbling, Trampoline, Synch_Trampoline, DMT |
| `League_Communications_Export.xlsx` (preferred) or `Club_Emails.xlsx` | club contact emails: League export = Club, Name, Contact, Role ("Club Email" rows are the club's contact emails; **export it with all roles**: every other role with an address is kept as a club contact for the Session details email, §7); Club_Emails = Club, Email (a cell may hold several, `;`-separated). Clubs in the list with no athletes are summarised in one warning. Editable in the app |

- **UCG doesn't use bibs** (Julia 2026-10-18) — they are ignored everywhere. Athlete key = **discipline + full club name + first/last name**; birth date is added only when two athletes in one club and discipline share a name. Discipline exports are matched the same way (club + name, then name alone, birth date as tiebreak).
- `SquadName` in the export is ignored — squads are built here, not in ScoreFlippers.
- Level `NAIGC Open Scoring` is renamed **Infinity** (WAG). Other levels keep their export names
  with short codes (MAG Dev/Int/Adv; WAG Silver XS, Platinum XP, Diamond XD, Level 9 L9, Infinity
  Inf; T&T NF/IF/HF).
- An athlete with no Included apparatus left is not placed (platform `competesAtLevel`).
- Re-import updates in place (upsert by key), never duplicates, and never loses saved orders,
  groups or squads. Athletes missing from a new import are marked removed (not deleted) and drop
  out of groups/squads through the platform's reconcile rules. The import screen shows a summary:
  added, changed, removed, unmatched rows.
- **Name fixes (per meet).** ScoreFlippers exports and the Synchro tool drop the spaces from some names ("MurrayMetzger",
  "StPierre"), and no source has the right spelling, so the host enters each fix once per meet on the Import tab: a first-name or
  last-name fix `{ field, from (as in the export), to (shown as) }`. `from` matches on the compact form (lowercase letters and
  digits), and `to` must keep the same compact form (only spaces, capitals, hyphens, accents change), so matching, ids, A–Z sort keys and
  saved orders never move: a fix is display only, and it applies everywhere a name is shown (club page, squads, competing order,
  synchro pairs, "Needs a session" and problem texts, emails, every PDF, Clubs & Emails). The Import tab suggests fixes for last
  names and first names with an inner capital after a lowercase letter (not Mc, Mac, De, Di, Da, Du, La, Le, Lo, Van, Von, O'),
  with the number of athletes; nothing applies until the host accepts one. Saving republishes the affected clubs' links. Fixes
  survive re-imports (the import compares and stores the export's spelling).
- **Sessions (`src/lib/session-names.ts`).** The export's session is `<session name> - <location>`: the name is anything, the
  location is a gym colour or a venue. It is split at the **last** ` - ` (` – ` and ` — ` too, spaces required), so names may
  hold hyphens ("Xcel Platinum - Day 2 - Green" = name "Xcel Platinum - Day 2", location "Green"). No separator = the whole
  string is the name, the location is empty, and the import warns once per such string. A session is `{ id, name, location,
  number?, discipline, levelCodes }` (`gym` is kept as an alias of `location` in stored documents and link documents).
  - **Back-compat (live data):** when the name is exactly `Session N`, the id stays `s<N>-<location lowercased>` (`s1-orange`),
    `number` is set, and the schedule key stays `"<N>"`. Sessions stored before names existed (`number` + `gym` only) read as
    `Session N` at that gym. Any other name: id `<slug(name)>--<slug(location)>`, schedule key = the name (matched ignoring case).
    The older loose forms ("Session 1-Orange", "Session 1: Orange", "Session 1 Orange") still read as `Session 1` / Orange.
  - **Location order** (`settings/meet.gymOrder`, default Green, Red, Yellow, Orange, Purple) takes any location names; locations
    not in it sort after, A–Z. Sessions sort by location, then name in natural numeric order (Session 2 before Session 10);
    club-facing lists (club page, Clubs & Emails, emails) sort by name, then location (the old number-then-gym order).
  - **Labels:** a session prints as `<name> – <location>`. A location that is a single colour word (Green, Red, Yellow, Orange,
    Purple, Blue, Teal, Pink, White, Black, Gray/Grey, Brown, Gold, Silver) prints as `<Colour> Gym` where the gym line showed
    ("Orange Gym"); a venue prints as written ("Dupont").

## 3. Club page (private link)

- **One unguessable link per club across ALL meets** (Julia 2026-10-19): `/#/c/<token>` (see §7a). It covers **all of the club's sessions** across
  MAG and WAG in each meet; each session shows its own status. **Meet switcher:** the page lists the club's meets (not archived), newest first,
  newest selected by default; a styled `Select` dropdown (like the admin's), each showing the meet's name and deadline. The sessions, statuses,
  levels and autosave below are for the selected meet only; a meet past ITS deadline is read-only (the club can still switch to and edit another). T&T sessions show "Set by UCG" (clubs never order T&T).
- Order model = the platform's competition **groups** (`competition-order.ts`): a level's groups are
  the same athletes on every apparatus; only the order differs per apparatus. Per-apparatus cap
  12 WAG / 15 MAG inside a group.
- **Default order: A–Z by first name** (then last name) until the club changes something.
- **No submit step** — every change autosaves.
- Drag to reorder (dnd-kit; touch + keyboard). **No arrow buttons.** A drop line shows where the
  athlete lands. Athletes can be dragged between groups (and moved with a group menu); an athlete
  new to a group goes first on every other apparatus (platform rule). Moving an athlete between
  groups counts as deciding the split.
- When a level has more athletes than fit one squad (busiest apparatus > cap), the club sees the
  suggested split (`splitEvenly`) and **Keep this split**.
- Orders lock at the selected meet's order deadline (enforced in rules, per meet); the host can still edit afterwards.
- The host can regenerate a club's token (old link stops working; the new one works for all its meets).

### Club status (derived, per session)
- **Needs to decide a split** — a level is over one squad's cap and the club hasn't kept/changed the split.
- **Still A–Z (default)** — nothing differs from the default groups and A–Z orders.
- **Order set** — something differs from the default.
- **Nothing to order** — every apparatus list has at most one athlete (no reminders).
- **Set by UCG** — T&T (no reminders).

## 4. Host — artistic squads (MAG/WAG)

Copied from the platform's `squad-builder.ts` / `ClubGroupSquadBuilder.tsx`: whole club groups
are placed into squads; independents are cards of one.

- **Rotation pattern per session**, picked on the Squads screen from the list for the session's
  discipline. Patterns are data (id, label, squad count, each squad's competing order, optional
  timeline, optional per-squad notes, equipment names); everything downstream (auto-balance, routines
  table, scorecard order and band, rotation sheet) reads the definition. The saved plan keeps the id;
  an id that is unknown for the discipline opens as the discipline's default, with a notice.
  - **Both disciplines:** one flight (WAG 4, MAG 6 squads) or two flights on A/B equipment (WAG 8,
    MAG 12; the only pattern with flights). **New/unsaved sessions default to WAG two flights on A/B
    equipment (8 squads) and MAG one flight (6 squads).** The 2024 "two flights with byes" pattern was
    removed (2026-10-18); a saved plan that used it opens as two flights on A/B equipment with a
    one-time notice.
  - **WAG, "7 squads (2 vaults, 2 beams)"** (from the NE Regionals 2026 sheet): equipment VT-Platform,
    VT-Ground, UB, BB-A, BB-B, FX. Squads A–G compete A VT-P UB BB-B FX; B BYE VT-G UB BB-A FX;
    C UB BB-A FX VT-P; D BB-A FX VT-P UB; E BYE BB-B FX VT-G UB; F FX VT-P UB BB-B; G BYE FX VT-G UB
    BB-A. It also has the 8-slot warm-up/compete timeline (W, C, W/C, BYE, -) and the per-squad notes
    from that sheet (see §6).
  - **MAG, three more:** "2 squads" (A FX PH SR VT PB HB; B PH FX VT SR HB PB), "3 squads" (A FX PH SR
    VT PB HB; B PH SR FX PB HB VT; C SR FX PH HB VT PB) and "3 squads, WAG overlap" (A FX VT PB PH SR HB;
    B VT PB FX SR HB PH; C PB FX VT HB PH SR). Fixed orders, no A/B equipment.
  Squads named A, B, C…
- **Auto-balance, in priority order:**
  1. never over the per-apparatus cap (12 WAG / 15 MAG) when avoidable;
  2. a club's groups stay together — whole club in one squad if it fits; else each level as a
     unit; else per group, and later pieces prefer a squad already holding that club;
  3. squads single-level where possible; **Infinity is never mixed with other levels** (hard rule;
     a manual mix is flagged, not blocked);
  4. athletes on only 1–2 apparatus go where their first apparatus comes earliest (the squad's first
     competing slot on it: its position in the order, or its timeline slot when the pattern has one);
  5. then even out the busiest apparatus.
- Within a squad, groups are listed by level, then club name (independents after clubs).
- **Swap all groups with** another squad (squads keep letter + start apparatus).
- **Routines per rotation** table (rotation × equipment, squad letter, totals, over-cap highlight).
  With a timeline (7 squads) the rows are its 8 slots and a squad counts where it competes (C or
  W/C); a warm-up-only slot adds nothing. The cap is per squad per apparatus (VT-Platform and
  VT-Ground are both Vault).
- Capacity guide: **MAG up to 80 in 6 squads, 160 in 12; WAG up to 85 in 8** (40 in 4 is the
  platform figure *(assumption)*). The other patterns use the same athletes-per-squad *(assumption)*
  (MAG 80/6, WAG 85/8 per squad: 7 squads ≈ 74, MAG 2 ≈ 26, 3 ≈ 40) and say it is an estimate. Warn
  above, never block.
- Dates and times are not entered here any more: see the **Session schedule** (§6). The Squads screen links to it.

## 5. Host — T&T

- Clubs don't order T&T. **3 squads** (A, B, C), usually 10–12 athletes, **max 15**.
  Rotation: A TR→DM→TU, B DM→TU→TR, C TU→TR→DM.
- **Auto-balance:** never over 15; a club's athletes together (a club over 15 splits by level,
  pieces kept close); then levels together by each athlete's **most common level** across
  TR/DM/TU (tie → higher); then even sizes.
- "Mixed levels" flag is per event (any event with more than one level in the squad).
- **Order per squad per event**, set by the admin by drag; default **HF > IF > NF, then club A–Z,
  then first name**. Only athletes entered on that event.
- Athletes entered only in synchro are not in a squad (listed as "Synchro only").
- **Synchro:** separate **flights** of pairs per T&T session, read from the Synchro tool (Refresh
  pairs: new pairs join the end of their level's flight, deleted pairs drop out, order otherwise
  kept). Admin drags order / moves between flights. Default: HF > IF > NF, then club, split evenly
  into two flights.
- **Synchro pair sessions:** people sometimes compete synchro in a different session than their
  other T&T events. A pair's default session is the T&T session both athletes are assigned to. If
  they are in different sessions, or the pair can't be matched, it goes to **"Needs a session"**
  (top of the Synchro flights section) until the host chooses one: no guessing. Every pair has a
  **Move to session** select (any T&T session); the choice is stored and Refresh pairs keeps it.
  Pair athletes are matched by club + name, then by name alone when exactly one T&T athlete has it
  (clubs get renamed after the Synchro tool read the roster; same-name ties are broken by the
  partner's club, then session, else unmatched). A pair is flagged **Check pair** when an athlete
  can't be matched or is on the roster but not entered in synchro. Exports put each pair on its
  session's synchro and rotation sheets and warn about pairs still needing a session.

## 6. Exports (print-ready PDF, black & white)

**Session schedule (Exports screen).** The meet date depends on the session and times repeat by session
number, so there is ONE table with a row per distinct session **name** (date, open stretch, timed warm-ups,
competition) that applies to every location's session with that name (every "Session 1", every "MAG Finals"), artistic and T&T. A session can
carry an optional **override** (empty by default) for any of the four fields; an override wins per
field. The resolved date prints in every sheet's header (the single meet date is only a fallback for a
session with no date); the artistic rotation sheet prints the three times; the T&T rotation sheet title
is weekday + competition (`T&T Session 1 – Purple · Thursday 7:30 AM` (`T&T <name> – <location> · …`)). Stored in `settings/meet.schedule`
(map by schedule key: `"<N>"` for `Session N`, else the session name as typed, matched ignoring case; public-read like the meet name) and `sessions/{id}.scheduleOverride`. Times
saved the older way (Squads screen, T&T competition time) move into the schedule only through the
explicit "Move existing times into the schedule" action.

General: **black and white only** (no colour fills, no solid ink bands), UCG logo + wording (no
NAIGC), full club names. Layout lives in pure `*-pdf-content.ts` modules; jsPDF only draws.
Heavy-bordered boxes = **values entered in ScoreFlippers**, with a key on the page.

Downloads: **this session** (`<name> - <location> - Scorecards.pdf` /
`<name> - <location> - Rotation Sheet.pdf`, e.g. `Session 1 - Green - Scorecards.pdf`, `MAG Finals - Orange - Rotation Sheet.pdf`; characters a file name cannot hold are stripped; zip entries are the same), **all sessions as one PDF** (printing), **all sessions
as separate PDFs** in a zip (web posting). No single-page download. Preview shows every page of
the session, scrollable, with a sticky jump bar.

Collation for all sessions: **scorecards by location** (the meet's location order) then session name (natural order);
**rotation sheets by session name** (natural order; every location's Session 1, then Session 2…) then location order.

### Artistic scorecards (landscape, one page per squad per apparatus)
- Scratch? is the first column (Julia 2026-10-28). Levels follow the competitive order: WAG Xcel Silver, Gold, Platinum, Diamond, Sapphire, (Level N), UCG Infinity; MAG Developmental, Intermediate, Advanced (same on rotation sheets).
- Every scorecard and synchro sheet carries a QR code linking to that exact sheet: `https://scorecards.unitedclubgymnastics.org/#/s/<meetId>/<sessionId>/<event>/<squad>/<page>` (for the scorecard photo app).
- **Sheet lists (Julia 2026-10-28):** whenever the Exports screen builds the sheets it saves each session's list of QR sheets to `meets/{meetId}/sheetLists/{sessionId}` (only when it changed): session name, location, discipline, and each sheet's event, squad, page and page count, plus its `<event>/<squad>/<page>` key (URL-encoded as in the link). Public `get` (no `list`), admin write. The photo app reads it to name the scanned sheet, its Storage rules accept a photo only for a listed key, and admins see which sheets have no photo. No athlete data.
- Page numbers go by apparatus then squad letter, not print position: MAG Floor A = page 1, Floor B = 2 … Pommel Horse A = 7; WAG Vault A = 1 … Bars A = 9 (Julia 2026-10-20). The print order is unchanged.
- Pages per apparatus in Olympic order; within an apparatus, squads **in the order they compete on
  it** (one flight MAG floor: A, F, E, D, C, B; WAG 7 squads vault: A, B, F, G, D, E, C, by
  timeline slot, VT-Platform and VT-Ground pages mixed in that order).
- Header: meet + date, UCG logo, location (`Orange Gym` / `Dupont`), session (`<name> – <location>`); band with squad letter, apparatus, rotation and the
  equipment name when the pattern names it (`VT-A`, `VT-Platform`, `BB-B`).
- Columns: Level, Athlete, Club, **SV**, ND, J1 Score *(incl. ND)*, J2 Score *(incl. ND)*,
  **Final Score**, Scratch?. Heavy = SV, Final Score.
- **Infinity** columns: **SV** *(10 + D-score)*, E-score *(incl. ND)*, ND, **Final Score**, Scratch?
- Names in competing order: each club group's order for that apparatus, groups in squad order.
- **Always exactly 15 rows** (athletes, then blanks).
- Heavy double rule where the level changes (never in Infinity).

### Artistic rotation sheet (portrait, one page per session)
- Title `<meet> – <name> – <location>` (`… – Session 1 – Orange`); subtitle `MAG – Orange Gym – Dev, Int, Adv` (`MAG – Dupont – …` for a venue); schedule;
  session athlete count. (No "Session Rotation Report" line.)
- Per squad: header row `Squad A` (no "(MAG)") + apparatus in rotation order (A-B equipment
  as the pattern says), grey band + heavy frame; rows `Level – Club` (+ `· Group B`; level code first, Julia 2026-10-19) with routine
  counts; **light dashed rule** between levels; clear space between squads.
- Patterns with BYEs (WAG 7 squads): a leading **BYE** column (squads without one start a column
  later), equipment printed by name (`VT-Platform`, `VT-Ground`, `BB-A`, `BB-B`), the pattern's
  **per-squad notes** in a column to the right of each squad (exact wording from the NE sheet), and the
  **8-slot timeline** (squad letter × slot 1–8, cells `(W) VT-P`, `(C) VT-P`, `(W/C) UB`, `BYE`, `-`)
  under the last squad. Black and white; competing cells in bold. Patterns without these print as before.

### T&T scorecards (landscape, 10 rows a page)
- Per event (TR, DM, TU), squads in arrival order (TR: A, C, B); pages `page n of m`.
- Trampoline: High Flyers get two lines in E1/E2/HD/SJ/ND (two routines; one score entered), Final stays one box; blank rows get two lines when the squad has a High Flyer (Julia 2026-10-23).
- Columns: Scratch?, Name/Club, Level, then TR **E1 E2 HD SJ ND** Final; DM/TU **E1 E2 E3 SJ ND**
  Final with **two rows per athlete** (one per pass). Heavy = E-scores, HD, SJ, ND (not Final).
- **5 blank rows** at the end of each squad list, kept together on its last page with ≥1 athlete
  above them.
- Synchro sheet (portrait, 7 pairs a page, by flight): Pair/Club, Level; row 1 **A1-E1 A1-E2
  A1-HD SJ ND**; row 2 **A2-E1 A2-E2 A2-HD Sync** Final. Heavy = all but Final.
- Heavy rule where the level changes.

### T&T rotation sheet (portrait)
- `T&T Session 1 – Purple · Thursday 7:30 AM`; per squad `Squad A: Trampoline > Double Mini >
  Tumbling`, rows Athlete | Club | Squad | TR DM TU SY levels; then Synchro only; then flights.

### Public sheets page (Julia 2026-10-30)

- **Publish sheets** (on Exports, and the Publish sheets step of Session reminders, §7; one shared card) writes one document per session, `meets/{id}/publicSheets/{sessionId}`: the session's export input exactly as built there (`src/lib/public-sheets.ts`), stamped with the time, with athlete ids replaced by opaque ones (an id can carry a birth date). It is refused if anything in it looks like an email address or a `yyyy-mm-dd` date. Published sessions that no longer exist are deleted, and it reads the squads and orders again first. **Publish sheets again** after squads, orders or the schedule change; it waits while the meet name or schedule has unsaved edits. **Unpublish** (asks first) deletes them all. When published, each session has **Open sheets page** and **Copy link**.
- **The page:** `#/sheets/<meetId>/<sessionId>?doc=rotation|scorecards`, no sign-in. It shows the meet name, the session, its date and times, when it was last published, a Rotation sheet / Scorecards switch, the same paper previews as Exports, and **Download PDF** (the same file as "Download this session"). A session that is not published says "These sheets aren't published yet". The Session details email (§7) links here.
- **Who sees what:** anyone with the link sees that session's names, full club names, levels, squads and order (Julia's choice over a per-club view). Rules: `get` only, no `list`; admins write.

## 7. Clubs & email (admin)

The **Clubs & email** tab works on the selected meet (§7a).

- **Order deadline:** date + time in Pacific, saved to `meets/{id}/settings/meet.orderDeadline` as a Timestamp (it can be removed: no deadline).
- **Clubs table**, one row per club: full name; per session the levels with athlete counts and the status the club sees (§3) **in the selected meet** (status and reminders stay per meet); last change (latest save of the club's orders in this meet); contact emails (editable inline, saved to `meets/{id}/clubs/{clubId}.emails`); the club's one private link (the same for every meet, and the one the email `{link}` uses) with **Copy** and **Regenerate link**. Above the table: **Start orders from another meet** (§7b). Filters: by status (or "No email") and a text search (club name or email).
- **Regenerate link** asks first, then: copies the club's saved orders **for every meet** (archived ones too) to the new token, writes `clubLinks/{new}` as a copy of the old link document (all the club's meets) with this meet refreshed, points the club at the new token (`clubTokens/{clubId}`), and only then deletes `clubLinks/{old}`. A failure before the last step leaves the old link working and nothing lost.
- **Two reminder lists** (pure, `src/lib/reminders.ts`): **Still A–Z** = clubs with at least one MAG/WAG session still default and no split pending; the email lists only those sessions. **Needs to decide a split** = clubs with a level over one squad's cap they haven't kept or changed; they get only the split email, naming the levels that are too big (and are not on the A–Z list). Clubs with no contact email are listed apart ("No email — add one above") and are never sent to. T&T, "Nothing to order" and "Order set" get no reminder.
- **Templates:** editable subject and body for each reminder, saved to `meets/{id}/emailSettings/main`, with `{club}`, `{sessions}`, `{levels}`, `{deadline}`, `{link}`, `{meet}`. Defaults are the prototype's wording (plain, friendly, A–Z is fine if they do nothing, keep the link private). Body markup: blank line = paragraph, `- ` bullets, `**bold**`, bare links. Per-club preview shows From, To (test alias plus the real address struck through) and Subject, the HTML body and the plain-text alternative. Sent messages are multipart/alternative.
- **Test mode is the default and the only mode until Julia approves real sends:** every recipient is rewritten to `jzsharpe+<club id>@gmail.com` (or `nssharpe+…`, the admin's choice). There is **no code path that sends to a club's real address** in this version; the "Send to real club addresses" control is disabled ("Needs Julia's go-ahead for each send"). Real sending is a separate switch that ships via PR + review, and each real send needs Julia's go-ahead.
- **Session reminders** (Julia 2026-10-30; its own pill on Clubs & Emails since 2026-10-31, laid out like the UCG platform's page): an intro line, then four steps: **Draft email** (the email text, Copy text from, a note saying whether this is the meet's saved text or the UCG default, placeholders, Save; **Preview** flips the card to the rendered email and **View draft** flips back), **Publish sheets**, **Send** (Who gets it: coach roles, session, people; then Send) and **Send log** (Session details rows only; the club reminders' log leaves them out). "Preview" on a person in Send opens their email in Draft email's preview. The email is the platform's session reminder email (copied, `src/lib/email/`), sent **per session** to people, not clubs (`src/lib/session-details.ts`):
  - **Athletes:** each competing athlete in the session with an `Athlete_Email` gets one email. **Coaches:** the club contacts whose role the admin ticks as a coach. The **Licensed Coaches** export says who counts (Julia 2026-10-31): its Approved coaches become contacts with role `Licensed Coach` at the club in its Details column (blank Details: the club League Communications lists the address for; clubs not at the meet are skipped). Until a choice is saved to `emailSettings/main.coachRoles`, only `Licensed Coach` is ticked when that export was imported, else roles with "coach" in the name. They get one email per address per session, listing their club's athletes in it by name. **Independents** get the athlete email only. An address that is also an athlete in the session gets only the coach email, without their own name. People and clubs with no address are listed ("No address").
  - **The email:** the platform's fields, placeholders and look (`{first_name} {event} {session} {date} {stretch} {warmup} {start}`; there is no end time here). The date and times come from the Exports schedule (§6). The footnote default says the links show the latest **published** sheets. **One text per discipline** (Julia 2026-11-01: WAG, MAG and T&T have different instructions): a WAG / MAG / T&T switch picks which text is edited (• marks unsaved changes), each session's email uses its discipline's text, and picking a session (or Preview) switches to its discipline. Saved to `emailSettings/main.sessionTemplates.<WAG|MAG|TNT>`; a discipline with none saved starts from the meet's older single `sessionTemplate`, else the default. **Copy text from** the UCG default, this meet's other disciplines, or another meet's text for the same discipline. The preview picks a session, Athlete or Coach, and a real person (a sample when nobody has an address yet).
  - **Links:** Rotation Sheet and Scorecards open the public sheets page, `#/sheets/<meetId>/<sessionId>?doc=rotation|scorecards`.
  - **Sending:** the same Gmail sender, test aliases (`jzsharpe+<session>-<person>@gmail.com`) and log (`template: 'session'`, `sessionId`, `recipientKey`); **Skip people already sent this session's email** is on by default. Send now only: no scheduled sends.
  - **Coaches from Lineups, athletes through iContact** (Julia 2026-10-31: every session can then be scheduled for one day without Gmail's ~2,000-a-day limit). Who gets it lists only the coaches unless **Also send the athlete emails from here** is ticked. **Athletes for iContact** (Send step, `src/lib/icontact-export.ts`) downloads `<meet> - athletes for iContact.zip` with **one list and one email per discipline** (Julia 2026-11-01, replacing one for the whole meet: the disciplines have different instructions): `<meet> - WAG contacts.csv`, `<meet> - WAG email.html`, the same for MAG and `TandT`, and `How to use.txt`. One row per address in each list. An athlete is in at most one session per discipline, so each list carries that discipline's fields, **last year's iContact custom fields** reused every year (last year's people aren't emailed again): `wagsession` (e.g. `Session 3 - Orange (WAG)`), `wagtimes` (new 2026-11-01: the date and the open stretch time only, when athletes arrive, e.g. `Friday, April 9, 2027 · Open stretch 7:30 AM`), `wagrotation` and `wagscorecard` (its sheets page, `?doc=rotation|scorecards`); `mag…` and `tnt…` likewise. Fields of different disciplines don't overlap, so an athlete on two lists keeps both and gets both emails. Each email is the Lineups athlete email from that discipline's saved text with the tags in it (`[wagsession]` in the heading and `{session}`, `[wagtimes]` in the date box, the two links `[wagrotation]`/`[wagscorecard]`, `[fname]` in the greeting, confirmed by Julia, editable); the subject says the discipline (`{session}` reads "WAG Session"). The people are the same as Who gets it: an athlete who is also a coach in a session is left out of that session; two people sharing an address become one contact ("Ava & Mia"). If they are in two sessions of one discipline the contact gets the first, and How to use.txt lists the address. Download waits until every discipline's text is saved. Nothing is sent or stored; the zip holds real addresses, so it stays on the admin's computer.
- **Sending:** "Connect Gmail" (`connectGmail()`), then the selected list goes out one message at a time (about 400 ms apart) from the admin's Gmail as `info@unitedclubgymnastics.org`, with a progress bar and a result per club; an expired connection (401) stops the run. Each success is logged to `meets/{id}/emailLog` (template, club, test alias, subject, time, admin email, `mode: 'test'`); a log table is shown, and **Skip clubs already sent this reminder today** (Pacific day) is on by default. Never uses the platform's Resend account.

## 7a. Meets (several meets, one app)

Julia runs this for more than one meet (Nationals, NE Regionals, …) without losing one meet's imports
and work when she switches to another.

- **Everything meet-specific lives under `meets/{meetId}/…`**: settings, athletes, clubs (with tokens),
  sessions, squads, synchro choices, email log and templates. Switching meets never touches another
  meet's data, and nothing is shared between meets.
- **Admin header:** a meet dropdown (newest first; the current meet is remembered per browser in
  `localStorage`, with a safe fallback to the newest), **New meet** (name → `meets/{slug}-{4 random
  chars}` plus default settings), **Rename**, **Archive** (hides it from the list, never deletes).
  With no meets the admin sees "Create your first meet". Import, Squads, T&T, Exports (and Clubs &
  email later) all work on the selected meet. Archived meets can only be un-hidden in the Firebase
  console (`archived: false` on `meets/{id}`); there is no UI for it yet.
- **Club links stay top-level and are shared by all meets** (`clubTokens/{clubId}`, `clubLinks/{token}`, `clubOrders/{token}/meets/{meetId}/levels/{levelKey}`): the
  club page has only a token. A club has **one token across meets**; the link document lists every meet the club is in (`meets` map, §8), and the page
  reads each meet's public settings (name, order deadline) from `meets/{meetId}/settings/meet`. Publishing a meet's links (Import, name fixes) merges just
  that meet's entry, never the others. **Archiving a meet removes its entry** from every club's link (so the switcher drops it and the rules refuse writes to it); the clubs' saved orders are kept.
  A link in the old per-meet shape (a `meetId`, no `meets`) shows "This link isn't valid" (see §7c to upgrade).
- **Rules:** everything under `meets/**` is admin-only except `meets/{meetId}/settings/meet`, which is
  public read (name, dates, deadline are public facts) and admin write. A token holder may write
  `clubOrders/{token}/meets/{meetId}/levels/{levelKey}` only if the link exists, `meetId` is in the link's `meets`, `levelKey` is in THAT meet's `levelKeys`,
  that meet's own deadline (`meets/{meetId}/settings/meet.orderDeadline`) has not passed, and the data is the order shape with `updatedAt == request.time`: a club in
  meet X is locked by X's deadline, never Y's. A meet with no settings document cannot be written. The old path `clubOrders/{token}/levels/{levelKey}` stays
  readable (with a link) but only admins write it. `clubTokens` is admin-only.
- **Old data:** the top-level test import from 2026 (`athletes`, `clubs`, `sessions`, `squads`,
  `settings`, …) is **not migrated** and is no longer readable by the app or the public. Julia creates a
  meet and re-imports once. Nothing deletes the old documents; they can be removed in the console.

## 7b. Start orders from another meet (admin)

Finals clubs should not have to re-order everyone (Julia 2026-10-19). On the **Clubs & Emails > Clubs** pill, **Start orders from another meet** copies each club's saved orders
from a source meet (Prelims) into the selected meet (Finals). It lives there, not in the meet menu, because it is about the clubs' orders and its counts sit beside the statuses.

- **Matching:** per club, a target level is matched to a source level by **level code within the discipline** (WAG XP to WAG XP; MAG Dev is not WAG Dev). If a club has the same code in two sessions, the
  source level with the most athletes in common wins. Athlete ids are the same in every meet (`<DISC>_<club slug>_<name slug>`).
- **What is copied:** the source level's groups and per-apparatus order, kept for the athletes present in the target (empty groups dropped). Nobody should be new in Finals (you must compete in Prelims);
  if someone is, they go to the **end** (last group, every apparatus), A–Z, and the screen lists them. A club/level whose source order is missing or still A–Z stays default.
- **Cap:** if the source groups fit the cap in the target they are kept; otherwise the groups are re-split (`splitEvenly`, source order kept). New arrivals that do not fit the last group start a new last group.
  `splitDecided` stays as the source had it (so a copy can still land on "Needs to decide a split").
- **Status:** copied orders are **Order set** (no Still A–Z reminder). Only clubs left at A–Z in the source, or with no source order, stay on the reminder list. A copy that comes out identical to A–Z is not written.
- **Never overwrites** an order the club already saved in the target (it differs from A–Z, or the club kept the split) unless **Replace orders already set in this meet** is ticked.
- **Confirm screen:** source picker, counts (clubs, levels, athletes, already-set skipped or replaced, levels with nothing to copy, re-splits), the source and target levels that could not be matched, and the newcomers; then Copy and a result.
  Running it again copies nothing new (the copied levels count as set).

## 7c. Upgrade club links (admin, one time)

Before one link per club, each club had a link per meet (`clubLinks/{token}` with a `meetId`; orders at `clubOrders/{token}/levels/*`). **Upgrade club links** (button next to the meet menu, shown only while old-shape links exist):
per club, keep the token already in `clubTokens`, else the token of the club's newest meet; copy every meet's saved orders from the old tokens to `clubOrders/{token}/meets/{meetId}/levels/*` (never over one already there);
write the combined link document (whole, so the old fields go); delete the other old per-meet link documents (old links stop working). Preview counts first; idempotent (a re-run after a failure picks up where it stopped);
nothing else is deleted (the old order documents stay). Links for a meet that no longer exists are left alone and reported.

## 8. Data model (Firestore)

Firestore has no nested arrays, so `string[][]` is stored as `{ ids: string[] }[]`.

| Path | Who | Contents |
|---|---|---|
| `meets/{meetId}` | admin | `{ name, createdAt, archived? }` |
| `meets/{meetId}/settings/meet` | admin write, **public read** | meet name/date (fallback), order deadline, gym order, capacity settings, `schedule` (date and times by schedule key: session number or name) |
| `meets/{meetId}/sessions/{id}` | admin | name, location, gym (= location), number (only `Session N`), discipline, levels, `scheduleOverride` (optional date/times) |
| `meets/{meetId}/athletes/{id}` | admin | names, club id + full name, level, session, apparatus / T&T levels, `email` (when the export has one), removed flag (id `<DISC>_<club>_<first-last>`; see notes) |
| `meets/{meetId}/clubs/{clubId}` | admin | full name, contact emails, `contacts: [{ name, email, role }]` (League Communications other roles, and Licensed Coaches as `Licensed Coach`) (the token is NOT here any more: see `clubTokens`) |
| `meets/{meetId}/squads/{sessionId}` | admin | artistic plan (squad → card keys) or T&T squads + per-event orders + synchro flights |
| `meets/{meetId}/synchroSessions/main` | admin | `{ assignments: { <pairId>: <sessionId> } }`: the host's session choice per synchro pair |
| `meets/{meetId}/sheetLists/{sessionId}` | admin write, **public get** (no list) | `{ name, location, discipline, sheets: [{ event, squad, page, pages }], keys: ['<event>/<squad>/<page>'] }`: the session's QR sheets for the scorecard photo app (§6) |
| `meets/{meetId}/publicSheets/{sessionId}` | admin write, **public get** (no list) | `{ v: 1, title, input (the session's export input as JSON), publishedAt }`: the public sheets page (§6) |
| `meets/{meetId}/nameFixes/main` | admin (catch-all; not in the public settings) | `{ fixes: [{ field: 'first'\|'last', from, to }], updatedAt }`: display-only name fixes (spec §2) |
| `meets/{meetId}/emailLog/{id}` | admin | one row per message sent: `{ template: 'az'\|'split'\|'session', clubId, club, to (the test alias), subject, at, by (admin email), mode: 'test', sessionId?, recipientKey? }` |
| `meets/{meetId}/emailSettings/main` | admin | `{ templates: { az: { subject, body }, split: { subject, body } }, sessionTemplates?: { WAG?, MAG?, TNT? }, sessionTemplate? (older, single), coachRoles? }` |
| `clubTokens/{clubId}` | admin only | `{ token }`: the club's ONE private-link token across all meets (`clubId` = slug of the full club name). Created on first publish |
| `clubLinks/{token}` | public **get** only (no list) | `{ clubId, clubName, meets: { <meetId>: { meetName, createdAt, archived?, sessions: [...roster per session: names, levels, apparatus; no emails/DOB], levelKeys: [...] } } }`. Publishing merges one meet's entry; archiving removes it |
| `clubOrders/{token}/meets/{meetId}/levels/{sessionId__level}` | club with token (until that meet's deadline, only for meets and level keys in its link), admin | groups, per-apparatus sections, splitDecided, updatedAt |
| `clubOrders/{token}/levels/{levelKey}` | read with a link; **admin write only** | the old per-meet-token path, kept readable so "Upgrade club links" can move it |
| `admins/{email}` | console only | extra admins |

Token = 128-bit random (base64url). Knowing it is the only club credential.

## 9. Reuse

Copied (not linked) from ucg-platform, each with a provenance header, listed in
`docs/provenance.md`: `src/lib/competition-order.ts`, `src/components/CompetitionOrderCard.tsx`,
`src/lib/squad-builder.ts`, `src/components/ClubGroupSquadBuilder.tsx`, the T&T builder pieces,
`APPARATUS` from `src/lib/types.ts`, brand tokens from `src/index.css`, `Field`/`Modal`/`Badge`/
`Tabs` from `src/components/ui.tsx`, and their tests. Licensed brand fonts are loaded from the
platform's public `brand` bucket, never committed.

## 9a. Session assignments from ScoreFlippers (Julia 2026-12-12)

**Why:** non-compete. The UCG platform keeps session assignment from its own registrations only; assigning sessions from
ScoreFlippers exports moves here. The engine, adapter, rules and screens are the platform's (ucg-platform@e62f98a5, spec
`docs/specs/2026-11-01-nationals-session-assignments.md` there, rules in its `docs/decisions.md` rows dated 2026-11-01 and
later). That spec is the reference for behaviour; this section lists only what differs.

- **Copied, not ported:** the pure engine (`supabase/functions/_shared/session-assignments/*` and `src/lib/session-assignments/*`
  on the platform, minus the platform adapter, platform read, publish-run/stored-plan server code and late placement) goes to
  `src/lib/session-assignments/` with the provenance header and `docs/provenance.md` rows, with their tests and the
  anonymised fixture. Platform-only fields (`account`, `combos`, `host`, `source: 'platform'`) are dropped or left unused.
- **Where:** a new admin tab **Session assignments**, on the selected meet (§7a). Sub-tabs as on the platform: Data, Sessions
  & gyms, Assignments, Synchro, Gym load, Review & export.
- **Data:** the five ScoreFlippers exports (athletes, survey, club emails, independents, independent emails) plus synchro, the
  import report, and the level-code / question mapping. Re-upload carries hand edits over by line identity (platform rule).
  No "Read from platform" card.
- **Sessions & gyms (new here):** the platform reads sessions from the event; here the admin enters them. Sessions table: add /
  remove / reorder; per session Day (Thursday / Friday), start time, open stretch time (optional), and per-gym start / stretch
  overrides. Starts from the 2027 defaults (`defaultSettings()`). Gyms, level groups, arrival table, caps and reserved
  capacity are the platform's Sessions & gyms card unchanged.
- **Storage:** two Firestore docs under `meets/{meetId}/sessionAssignments/` (admin-only by the catch-all rule; no rules change):
  `input` holds the upload (`input`, `prior`, JSON strings) and `main` holds
  `{ v: 1, settings, levelMap, questionMap, plan, synchroPicks, status: 'draft'|'published', publishedAt?, publishedBy?,
  publishedSnapshot?, publishedChangedKeys?, updatedAt, updatedBy }`. A save that changes the upload writes both docs in the one transaction that checks `main.updatedAt`; other saves write `main` only. Sizes on the full 2026 fixture with a published snapshot: `input` about 446 KB, `main` about 140 KB (the snapshot 104 KB), against Firestore's 1 MiB; a save is refused with an error above about 900 KB for either doc. Nested arrays are stored JSON-encoded where Firestore can't hold them. Autosave
  (debounced) with the "Saved" indicator; a save whose `updatedAt` is stale reloads and says who saved. The input holds names
  and contact emails: it never goes into a club link, a public sheet, or git.
- **Review & export:** blockers, missed-day list with contact emails, comparison with a prior year's file, per-contact email
  preview, the assignments download (.xlsx, the hand-off typed into ScoreFlippers; "DRAFT" in the name until published).
- **Publish = iContact export (Julia 2026-12-12), nothing is sent from here.** Publish checks the same preconditions as the
  platform, stores `status: 'published'` and the snapshot, then downloads `<meet> - session assignments for iContact.zip`:
  - `contacts.csv`: one row per contact address (club emails, independent emails): Email, Club, and a custom field
    `saassignments` holding that contact's lines as text (levels → session, day, start, gym, in the platform's email order);
  - `email.html`: the platform's assignment email body with `[saassignments]` and `[fname]`-style tags in place;
  - `How to use.txt`: list name, field names, steps.
  After a change, Publish again exports **only the contacts whose lines changed** (`changed-contacts.csv`, subject
  "updated"), as the platform re-emails only changed contacts. The zip holds real addresses: it stays on the admin's computer.

## 10. Out of scope (v1)

Scoring, results, check-in, any export back into ScoreFlippers (none exists). Data is reset per meet.
