import { cp, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';

const rootDir = process.cwd();
const webDir = path.join(rootDir, 'web');

const filesToCopy = [
  'index.html',
  'styles.css',
  'logic.js',
  'app.js',
  'manifest.webmanifest',
  'sw.js',
];

await rm(webDir, { recursive: true, force: true });
await mkdir(path.join(webDir, 'assets'), { recursive: true });

for (const file of filesToCopy) {
  await cp(path.join(rootDir, file), path.join(webDir, file));
}

await cp(path.join(rootDir, 'assets'), path.join(webDir, 'assets'), {
  recursive: true,
  force: true,
});

console.log(`web build ready: ${webDir}`);
