#!/usr/bin/env node
// The version of the app. The source of truth is android/app/build.gradle (versionName +
// versionCode); package.json (shown in Settings via __APP_VERSION__) and, once it exists, the
// Xcode project (MARKETING_VERSION) are kept in sync with it.
//
//   npm run version:check          everything carries the same version (exit 1 otherwise)
//   npm run version:set -- 1.4.0   new version everywhere, versionCode + 1 (a new Google Play upload)
//   npm run version:bump           same version, versionCode + 1 (a bundle of that version was already uploaded)
//
// versionCode must strictly grow with every upload to Google Play Console.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const GRADLE = resolve(root, "android/app/build.gradle");
const PACKAGE = resolve(root, "package.json");
const LOCK = resolve(root, "package-lock.json");
const XCODE = resolve(root, "ios/App/App.xcodeproj/project.pbxproj");
const SEMVER = /^\d+\.\d+\.\d+$/;

function read() {
  const gradle = readFileSync(GRADLE, "utf8");
  const versionName = /versionName\s+"([^"]+)"/.exec(gradle)?.[1];
  const versionCode = Number(/versionCode\s+(\d+)/.exec(gradle)?.[1]);
  if (!versionName || !Number.isInteger(versionCode)) {
    console.error("versionName / versionCode not found in android/app/build.gradle");
    process.exit(1);
  }
  const pkg = JSON.parse(readFileSync(PACKAGE, "utf8"));
  const lock = existsSync(LOCK) ? JSON.parse(readFileSync(LOCK, "utf8")) : null;
  const xcode = existsSync(XCODE) ? readFileSync(XCODE, "utf8") : null;
  const marketing = xcode
    ? [...xcode.matchAll(/MARKETING_VERSION = ([^;]+);/g)].map((match) => match[1])
    : [];
  return { gradle, versionName, versionCode, pkg, lock, xcode, marketing };
}

function writeJson(path, data) {
  writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`);
}

function check() {
  const { versionName, versionCode, pkg, lock, xcode, marketing } = read();
  const problems = [];
  if (pkg.version !== versionName) problems.push(`package.json is ${pkg.version}`);
  if (lock && (lock.version !== versionName || lock.packages?.[""]?.version !== versionName))
    problems.push(`package-lock.json is ${lock.version}`);
  if (xcode && !(marketing.length > 0 && marketing.every((v) => v === versionName)))
    problems.push(`iOS is ${[...new Set(marketing)].join(", ")}`);
  console.log(`Android ${versionName} (versionCode ${versionCode})`);
  if (problems.length > 0) {
    console.error(`Out of sync with build.gradle: ${problems.join("; ")}`);
    console.error(`Fix with: npm run version:set -- <next version>, or align the files by hand.`);
    process.exit(1);
  }
}

function set(next) {
  if (!SEMVER.test(next ?? "")) {
    console.error(
      "Give the new version as major.minor.patch, for example: npm run version:set -- 1.4.0",
    );
    process.exit(1);
  }
  const { gradle, versionName, versionCode, pkg, lock, xcode } = read();
  if (next === versionName) {
    console.error(`The app is already at ${next} (use npm run version:bump to re-upload it)`);
    process.exit(1);
  }
  const parts = (v) => v.split(".").map(Number);
  const [a, b] = [parts(next), parts(versionName)];
  const lower = a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
  if (lower < 0) {
    console.error(`${next} is lower than the current ${versionName}`);
    process.exit(1);
  }
  writeFileSync(
    GRADLE,
    gradle
      .replace(/versionName\s+"[^"]+"/, `versionName "${next}"`)
      .replace(/versionCode\s+\d+/, `versionCode ${versionCode + 1}`),
  );
  writeJson(PACKAGE, { ...pkg, version: next });
  if (lock) {
    lock.version = next;
    if (lock.packages?.[""]) lock.packages[""].version = next;
    writeJson(LOCK, lock);
  }
  if (xcode) {
    writeFileSync(
      XCODE,
      xcode.replace(/MARKETING_VERSION = [^;]+;/g, `MARKETING_VERSION = ${next};`),
    );
  }
  console.log(`${versionName} -> ${next}, versionCode ${versionCode} -> ${versionCode + 1}`);
  console.log(`Once committed on main: git tag v${next} && ./scripts/release.sh`);
}

function bump() {
  const { gradle, versionName, versionCode } = read();
  writeFileSync(GRADLE, gradle.replace(/versionCode\s+\d+/, `versionCode ${versionCode + 1}`));
  console.log(`${versionName}: versionCode ${versionCode} -> ${versionCode + 1}`);
}

const [command, value] = process.argv.slice(2);
if (command === "set") set(value);
else if (command === "bump") bump();
else check();
