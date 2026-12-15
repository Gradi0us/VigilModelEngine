import { spawnSync } from 'node:child_process';
import { copyFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = ['build', '--locked', '--release', '--target', 'wasm32-unknown-unknown', '--manifest-path', 'packages/geometry-core/Cargo.toml'];
const build = spawnSync('cargo', args, {cwd: root, stdio: 'inherit'});
if (build.error) throw build.error;
if (build.status !== 0) process.exit(build.status ?? 1);
await copyFile(new URL('../packages/geometry-core/target/wasm32-unknown-unknown/release/vigil_geometry_core.wasm', import.meta.url),
               new URL('../apps/web-studio/public/mesh-quality.wasm', import.meta.url));
