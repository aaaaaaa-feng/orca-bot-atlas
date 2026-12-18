#!/bin/sh
# Always create a fresh, disposable development tree. Never point this at an installed app.
set -eu
cd "$(dirname "$0")/.."
root=$PWD
lab=$root/.lab
src=$lab/orca
commit=9e391d93703592dabfb638e4a057bd48c2c52d3e
if [ -L "$lab" ] || [ -e "$src" ]; then
  echo "Refusing to replace .lab or an existing .lab/orca. Use a fresh checkout." >&2
  exit 1
fi
mkdir -p "$lab/bin"
mkdir "$src"
cd "$src"
git init -q
git fetch --depth=1 --no-tags https://github.com/stablyai/orca.git "$commit"
git checkout -q --detach FETCH_HEAD
test "$(git rev-parse HEAD)" = "$commit"
git apply --check "$root/native.patch"
git apply "$root/native.patch"
grep -q 'useAtlas(' src/renderer/src/components/bots/SidebarBotsSection.tsx
cp -R "$root/atlas" src/renderer/src/components/bots/
corepack enable --install-directory "$lab/bin" pnpm
export PATH="$lab/bin:$PATH"
pnpm install --frozen-lockfile --ignore-scripts
