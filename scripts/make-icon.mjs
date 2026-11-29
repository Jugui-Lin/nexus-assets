import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const generator = process.argv[2] || 'cargo';
const logo = fileURLToPath(new URL('../public/nexus-logo.svg', import.meta.url));
const destination = fileURLToPath(new URL('../src-tauri/icons/', import.meta.url));
const staging = mkdtempSync(join(tmpdir(), 'nexus-icon-'));

try {
  const result = spawnSync(generator, ['tauri', 'icon', logo, '--output', staging], {
    stdio: 'inherit',
    windowsHide: true,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('Tauri could not generate the Nexus icons.');

  for (const name of ['icon.png', 'icon.ico', 'icon.icns']) {
    copyFileSync(join(staging, name), join(destination, name));
  }
} finally {
  rmSync(staging, { recursive: true, force: true });
}
