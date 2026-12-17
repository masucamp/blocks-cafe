/** Stops the dev server only if global-setup.ts started it. */
import { spawnSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { STARTED_MARKER } from './global-setup';

export default async function globalTeardown() {
  if (!existsSync(STARTED_MARKER)) return;
  rmSync(STARTED_MARKER);
  spawnSync('npm', ['run', 'dev:stop'], { stdio: 'ignore', shell: process.platform === 'win32' });
}
