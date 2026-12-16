#!/usr/bin/env bash
# Pull the latest T3 Code core and re-apply the Mosaic (GenUI) customization on top.
#
#   mosaic/update.sh            update from upstream/main
#   mosaic/update.sh --check    only verify the customization is intact (no fetch, no rebase)
#
# Layout: `main` mirrors upstream (fast-forward only). `mosaic-genui` is a small patch stack on top.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

BRANCH=mosaic-genui
UPSTREAM=upstream
PNPM_VERSION="$(node -p "require('./package.json').packageManager.split('@')[1]")"
pnpm() { npx -y "pnpm@${PNPM_VERSION}" "$@"; }

# Files this customization touches in upstream code. Anything else lives in new files.
OWN_PATHS='^(apps/web/src/genui/|packages/genui/|mosaic/|apps/web/src/components/ChatView.tsx|apps/web/src/components/chat/TimelineAssistantRows.tsx|apps/web/src/components/chat/useComposerSend.ts|apps/web/src/components/sidebar/SidebarChrome.tsx|apps/web/src/routes/__root.tsx|apps/server/src/genui/|apps/server/src/server.ts|vite.config.ts|apps/web/src/i18n/translations/|apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2)'

check_patches() {
  local ok=0
  expect() { grep -q "$2" "$1" || { echo "  MISSING in $1: $2"; ok=1; }; }
  expect apps/web/src/components/ChatView.tsx 'useGenUISendBridge'
  expect apps/web/src/components/chat/TimelineAssistantRows.tsx 'GenUIMarkdown'
  expect apps/web/src/components/chat/useComposerSend.ts 'keepDraft'
  expect apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts 'buildGenUIPrompt'
  expect apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts 'withGenUIContext(turnInput'
  expect apps/server/src/server.ts 'GenUIHttp.layer'
  expect apps/web/src/components/sidebar/SidebarChrome.tsx 'useGenUIBoardEntry'
  expect apps/web/src/routes/__root.tsx '<GenUIBoard'
  expect vite.config.ts 'apps/web/src/genui/\*\*'
  expect apps/server/package.json '@t3tools/genui'
  expect apps/web/package.json '@t3tools/genui'
  return $ok
}

verify() {
  echo "==> patch anchors"; check_patches || { echo "A Mosaic patch is missing after the update."; return 1; }
  echo "==> install"; pnpm install >/dev/null
  echo "==> typecheck (errors in files this customization owns)"
  local out; out="$(mktemp)"
  (cd apps/web && pnpm exec tsc --noEmit -p . >"$out" 2>&1 || true)
  (cd apps/server && pnpm exec tsc --noEmit -p . >>"$out" 2>&1 || true)
  if grep -E 'error TS' "$out" | sed -E 's#^(\.\./)*##' | grep -E "$OWN_PATHS"; then
    echo "Type errors in Mosaic-owned files (above). Upstream APIs probably changed."; return 1
  fi
  echo "==> GenUI tests (unit + every catalog sample in a real browser)"
  (cd apps/web && pnpm exec vp test run --project unit src/genui && pnpm exec vp test run --project browser src/genui/catalog-coverage.browser.test.tsx)
  echo "==> Claude adapter prompt test"
  (cd apps/server && pnpm exec vp test run src/orchestration-v2/Adapters/ClaudeAdapterV2.test.ts)
}

if [ "${1:-}" = "--check" ]; then verify; exit $?; fi

[ -z "$(git status --porcelain)" ] || { echo "Working tree is not clean. Commit or stash first."; exit 1; }
git remote get-url "$UPSTREAM" >/dev/null 2>&1 || { echo "No '$UPSTREAM' remote. Run: git remote add $UPSTREAM https://github.com/pingdotgg/t3code.git"; exit 1; }

BACKUP="mosaic-backup-$(date +%Y%m%d-%H%M%S)"
git tag "$BACKUP" "$BRANCH"
echo "==> backup tag $BACKUP (undo: git checkout $BRANCH && git reset --hard $BACKUP)"

echo "==> fetch $UPSTREAM"
git fetch "$UPSTREAM"
git checkout main
git merge --ff-only "$UPSTREAM/main"
git checkout "$BRANCH"

echo "==> rebase $BRANCH onto main"
if ! git rebase main; then
  # The lockfile is generated: take upstream's and let pnpm re-add our dependency lines.
  while git status --porcelain | grep -q '^UU pnpm-lock.yaml' && [ "$(git diff --name-only --diff-filter=U | wc -l)" -eq 1 ]; do
    echo "==> only pnpm-lock.yaml conflicts: regenerating it"
    git checkout --ours pnpm-lock.yaml
    pnpm install --no-frozen-lockfile >/dev/null
    git add pnpm-lock.yaml
    GIT_EDITOR=true git rebase --continue && break || true
  done
  if git status | grep -q 'rebase in progress'; then
    echo; echo "Conflicts remain in:"; git diff --name-only --diff-filter=U
    echo "Resolve them (see mosaic/README.md), then: git add <files> && git rebase --continue && mosaic/update.sh --check"
    exit 1
  fi
fi

verify
echo "==> done. $BRANCH is on top of $(git rev-parse --short main)."
