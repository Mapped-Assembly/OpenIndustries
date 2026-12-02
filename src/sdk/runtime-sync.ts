import { RuntimeError, requireRuntime, object, type Telemetry } from './runtime';

export type RuntimeEvent = { id: number; uptime_ms: number; [key: string]: unknown };
export type RuntimeFrame = { epoch: string; revision: number; telemetry: Telemetry; events: RuntimeEvent[] };
/** A read-only full-snapshot source. Every connection negotiates its current epoch. */
export type RuntimeSource = {
  connect(signal: AbortSignal): Promise<{ epoch: string }>;
  read(signal: AbortSignal): Promise<RuntimeFrame>;
  dispose(): void;
};
export type SyncStatus = 'idle' | 'connecting' | 'live' | 'stale' | 'reconnecting' | 'failed' | 'stopped' | 'disposed';
export type RuntimeView = {
  status: SyncStatus; fresh: boolean; generation: number; epoch: string | null; revision: number | null;
  telemetry: Telemetry | null; events: RuntimeEvent[]; receivedAt: number | null;
  droppedUpdates: number; discardedFrames: number; eventGaps: number; errors: number;
  lastError: { code: string; message: string } | null;
};
export type SyncOptions = { pollIntervalMs?: number; staleAfterMs?: number; requestTimeoutMs?: number;
  reconnectDelayMs?: number; maxReconnectDelayMs?: number; maxReconnectAttempts?: number; queueCapacity?: number };

/** Validate the ordering envelope independently of any transport. */
export function parseRuntimeFrame(value: unknown): RuntimeFrame {
  const f = object(value);
  requireRuntime(typeof f.epoch === 'string' && f.epoch.length > 0 && f.epoch.length <= 128
    && Number.isSafeInteger(f.revision) && f.revision > 0, 'invalid_sync_envelope');
  object(f.telemetry);
  requireRuntime(Array.isArray(f.events) && f.events.length <= 20, 'invalid_runtime_events');
  let last = 0;
  for (const event of f.events) {
    object(event); requireRuntime(Number.isSafeInteger(event.id) && event.id > last
      && Number.isFinite(event.uptime_ms) && event.uptime_ms >= 0, 'invalid_runtime_events'); last = event.id;
  }
  return structuredClone(f) as RuntimeFrame;
}

/** Abortable timer, cleaned up on either completion or cancellation. */
function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return; }
    const abort = () => { clearTimeout(timer); signal.removeEventListener('abort', abort); reject(signal.reason); };
    const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve(); }, ms);
    signal.addEventListener('abort', abort, { once: true });
  });
}

/** Ordered, bounded read-only observation. Never sends actions or generates execution evidence. */
export class RuntimeSynchronizer implements AsyncIterableIterator<RuntimeView> {
  private readonly options: Required<SyncOptions>;
  private readonly queue: RuntimeView[] = [];
  private waiter?: (value: IteratorResult<RuntimeView>) => void;
  private controller?: AbortController;
  private staleTimer?: ReturnType<typeof setTimeout>;
  private generation = 0;
  private lastFresh = 0;
  private lastEvent = 0;
  private disposed = false;
  private current: RuntimeView = { status: 'idle', fresh: false, generation: 0, epoch: null, revision: null,
    telemetry: null, events: [], receivedAt: null, droppedUpdates: 0, discardedFrames: 0, eventGaps: 0,
    errors: 0, lastError: null };
  constructor(private readonly source: RuntimeSource, options: SyncOptions = {}) {
    this.options = { pollIntervalMs: 50, staleAfterMs: 1000, requestTimeoutMs: 3000,
      reconnectDelayMs: 100, maxReconnectDelayMs: 5000, maxReconnectAttempts: 8, queueCapacity: 8, ...options };
    for (const [key,value] of Object.entries(this.options)) {
      requireRuntime(Number.isSafeInteger(value) && value >= (key === 'maxReconnectAttempts' ? 0 : 1)
        && value <= 2147483647, 'invalid_sync_options');
    }
    requireRuntime(this.options.queueCapacity <= 1024 && this.options.maxReconnectAttempts <= 1000
      && this.options.staleAfterMs >= this.options.pollIntervalMs
      && this.options.maxReconnectDelayMs >= this.options.reconnectDelayMs, 'invalid_sync_options');
  }
  /** Latest state is a defensive copy. Retained telemetry is explicitly not fresh during outages. */
  view(): RuntimeView { return structuredClone(this.current); }
  private publish(): void {
    if (this.waiter) { const resolve = this.waiter; this.waiter = undefined; resolve({value:this.view(),done:false}); }
    else {
      if (this.queue.length >= this.options.queueCapacity) { this.queue.shift(); this.current.droppedUpdates++; }
      this.queue.push(this.view());
    }
  }
  private status(status: SyncStatus): void {
    this.current.droppedUpdates += this.queue.length; this.queue.length = 0;
    this.current.status = status; this.current.fresh = status === 'live'; this.current.events = []; this.publish();
  }
  /** Start or restart observation; previous cached state remains visibly stale until resynchronized. */
  start(): void {
    requireRuntime(!this.disposed, 'synchronizer_disposed');
    if (this.controller) return;
    this.controller = new AbortController(); const generation = ++this.generation;
    this.current.generation = generation; this.queue.length = 0;
    this.status('connecting'); void this.run(generation, this.controller.signal);
  }
  private active(generation: number, signal: AbortSignal): boolean {
    return !this.disposed && generation === this.generation && !signal.aborted;
  }
  private async bounded<T>(operation: (signal: AbortSignal) => Promise<T>, parent: AbortSignal): Promise<T> {
    const controller = new AbortController();
    const abort = () => controller.abort(parent.reason);
    parent.addEventListener('abort', abort, {once:true});
    if (parent.aborted) abort();
    const timer = setTimeout(() => controller.abort(new RuntimeError('observation_timeout')), this.options.requestTimeoutMs);
    let rejectAbort = () => {};
    try {
      controller.signal.throwIfAborted();
      return await Promise.race([
        Promise.resolve().then(() => { controller.signal.throwIfAborted(); return operation(controller.signal); }),
        new Promise<never>((_,reject) => { rejectAbort = () => reject(controller.signal.reason); controller.signal.addEventListener('abort',rejectAbort,{once:true}); }),
      ]);
    } finally { clearTimeout(timer); parent.removeEventListener('abort',abort); controller.signal.removeEventListener('abort',rejectAbort); }
  }
  private async run(generation: number, signal: AbortSignal): Promise<void> {
    let expectedEpoch: string | undefined, failures = 0;
    while (this.active(generation,signal)) {
      try {
        if (!expectedEpoch) {
          const connected = await this.bounded(s => this.source.connect(s), signal);
          if (!this.active(generation,signal)) return;
          requireRuntime(typeof connected.epoch === 'string' && connected.epoch.length > 0 && connected.epoch.length <= 128, 'invalid_sync_epoch');
          expectedEpoch = connected.epoch;
        }
        const frame = parseRuntimeFrame(await this.bounded(s => this.source.read(s),signal));
        if (!this.active(generation,signal)) return;
        requireRuntime(frame.epoch === expectedEpoch, 'runtime_epoch_changed');
        const sameEpoch = frame.epoch === this.current.epoch;
        if (sameEpoch && frame.revision <= this.current.revision!) {
          this.current.discardedFrames++; this.current.events = []; this.publish();
          if (performance.now()-this.lastFresh >= this.options.staleAfterMs) throw new RuntimeError('stale_runtime_revision');
        } else {
          if (!sameEpoch) this.lastEvent = 0;
          const events = frame.events.filter(e => e.id > this.lastEvent);
          if (events.length && events[0].id > this.lastEvent + 1) this.current.eventGaps++;
          if (events.length) this.lastEvent = events.at(-1)!.id;
          this.lastFresh = performance.now(); failures = 0;
          this.current = { ...this.current, status:'live', fresh:true, epoch:frame.epoch, revision:frame.revision,
            telemetry:frame.telemetry, events, receivedAt:Date.now() };
          clearTimeout(this.staleTimer);
          this.staleTimer = setTimeout(() => {
            if (this.active(generation,signal) && this.current.status === 'live') this.status('stale');
          },this.options.staleAfterMs);
          this.publish();
        }
        await delay(this.options.pollIntervalMs,signal);
      } catch (error) {
        if (!this.active(generation,signal)) return;
        clearTimeout(this.staleTimer);
        this.current.errors++;
        this.current.lastError = {code:error instanceof RuntimeError ? error.code : 'observation_failed',
          message:error instanceof Error ? error.message : String(error)};
        expectedEpoch = undefined;
        if (failures++ >= this.options.maxReconnectAttempts) { this.controller = undefined; this.status('failed'); return; }
        this.status('reconnecting');
        try { await delay(Math.min(this.options.maxReconnectDelayMs,this.options.reconnectDelayMs * 2 ** Math.min(failures-1,30)),signal); }
        catch { return; }
      }
    }
  }
  /** Stop polling and cancel pending I/O; stopping observation does not stop a machine. */
  stop(): void {
    if (this.disposed) return;
    ++this.generation; this.controller?.abort(new RuntimeError('observation_stopped')); this.controller = undefined;
    clearTimeout(this.staleTimer); this.queue.length = 0; this.status('stopped');
  }
  /** Single-consumer iterator. Slow readers get a bounded queue and cumulative drop counts. */
  next(): Promise<IteratorResult<RuntimeView>> {
    if (this.queue.length) return Promise.resolve({value:this.queue.shift()!,done:false});
    if (this.disposed || this.current.status === 'stopped' || this.current.status === 'failed') return Promise.resolve({value:undefined,done:true});
    requireRuntime(!this.waiter,'concurrent_sync_read');
    return new Promise(resolve => { this.waiter = resolve; });
  }
  [Symbol.asyncIterator](): AsyncIterableIterator<RuntimeView> { return this; }
  /** Breaking iteration disposes the owned observation source. */
  async return(): Promise<IteratorResult<RuntimeView>> { this.dispose(); return {value:undefined,done:true}; }
  /** Abort I/O, clear timers/queue, and resolve pending iteration without late publications. */
  dispose(): void {
    if (this.disposed) return;
    ++this.generation; this.controller?.abort(new RuntimeError('synchronizer_disposed')); this.controller = undefined;
    clearTimeout(this.staleTimer); this.disposed = true; this.current.status = 'disposed'; this.current.fresh = false;
    this.queue.length = 0; const resolve = this.waiter; this.waiter = undefined;
    resolve?.({value:undefined,done:true}); this.source.dispose();
  }
}
