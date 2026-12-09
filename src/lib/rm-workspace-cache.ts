import { randomUUID } from 'node:crypto';
import { readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { RM_REPORTING_START, rmReportingToday } from './rm-reporting-period.ts';
import type { projectRmWorkspace } from './rm-workspace-summary.ts';

type WorkspaceData = ReturnType<typeof projectRmWorkspace>;
type Source = 'memory' | 'disk' | 'live';
type WorkspaceResult = { data: WorkspaceData; cache: { source: Source; ageSeconds: number; refreshing: boolean; stale: boolean } };
type Failure = { error: unknown; retryAt: number };
type Storage = {
  read: () => Promise<WorkspaceData | null>;
  write: (data: WorkspaceData) => Promise<void>;
  invalidate: () => Promise<void>;
};

const FRESH_MS = 120_000;
const MAX_STALE_MS = 6 * 60 * 60_000;
const RETRY_MS = 60_000;
const MAX_ENTRIES = 8;
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const FILE_TIMEOUT_MS = 1_000;

const missingFile = (error: unknown) => (error as NodeJS.ErrnoException)?.code === 'ENOENT';

async function removeFile(filename: string) {
  try { await unlink(filename); }
  catch (error) { if (!missingFile(error)) throw error; }
}

export function rmWorkspaceFile(filename: string, portalId: string): Storage {
  return {
    async read() {
      try {
        if ((await stat(filename)).size > MAX_FILE_BYTES) return null;
        const value = JSON.parse(await readFile(filename, {
          encoding: 'utf8', signal: AbortSignal.timeout(FILE_TIMEOUT_MS),
        })) as { version?: number; portalId?: string; data?: WorkspaceData } | null;
        const data = value?.data;
        if (value?.version !== 1 || value.portalId !== portalId || !data || typeof data.from !== 'string' || typeof data.to !== 'string'
          || !Number.isFinite(Date.parse(data.updatedAt)) || !Array.isArray(data.rows)
          || !Array.isArray(data.profiles) || !Array.isArray(data.fields) || !Array.isArray(data.contactFields)
          || !Array.isArray(data.outcomes) || !Array.isArray(data.warnings)) return null;
        return data;
      } catch (error) {
        if (!missingFile(error)) console.warn('RM workspace snapshot could not be read');
        return null;
      }
    },
    async write(data) {
      const payload = JSON.stringify({ version: 1, portalId, data });
      if (Buffer.byteLength(payload) > MAX_FILE_BYTES) return;
      const temporary = `${filename}.${randomUUID()}.tmp`;
      try {
        await writeFile(temporary, payload, { mode: 0o600, flag: 'wx', signal: AbortSignal.timeout(FILE_TIMEOUT_MS) });
        await rename(temporary, filename);
      } finally {
        await removeFile(temporary);
      }
    },
    invalidate: () => removeFile(filename),
  };
}

const incompleteOutreach = (data: WorkspaceData) => data.warnings.some(warning => warning.includes('history unavailable'));

type CacheOptions = {
  build: (from: string, to: string) => Promise<WorkspaceData>;
  storage?: Storage;
  now?: () => number;
};

export class RmWorkspaceCache {
  private readonly entries = new Map<string, WorkspaceData>();
  private readonly failures = new Map<string, Failure>();
  private readonly inflight = new Map<string, Promise<WorkspaceData>>();
  private readonly now: () => number;
  private readonly options: CacheOptions;
  private generation = 0;
  private diskTail = Promise.resolve();
  private diskRead?: { key: string; pending: Promise<WorkspaceData | null> };

  constructor(options: CacheOptions) {
    this.options = options;
    this.now = options.now ?? Date.now;
  }

  async peek(from: string, to: string): Promise<WorkspaceResult | null> {
    const key = `${from}:${to}`;
    const entry = this.entries.get(key);
    if (entry && this.canServe(entry)) return this.result(entry, 'memory', key);

    const storage = this.options.storage;
    const generation = this.generation;
    if (!storage || generation !== 0 || !this.isDefaultRange(from, to)) return null;

    const data = await this.readDisk(key, storage);
    if (generation !== this.generation) return null;
    const current = this.entries.get(key);
    if (current && this.canServe(current)) return this.result(current, 'memory', key);
    return data?.from === from && data.to === to && this.canServe(data) ? this.result(data, 'disk', key) : null;
  }

  async load(from: string, to: string, force = false): Promise<WorkspaceResult> {
    const key = `${from}:${to}`;
    const generation = this.generation;
    let source: Source = 'memory';
    let entry = this.entries.get(key);

    if (!force && !entry && generation === 0 && this.isDefaultRange(from, to) && this.options.storage) {
      const data = await this.readDisk(key, this.options.storage);
      if (generation !== this.generation) return this.load(from, to, force);
      entry = this.entries.get(key);
      if (!entry && data?.from === from && data.to === to && this.canServe(data)) {
        entry = data;
        this.remember(key, entry);
        source = 'disk';
      }
    }

    const failure = this.failures.get(key);
    const backingOff = failure && failure.retryAt > this.now();
    if (!force && entry && this.canServe(entry)) {
      const result = this.result(entry, source, key);
      if (result.cache.stale && !backingOff) {
        void this.refresh(key, from, to, generation).catch(() => undefined);
        result.cache.refreshing = true;
      }
      return result;
    }
    if (!force && backingOff && !this.inflight.has(key)) throw failure.error;

    const data = await this.refresh(key, from, to, generation);
    if (generation !== this.generation) return this.load(from, to, force);
    return this.result(data, 'live', key);
  }

  invalidate() {
    this.generation++;
    this.entries.clear();
    this.failures.clear();
    this.inflight.clear();
    this.diskRead = undefined;
    const storage = this.options.storage;
    return storage ? this.scheduleDisk(() => storage.invalidate()) : Promise.resolve();
  }

  private isDefaultRange(from: string, to: string) {
    return from === RM_REPORTING_START && to === rmReportingToday(this.now());
  }

  private readDisk(key: string, storage: Storage) {
    if (this.diskRead?.key !== key) this.diskRead = { key, pending: storage.read() };
    return this.diskRead.pending;
  }

  private canServe(data: WorkspaceData) {
    const age = this.now() - Date.parse(data.updatedAt);
    return age >= 0 && age <= MAX_STALE_MS;
  }

  private result(data: WorkspaceData, source: Source, key: string) {
    const age = Math.max(0, this.now() - Date.parse(data.updatedAt));
    return { data, cache: { source, ageSeconds: Math.floor(age / 1000), stale: age >= FRESH_MS, refreshing: this.inflight.has(key) } };
  }

  private remember(key: string, entry: WorkspaceData) {
    this.entries.delete(key);
    this.entries.set(key, entry);
    if (this.entries.size > MAX_ENTRIES) this.entries.delete(this.entries.keys().next().value!);
  }

  private scheduleDisk(operation: () => Promise<void>) {
    this.diskTail = this.diskTail.then(operation).catch(() => console.warn('RM workspace snapshot could not be persisted or invalidated'));
    return this.diskTail;
  }

  private refresh(key: string, from: string, to: string, generation: number) {
    const running = this.inflight.get(key);
    if (running) return running;

    const refresh = this.options.build(from, to).then(data => {
      if (this.generation !== generation) return data;
      const partial = incompleteOutreach(data);
      const previous = this.entries.get(key);
      if (partial && previous && this.canServe(previous) && !incompleteOutreach(previous)) {
        throw new Error('HubSpot outreach evidence is incomplete');
      }
      this.failures.delete(key);
      this.remember(key, data);
      const storage = this.options.storage;
      if (!partial && storage && this.isDefaultRange(from, to)) {
        void this.scheduleDisk(async () => {
          if (this.generation === generation && this.isDefaultRange(from, to)) {
            await storage.write(data);
            if (this.generation === generation) this.diskRead = { key, pending: Promise.resolve(data) };
          }
        });
      }
      return data;
    }).catch(error => {
      if (this.generation === generation) {
        this.failures.delete(key);
        this.failures.set(key, { error, retryAt: this.now() + RETRY_MS });
        if (this.failures.size > MAX_ENTRIES) this.failures.delete(this.failures.keys().next().value!);
      }
      throw error;
    }).finally(() => {
      if (this.inflight.get(key) === refresh) this.inflight.delete(key);
    });
    this.inflight.set(key, refresh);
    return refresh;
  }
}
