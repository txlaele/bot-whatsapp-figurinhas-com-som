import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';

export async function readJson(path, fallback) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return fallback;
    throw error;
  }
}

export async function writeJsonAtomic(path, data) {
  await mkdir(dirname(path), { recursive: true });
  const tempPath = `${path}.${randomUUID()}.tmp`;
  await writeFile(tempPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  await rename(tempPath, path);
}

export class JsonSetStore {
  #path;
  #values = new Set();

  constructor(path) {
    this.#path = path;
  }

  async load() {
    const values = await readJson(this.#path, []);
    this.#values = new Set(Array.isArray(values) ? values : []);
  }

  has(value) { return this.#values.has(value); }
  values() { return [...this.#values]; }

  async add(value) {
    this.#values.add(value);
    await this.#save();
  }

  async delete(value) {
    const removed = this.#values.delete(value);
    if (removed) await this.#save();
    return removed;
  }

  async #save() {
    await writeJsonAtomic(this.#path, this.values());
  }
}

export class GroupStore {
  #path;
  #groups = new Map();

  constructor(path) { this.#path = path; }

  async load() {
    const items = await readJson(this.#path, []);
    this.#groups = new Map((Array.isArray(items) ? items : []).map((group) => [group.jid, group]));
  }

  list() { return [...this.#groups.values()].sort((a, b) => a.subject.localeCompare(b.subject)); }

  async upsert(jid, subject) {
    const previous = this.#groups.get(jid);
    this.#groups.set(jid, { jid, subject: subject || previous?.subject || jid, lastSeen: Date.now() });
    await writeJsonAtomic(this.#path, this.list());
  }
}

export class JsonDocumentStore {
  #path;
  #data = {};
  #saveQueue = Promise.resolve();

  constructor(path) { this.#path = path; }

  async load() {
    const value = await readJson(this.#path, {});
    this.#data = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  }

  get(key, fallback = undefined) {
    return Object.hasOwn(this.#data, key) ? this.#data[key] : fallback;
  }

  async set(key, value) {
    this.#data[key] = value;
    await this.#save();
    return value;
  }

  async delete(key) {
    if (!Object.hasOwn(this.#data, key)) return false;
    delete this.#data[key];
    await this.#save();
    return true;
  }

  async #save() {
    const snapshot = structuredClone(this.#data);
    this.#saveQueue = this.#saveQueue.catch(() => {}).then(() => writeJsonAtomic(this.#path, snapshot));
    return this.#saveQueue;
  }
}
