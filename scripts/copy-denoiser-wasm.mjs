/**
 * Copy agora-extension-ai-denoiser WASM assets into public/ (Vite) and dist/
 * so Electron can load them under assetsPath `./denoiser`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'node_modules', 'agora-extension-ai-denoiser', 'external');
if (!fs.existsSync(src)) {
  console.error('[copy-denoiser-wasm] missing', src);
  process.exit(1);
}

for (const dest of [
  path.join(root, 'public', 'denoiser'),
  path.join(root, 'dist', 'denoiser'),
]) {
  fs.mkdirSync(dest, { recursive: true });
  fs.cpSync(src, dest, { recursive: true });
  console.log('[copy-denoiser-wasm]', dest);
}
