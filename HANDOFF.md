# HANDOFF — Sunstone Counseling Scheduler

> If you are Claude Code reading this: this file is your runbook. Follow
> "Setup steps for Claude" below to get this system running on the current
> machine. Ask the human only for the things marked **[needs human]**.

---

## What this system does

Automatically schedules student counseling calls.

- A Google Sheet ("student dump") holds students: name, email, region, two
  preferred 1-hour slots, and a Status.
- A second Google Sheet ("panel") maps each region to a panelist (name, email).
- A poller runs every 2 minutes. For each `Pending` student it books a 30-min
  Google Calendar call with the right panelist, or emails the student to re-pick.

It is intentionally built around **one** connected Google account (via Composio).
That account is the **constant**: it is the organizer of every meeting and the
account whose login lets us read everyone's free/busy and send invites/emails.
Other panelists never log in — they just receive calendar invites.

## Architecture

- **Composio CLI** holds all auth. The script calls Composio tools
  (`GOOGLESHEETS_*`, `GOOGLECALENDAR_*`, `GMAIL_SEND_EMAIL`). No secrets in code.
- **scheduler.ts** — all the logic. Config block at the top.
- **run.sh** — cron wrapper, runs live (`LIVE=1`), logs to `run.log`.
- **setup.sh** — installs Composio, logs in, links Google toolkits, adds cron.
- **cron** — `*/2 * * * * run.sh`.

## The booking logic (already implemented in scheduler.ts)

For each student row that is not already `Done` / `Reslot requested`:

1. `region -> panelist` via the panel sheet (first panelist listed for that region).
2. Attendees = student + panelist + the constant account (`CONSTANT`). Deduped, so
   if the region panelist *is* the constant account, it's just student + constant.
3. Each declared **1-hour slot is split into two 30-min halves** (`:00` and `:30`),
   giving up to 4 candidate windows across the two slots, tried in order.
4. A window is bookable only if ALL of:
   - it is **not in the past** (compared to now in IST),
   - it is **within working hours** (hard limit, see below),
   - **everyone is free** (Google free/busy for constant + panelist).
5. First bookable window -> create the event (invites sent), set `Status = Done`.
6. If no window works -> email the student, set `Status = Reslot requested`.

### Working hours (hard limit)
- Mon–Fri 11:00–19:00, Sat 12:00–17:00, Sun closed. (`HOURS` map in scheduler.ts.)

### Student sheet columns (0-based index in code via `COL`)
`Booking ID(0) | Created At(1) | Name(2) | Region(3) | Email(4) | Phone(5) | Slot 1 Date(6) | Slot 1 Time(7) | Slot 2 Date(8) | Slot 2 Time(9) | Status(10=col K)`
Dates are `YYYY-MM-DD`, times are 24h `HH:MM` (the slot start; means a 1-hour window).

### Panel sheet columns
`Name(A) | Region(B) | Email(C)` (extra columns ignored).

## Setup steps for Claude (do these in order)

1. **Install Composio** if `~/.composio/composio` is missing:
   `curl -fsSL https://composio.dev/install | bash`
2. **Log in** — **[needs human]**: run `~/.composio/composio login`, show the
   printed URL to the human to open & approve, then run
   `~/.composio/composio login --poll` to finish.
3. **Link toolkits**: `~/.composio/composio link googlesheets`,
   `... link googlecalendar`, `... link gmail`.
4. **Set the sheet IDs** in `scheduler.ts`: replace `PUT_STUDENT_SHEET_ID_HERE`
   and `PUT_PANEL_SHEET_ID_HERE`. **[needs human]** to provide the two sheet URLs/IDs
   if not already filled. Also confirm `CONSTANT` is the right organizer email.
5. **Dry-run test** (no changes): `~/.composio/composio run -f scheduler.ts`.
   Confirm the output looks sane ("would BOOK..." / "would EMAIL...").
6. **Install cron**: make `run.sh` executable and add
   `*/2 * * * * <abs path>/run.sh` to crontab (don't duplicate the line).
7. Tell the human it's live, and how to watch: `tail -f run.log`.

`setup.sh` automates 1, 2, 3, 6. Steps 4 and 5 still need the sheet IDs + a check.

## Things to verify / known caveats

- **DRY vs LIVE**: scheduler.ts is DRY by default; it only books for real when
  `LIVE=1` is set (run.sh sets it). Always dry-run first after any change.
- **Free/busy lag**: newly created events can take ~1 min to show in free/busy.
  Double-booking the *same student* is prevented by the `Status` column, not
  free/busy. Don't rely on free/busy for idempotency.
- **Machine must be on**: cron only runs while the host is awake. For a team,
  put this on an always-on box.
- **Saturday hours** were specified as "12:00" — implemented as **noon**. Confirm.
- **Region names must match** between the two sheets (e.g. "North 1" vs "North").
  Unmatched region -> student is skipped with a "NO panelist" note in the output.

## Current state at handoff
- Logic, working-hours limit, 1-hour→two-halves split, past guard, email-on-none,
  and Status write-back are all implemented and were tested end-to-end on test sheets.
- Sheet IDs in `scheduler.ts` are placeholders — set them to the real sheets.
