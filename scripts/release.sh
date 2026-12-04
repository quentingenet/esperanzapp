#!/usr/bin/env bash
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"

# Version + versionCode come from android/app/build.gradle (scripts/app-version.mjs).
npm run --silent version:check
VERSION=$(sed -nE 's/^[[:space:]]*versionName[[:space:]]+"([^"]+)".*/\1/p' android/app/build.gradle)
VERSION_CODE=$(sed -nE 's/^[[:space:]]*versionCode[[:space:]]+([0-9]+).*/\1/p' android/app/build.gradle)

# Require the matching tag on HEAD (traceability of what was uploaded to Google Play)
if ! git tag --points-at HEAD | grep -qx "v${VERSION}"; then
  echo "HEAD n'a pas le tag v${VERSION}. Après avoir commité la version :"
  echo "  git tag v${VERSION}"
  exit 1
fi

echo "==> Release v${VERSION} (versionCode=${VERSION_CODE})"

echo ""
echo "[1/4] Lint + tests (no CI yet - this is the only gate before a release build)..."
npm run lint
npx vitest run
# Legacy-compat guarantees must hold in every kind of time zone, not only the default one.
for tz in UTC America/New_York Pacific/Auckland Australia/Lord_Howe; do
  TZ="$tz" npx vitest run src/test/compat
done

echo ""
echo "[2/4] Build JS..."
npm run build:release

echo ""
echo "[3/4] Capacitor sync..."
npx cap sync android

echo ""
echo "[4/4] Gradle bundleRelease..."
cd android
./gradlew clean bundleRelease

AAB="app/build/outputs/bundle/release/EsperanzApp-v${VERSION}-release.aab"
echo ""
if [[ -f "$AAB" ]]; then
  echo "AAB signé : android/$AAB"
  echo ""
  echo "Next step : Play Console > Production > Créer une version"
  echo "  https://play.google.com/console"
else
  echo "Erreur : AAB introuvable à android/$AAB"
  exit 1
fi
