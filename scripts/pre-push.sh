#!/bin/sh
# Speed gate (#370). `npm install` copies this file to the pre-push hook (scripts/install_pre_push.sh). Git passes its lines on stdin.
# A branch without the gate (older work) has nothing to check.
top=$(git rev-parse --show-toplevel) || exit 0
[ -f "$top/scripts/pre_push_gate.mjs" ] || exit 0
exec node "$top/scripts/pre_push_gate.mjs"
