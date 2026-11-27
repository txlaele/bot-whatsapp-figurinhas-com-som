import { mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

export const ROOT_DIR = process.cwd();
export const TEMP_DIR = resolve(ROOT_DIR, 'temp');
export const AUTH_DIR = resolve(ROOT_DIR, process.env.AUTH_DIR || 'auth_info');
export const DATA_DIR = resolve(ROOT_DIR, 'data');

export async function ensureDirectories() {
  await Promise.all([TEMP_DIR, AUTH_DIR, DATA_DIR].map((path) => mkdir(path, { recursive: true })));
}

export function resolveDataFile(name) {
  const path = resolve(DATA_DIR, name);
  if (dirname(path) !== DATA_DIR) throw new Error('Nome de arquivo de dados inválido.');
  return path;
}
