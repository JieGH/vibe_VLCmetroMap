#!/bin/sh
# Speed gate (#370). `npm install` copies this file to the pre-push hook (scripts/install_pre_push.sh). Git passes its lines on stdin.
# A tree without the gate (an older branch, another worktree), or an app that does not find node (a Git client), cannot check, so it may push anywhere but to main.
top=$(git rev-parse --show-toplevel 2>/dev/null) # empty inside .git: no gate there either
if [ ! -f "$top/scripts/pre_push_gate.mjs" ] || ! command -v node >/dev/null; then
  grep -q ' refs/heads/main ' || exit 0
  echo "Push to main refused: the speed gate cannot run here (no scripts/pre_push_gate.mjs in this folder, or no node). Push from a terminal in a checkout that has it." >&2
  exit 1
fi
exec node "$top/scripts/pre_push_gate.mjs"
