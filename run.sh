#!/bin/zsh
# Counseling scheduler poller. Runs one LIVE pass and appends to run.log.
# Used by cron. For a dry run, call:  composio run -f scheduler.ts   (without LIVE=1)
cd "$(dirname "$0")"
export LIVE=1
echo "===== $(date) =====" >> run.log
"$HOME/.composio/composio" run -f "$(dirname "$0")/scheduler.ts" >> run.log 2>&1
