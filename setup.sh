#!/bin/zsh
# One-time setup on a new machine. Run:  ./setup.sh
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
COMPOSIO="$HOME/.composio/composio"

echo "==> 1/4 Installing Composio CLI (if missing)"
if [ ! -x "$COMPOSIO" ]; then
  curl -fsSL https://composio.dev/install | bash
fi

echo "==> 2/4 Logging in to Composio"
echo "    A login URL will print. Open it in your browser, approve, then login finishes."
"$COMPOSIO" login || true
"$COMPOSIO" login --poll

echo "==> 3/4 Linking Google toolkits"
"$COMPOSIO" link googlesheets
"$COMPOSIO" link googlecalendar
"$COMPOSIO" link gmail

echo "==> 4/4 Installing cron (every 2 minutes)"
chmod +x "$DIR/run.sh"
CRON_LINE="*/2 * * * * $DIR/run.sh"
( crontab -l 2>/dev/null | grep -v "$DIR/run.sh" ; echo "$CRON_LINE" ) | crontab -

echo ""
echo "DONE. Edit scheduler.ts and set STUDENTS / PANEL sheet IDs before it does anything useful."
echo "Test with:   $COMPOSIO run -f $DIR/scheduler.ts     (dry run, no changes)"
echo "Logs:        tail -f $DIR/run.log"
