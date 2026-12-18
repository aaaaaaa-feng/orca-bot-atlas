#!/bin/sh
set -eu
cd "$(dirname "$0")/../.lab/orca"
export PATH="$PWD/../bin:$PATH"
test "$(git rev-parse HEAD)" = 9e391d93703592dabfb638e4a057bd48c2c52d3e
b=src/renderer/src/components/bots
git apply --reverse --check ../../native.patch
diff -r ../../atlas "$b/atlas"
pnpm run typecheck:web
node_modules/.bin/vitest run --config config/vitest.config.ts --maxWorkers=1 \
  "$b/atlas/Atlas.test.tsx" "$b/BotSidebarChats.front-tab.performance.test.tsx" \
  "$b/bot-sidebar-open.test.ts" "$b/BotSidebarSearch.context-menu.test.tsx" \
  "$b/SidebarBotsSection.first-bot-card.test.tsx" "$b/bot-sidebar-virtual-scroll.test.ts" \
  "$b/bot-sidebar-shared-bot-handoff.test.ts" src/shared/bots/bot-sidebar-tree.test.ts
pnpm run build:electron-vite
