#!/bin/sh
# Publish the current web build to the public proof site, which GitHub Pages serves from the gh-pages
# branch of yaqeen-android-proof. The build uses the Pages subpath as its base, because the site lives
# under /yaqeen-android-proof/ and root-absolute asset paths would 404 there.
set -eu
SRC=/home/sandbox/projects/yaqeen
PUB=/home/sandbox/projects/public-repo
WT=/tmp/ghp-demo
TOK=$(cat /home/sandbox/.config/yaqeen/gh.tok)
cd "$SRC"
npx vite build --base=/yaqeen-android-proof/ >/dev/null
BUNDLE=$(grep -o 'assets/index-[A-Za-z0-9_-]*\.js' dist/index.html | head -1)
echo "built $BUNDLE"
rm -rf "$WT"
cd "$PUB"
git worktree prune
git fetch -q origin gh-pages
git worktree add -f --detach "$WT" origin/gh-pages >/dev/null
# -I matters: index.html changes only in the bundle name, so the new file has the same size as the old
# one, and rsync's size-and-time check skipped it. The first deploy pushed a branch whose index.html
# still pointed at the old bundle, and the site served the old app while the new files sat unused.
rsync -aI --delete --exclude .git "$SRC/dist/" "$WT/"
cd "$WT"
git add -A
if git diff --cached --quiet; then
  echo "nothing to deploy: gh-pages already matches this build"
  exit 0
fi
# The version comes from the source tree, not the worktree: gh-pages carries no package.json, and the
# inline form with escaped quotes failed and left an empty version in the message ("(app )").
VER=$(node -p 'require("/home/sandbox/projects/yaqeen/package.json").version' 2>/dev/null || echo unknown)
git -c user.name="Yaqeen" -c user.email="dev@yaqeen.app" commit -q -m "Demo site: web build $BUNDLE (app $VER)"
# Read the committed index.html back before pushing: once the site's index points at a bundle that is
# not in the branch, the page is blank for everyone, and a commit that looks successful hides it.
COMMITTED=$(git show HEAD:index.html | grep -o 'assets/index-[A-Za-z0-9_-]*\.js' | head -1)
if [ "$COMMITTED" != "$BUNDLE" ]; then
  echo "refusing to push: index.html points at $COMMITTED but the build is $BUNDLE"
  exit 1
fi
git push -q "https://x-access-token:$TOK@github.com/yaqeen-app-dev/yaqeen-android-proof.git" HEAD:gh-pages
echo "pushed $BUNDLE to gh-pages"
