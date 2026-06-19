# Sunstone Counseling Scheduler

Auto-books counseling calls. Reads a Google Sheet of students, maps each student
to a panelist by region, checks calendars, and books a 30-minute call — or emails
the student to pick a new slot. Runs on a 2-minute timer.

All authentication lives in **Composio** (one connected Google account). There are
**no API keys or secrets in this repo**.

---

## Quick start (clone & run on any machine)

```bash
git clone <this-repo-url>
cd composio-counseling-scheduler
./setup.sh          # installs Composio, logs you in, links Google, adds the cron
```

Then open `scheduler.ts` and set the two sheet IDs at the top:

```ts
const STUDENTS = "PUT_STUDENT_SHEET_ID_HERE";
const PANEL    = "PUT_PANEL_SHEET_ID_HERE";
```

Test it (dry run — changes nothing):

```bash
~/.composio/composio run -f scheduler.ts
```

The cron then runs it live every 2 minutes. Watch progress:

```bash
tail -f run.log
```

> Or just open `HANDOFF.md` in Claude Code and say "read HANDOFF.md and set this up" —
> it will do the steps for you.

---

## How it works

1. **Marketing's only job:** add a student row in the sheet with `Status = Pending`.
2. Every 2 min the poller picks up `Pending` rows and, per student:
   - `region -> panelist` (from the panel sheet)
   - meeting = student + panelist + the constant organizer account
   - tries each declared **1-hour slot split into two 30-min halves** (`:00`, `:30`)
   - books the first half that is **in working hours, not in the past, and free** for everyone
   - writes `Status = Done`
3. If no half works in either slot -> emails the student and sets `Status = Reslot requested`.

### Working hours (hard limit)
- Mon–Fri: 11:00–19:00
- Sat: 12:00–17:00
- Sun: closed

### Sheet columns (student sheet)
`Booking ID | Created At | Name | Region | Email | Phone | Slot 1 Date | Slot 1 Time | Slot 2 Date | Slot 2 Time | Status`
(Status is column **K**.)

### Status values
- `Pending` — will be processed
- `Done` — booked, invite sent
- `Reslot requested` — no slot worked, student emailed

---

## Files
- `scheduler.ts` — the logic (edit the CONFIG block at the top)
- `run.sh` — wrapper the cron calls (runs live, logs to `run.log`)
- `setup.sh` — one-time installer (Composio + login + link + cron)
- `HANDOFF.md` — full context for a new owner / for Claude to set it up
- `run.log` — runtime log (git-ignored)

## Caveats
- Polling runs only while the machine is on. For a team, use an always-on host.
- Google free/busy can lag ~1 min for brand-new events; the `Status` column (not
  free/busy) is what prevents double-booking the same student.
