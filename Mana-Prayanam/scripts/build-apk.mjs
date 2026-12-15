#!/usr/bin/env node
/**
 * Builds a release APK named after the app and its version, e.g. dist/Mana-Prayanam-0.1.0.apk.
 *
 *   npm run build:apk            next patch version (0.1.0 -> 0.1.1)
 *   npm run build:apk -- minor   next minor version (0.1.3 -> 0.2.0)
 *   npm run build:apk -- major   next major version (0.4.2 -> 1.0.0)
 *
 * The version lives in app.json (expo.version). The first build of a version uses it as is;
 * after that every build moves it up. expo.android.versionCode goes up by one on every build,
 * so Android installs each new APK over the old one.
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const appJsonPath = join(root, 'app.json');
const gradlePath = join(root, 'android', 'app', 'build.gradle');
const distDir = join(root, '..', 'dist');

const level = process.argv[2] ?? 'patch';
if (!['patch', 'minor', 'major'].includes(level)) {
  console.error(`Unknown version step "${level}". Use patch, minor or major.`);
  process.exit(1);
}

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' });
  if (result.status !== 0) {
    console.error(`\n${command} ${args.join(' ')} failed.`);
    process.exit(result.status ?? 1);
  }
}

function bump(version, step) {
  const [major, minor, patch] = version.split('.').map(Number);
  if (step === 'major') return `${major + 1}.0.0`;
  if (step === 'minor') return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

const appJson = JSON.parse(readFileSync(appJsonPath, 'utf8'));
const expo = appJson.expo;
const fileBase = expo.name.trim().replace(/\s+/g, '-'); // "Mana Prayanam Driver" -> "Mana-Prayanam-Driver"
const apkFor = (version) => join(distDir, `${fileBase}-${version}.apk`);

// Use the current version if it has never been built; otherwise move to the next one.
let version = expo.version;
if (existsSync(apkFor(version)) || level !== 'patch') version = bump(version, level);
const versionCode = (expo.android?.versionCode ?? 1) + 1;

expo.version = version;
expo.android = { ...expo.android, versionCode };
writeFileSync(appJsonPath, `${JSON.stringify(appJson, null, 2)}\n`);
console.log(`\n${expo.name} ${version} (build ${versionCode})\n`);

// android/ is generated from app.json. Make it if it is missing; otherwise copy the new version into it.
if (!existsSync(gradlePath)) {
  run('npx', ['expo', 'prebuild', '--platform', 'android', '--no-install'], root);
} else {
  const gradle = readFileSync(gradlePath, 'utf8')
    .replace(/versionCode \d+/, `versionCode ${versionCode}`)
    .replace(/versionName "[^"]*"/, `versionName "${version}"`);
  writeFileSync(gradlePath, gradle);
}

run(process.platform === 'win32' ? 'gradlew.bat' : './gradlew', ['assembleRelease'], join(root, 'android'));

mkdirSync(distDir, { recursive: true });
const out = apkFor(version);
copyFileSync(join(root, 'android', 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk'), out);
console.log(`\nAPK ready: ${out}\n`);
