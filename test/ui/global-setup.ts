/**
 * Starts `npm run dev` (frontend + backend) unless something already answers on
 * the dev port. Only a server started here is stopped by global-teardown.ts.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { isServerRunning } from 'aws-cdk-blocks/utils';

// Outside Playwright's outputDir, which it empties at the start of a run.
export const STARTED_MARKER = 'node_modules/.tmp/ui-started-dev-server';

export default async function globalSetup() {
  if (process.env.TEST_URL) return;
  const port: number = JSON.parse(readFileSync('package.json', 'utf-8')).blocks?.dev?.port ?? 3000;
  if (await isServerRunning(port)) return;

  const isWin = process.platform === 'win32';
  const server = spawn('npm', ['run', 'dev'], {
    cwd: process.cwd(),
    stdio: 'ignore',
    detached: !isWin,
    shell: isWin,
    env: { ...process.env, NODE_OPTIONS: '' },
  });
  server.unref();

  // Ready when the page itself is served (the frontend dev server sits behind the dev port).
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://localhost:${port}/`);
      const config = await fetch(`http://localhost:${port}/.blocks-sandbox/config.json`);
      if (res.ok && config.ok) {
        mkdirSync('node_modules/.tmp', { recursive: true });
        writeFileSync(STARTED_MARKER, String(port));
        return;
      }
    } catch {
      // not listening yet
    }
    await sleep(1000);
  }
  throw new Error(`Dev server did not start on port ${port}`);
}
