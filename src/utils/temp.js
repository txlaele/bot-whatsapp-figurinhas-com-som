import { mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { TEMP_DIR } from './paths.js';
import { config } from '../config/env.js';
import { logger } from './logger.js';

export async function createJobDir() {
  return mkdtemp(join(TEMP_DIR, 'job-'));
}

export async function removeJobDir(path) {
  if (!path || !path.startsWith(`${TEMP_DIR}\`) && !path.startsWith(`${TEMP_DIR}/`)) return;
  await rm(path, { recursive: true, force: true });
}

export async function cleanupTemp() {
  const cutoff = Date.now() - config.tempTtlMs;
  let entries;
  try {
    entries = await readdir(TEMP_DIR);
  } catch (error) {
    if (error.code !== 'ENOENT') logger.warn({ error }, 'Não foi possível listar temp/');
    return;
  }

  for (const entry of entries) {
    if (entry === '.gitkeep') continue;
    const path = join(TEMP_DIR, entry);
    try {
      const info = await stat(path);
      if (info.mtimeMs < cutoff) await rm(path, { recursive: true, force: true });
    } catch (error) {
      if (error.code !== 'ENOENT') logger.warn({ path, error }, 'Falha limpando arquivo temporário');
    }
  }
}

export function startTempCleanup() {
  void cleanupTemp();
  const timer = setInterval(() => void cleanupTemp(), 60 * 60 * 1000);
  timer.unref();
  return timer;
}
