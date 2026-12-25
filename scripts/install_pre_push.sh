#!/bin/sh
# Run by `npm install` (the prepare script). Copies scripts/pre-push.sh to the shared hooks folder, only when no
# pre-push hook is there, and touches no other hook. It never fails: no git (Cloudflare, Netlify) is fine.
src="$(dirname "$0")/pre-push.sh"
common=$(git rev-parse --git-common-dir 2>/dev/null) || exit 0
dest="$common/hooks/pre-push"
[ -e "$dest" ] || { mkdir -p "$common/hooks" && cp "$src" "$dest" && chmod +x "$dest"; } 2>/dev/null
exit 0
