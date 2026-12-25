#!/bin/sh
# Speed gate (#370). `npm install` copies this file to the pre-push hook (scripts/install_pre_push.sh). Git passes its lines on stdin.
# A tree without the gate (an older branch, another worktree) cannot check, so it may push anywhere but to main.
top=$(git rev-parse --show-toplevel 2>/dev/null) # empty inside .git: no gate there either
if [ ! -f "$top/scripts/pre_push_gate.mjs" ]; then
  grep -q ' refs/heads/main ' || exit 0
  echo "Push to main refused: this folder has no speed gate (scripts/pre_push_gate.mjs). Push from a checkout that has it." >&2
  exit 1
fi
exec node "$top/scripts/pre_push_gate.mjs"
