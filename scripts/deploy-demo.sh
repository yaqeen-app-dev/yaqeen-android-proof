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
rsync -a --delete --exclude .git "$SRC/dist/" "$WT/"
cd "$WT"
git add -A
if git diff --cached --quiet; then
  echo "nothing to deploy: gh-pages already matches this build"
  exit 0
fi
git -c user.name="Yaqeen" -c user.email="dev@yaqeen.app" commit -q -m "Demo site: web build $BUNDLE (app 1.0.5, versionCode 6)"
git push -q "https://x-access-token:$TOK@github.com/yaqeen-app-dev/yaqeen-android-proof.git" HEAD:gh-pages
echo "pushed $BUNDLE to gh-pages"
