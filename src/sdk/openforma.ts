import { RuntimeSynchronizer, parseRuntimeFrame, type RuntimeFrame, type SyncOptions } from './runtime-sync';
import { RuntimeError, requireRuntime, object, parseCapabilities, parseTelemetry, parseActionReceipt,
  type Capabilities, type Telemetry, type ActionReceipt } from './runtime';

export type RuntimeRequest = { method: 'GET' | 'POST'; url: string; body?: unknown; signal: AbortSignal };
/** Hosts may inject authentication, a same-origin proxy, or a non-fetch bridge. No implicit credentials. */
export type RuntimeTransport = (request: RuntimeRequest) => Promise<unknown>;
export type OpenFormaOptions = { endpoint: string; machineId: string; transport?: RuntimeTransport; timeoutMs?: number };
export type Command = { op: 'arm' | 'disarm' | 'heartbeat' | 'hold' }
  | { op: 'action'; action_id: string; parameters?: Record<string, number> };
export type CommandReply = { accepted: true; ack_seq: number; telemetry: Telemetry; run_id?: string };

/** HTTP JSON transport with redirects disabled: authorization must not move to another host. */
export const fetchRuntimeTransport: RuntimeTransport = async request => {
  const response = await fetch(request.url, { method: request.method, signal: request.signal,
    redirect: 'error', credentials: 'omit', headers: { 'Content-Type': 'application/json' },
    body: request.body === undefined ? undefined : JSON.stringify(request.body) });
  let body: unknown;
  try { body = await response.json(); } catch { throw new RuntimeError('invalid_json_response', undefined, response.status); }
  if (!response.ok) {
    const reason = object(body).reason;
    throw new RuntimeError(typeof reason === 'string' ? reason : 'request_failed', undefined, response.status);
  }
  return body;
};

/** Explicit control-v2 client. Never arms, takes over, retries commands, or starts heartbeat timers automatically. */
export class OpenFormaClient {
  private readonly base: string;
  private readonly transport: RuntimeTransport;
  private readonly timeout: number;
  private caps?: Capabilities;
  private session?: string;
  private seq = 0;
  private busy = false;
  private closed = false;
  private readonly pending = new Set<AbortController>();
  constructor(private readonly options: OpenFormaOptions) {
    const url = new URL(options.endpoint);
    requireRuntime(['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && !url.search && !url.hash, 'invalid_endpoint');
    requireRuntime(/^[a-z][a-z0-9_-]*$/.test(options.machineId), 'invalid_machine_id');
    this.base = url.href.replace(/\/$/, '') + '/api/control/v2/machines/' + encodeURIComponent(options.machineId);
    this.timeout = options.timeoutMs ?? 3000;
    requireRuntime(Number.isFinite(this.timeout) && this.timeout > 0 && this.timeout <= 2147483647, 'invalid_timeout');
    this.transport = options.transport ?? fetchRuntimeTransport;
  }
  private async request(path: string, body?: unknown, signal?: AbortSignal): Promise<unknown> {
    requireRuntime(!this.closed, 'client_disposed');
    const controller = new AbortController(); this.pending.add(controller);
    const abort = () => controller.abort(signal?.reason);
    if (signal?.aborted) abort(); else signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(() => controller.abort(new RuntimeError('request_timeout')), this.timeout);
    let onAbort: () => void = () => {};
    try {
      controller.signal.throwIfAborted();
      // Also bound custom transports that fail to honor the supplied signal.
      return await Promise.race([
        Promise.resolve().then(() => this.transport({ url: this.base + path, method: body === undefined ? 'GET' : 'POST', body, signal: controller.signal })),
        new Promise<never>((_, reject) => { onAbort = () => reject(controller.signal.reason); controller.signal.addEventListener('abort', onAbort, { once: true }); }),
      ]);
    } finally {
      clearTimeout(timer); signal?.removeEventListener('abort', abort);
      controller.signal.removeEventListener('abort', onAbort); this.pending.delete(controller);
    }
  }
  private negotiated(): Capabilities { requireRuntime(this.caps, 'negotiate_first'); return this.caps; }
  private async exclusive<T>(operation: () => Promise<T>): Promise<T> {
    requireRuntime(!this.busy, 'control_request_in_progress'); this.busy = true;
    try { return await operation(); } finally { this.busy = false; }
  }
  /** Discover protocol and capabilities without acquiring ownership or moving anything. */
  async connect(signal?: AbortSignal): Promise<Capabilities> {
    return this.exclusive(async () => {
      requireRuntime(!this.session, 'release_before_renegotiating');
      this.caps = undefined;
      this.caps = parseCapabilities(await this.request('/capabilities', undefined, signal), this.options.machineId);
      return structuredClone(this.caps);
    });
  }
  /** Explicitly acquire ownership. Takeover is never implicit. */
  async claim(name: string, options: { takeover?: boolean; signal?: AbortSignal } = {}): Promise<void> {
    return this.exclusive(async () => {
      this.negotiated(); requireRuntime(!this.session, 'already_claimed');
      requireRuntime(typeof name === 'string' && name.trim().length > 0 && name.length <= 80, 'invalid_owner');
      const reply = object(await this.request('/claim', { name, kind: 'agent', takeover: options.takeover ?? false }, options.signal));
      requireRuntime(typeof reply.session_id === 'string' && reply.session_id.length > 0, 'invalid_claim');
      this.session = reply.session_id; this.seq = 0;
    });
  }
  /** Read authoritative state, retaining provenance and nulls rather than falling back to commands. */
  async snapshot(signal?: AbortSignal): Promise<Telemetry> {
    const caps = this.negotiated();
    return parseTelemetry(object(await this.request('/state', undefined, signal)).telemetry, caps);
  }
  /** Read a negotiated, versioned full observation; no lease is requested. */
  async stateFrame(signal?: AbortSignal): Promise<RuntimeFrame> {
    const caps = this.negotiated(), sync = caps.state_sync;
    requireRuntime(sync?.format === 'forma.control-state' && sync.version === 1 && sync.full_snapshot === true, 'state_sync_unsupported');
    const value = object(await this.request('/state', undefined, signal)), envelope = object(value.sync);
    requireRuntime(envelope.format === sync.format && envelope.version === sync.version, 'state_sync_unsupported');
    return parseRuntimeFrame({ epoch: envelope.epoch, revision: envelope.revision,
      telemetry: parseTelemetry(value.telemetry, caps), events: value.events });
  }
  /** Send one lease-bound command. A network failure has unknown delivery; it is never retried. */
  async command(command: Command, signal?: AbortSignal): Promise<CommandReply> {
    return this.exclusive(async () => {
      const caps = this.negotiated(); requireRuntime(this.session, 'claim_first');
      requireRuntime(['arm','disarm','heartbeat','hold','action'].includes(command.op), 'unsupported_command');
      let payload: Record<string, unknown> = { op: command.op };
      if (command.op === 'action') {
        const action = caps.machine_package?.actions.find(a => a.action_id === command.action_id);
        requireRuntime(action, 'unknown_action');
        const params = command.parameters ?? {};
        requireRuntime(Object.keys(params).length === Object.keys(action.parameters).length, 'invalid_action_parameters');
        for (const [key, value] of Object.entries(params)) {
          const rule = action.parameters[key];
          requireRuntime(rule && Number.isFinite(value) && value >= rule.minimum && value <= rule.maximum, 'invalid_action_parameters');
        }
        payload = { op: 'action', action_id: command.action_id, parameters: structuredClone(params) };
      }
      const lease = object(await this.request('/lease', { session_id: this.session }, signal));
      requireRuntime(typeof lease.lease_id === 'string' && lease.lease_id.length > 0 && Number.isFinite(lease.valid_for_ms) && lease.valid_for_ms > 0, 'invalid_lease');
      requireRuntime(Number.isSafeInteger(this.seq), 'sequence_exhausted');
      const seq = this.seq++;
      const reply = object(await this.request('/command', { ...payload, protocol_version: 2, session_id: this.session, lease_id: lease.lease_id, seq }, signal));
      requireRuntime(reply.accepted === true && reply.ack_seq === seq, 'invalid_acknowledgement');
      const telemetry = parseTelemetry(reply.telemetry, caps);
      requireRuntime(telemetry.ack_seq === seq, 'invalid_acknowledgement');
      if (command.op === 'action') requireRuntime(typeof reply.run_id === 'string' && reply.run_id.length > 0, 'missing_run_id');
      return { accepted: true, ack_seq: seq, telemetry, ...(reply.run_id ? { run_id: reply.run_id } : {}) };
    });
  }
  /** Explicitly retire this owned runtime and ask its configured Rust adapter to detach. No retry. */
  async detachScene(request: Record<string, unknown>): Promise<unknown> {
    return this.exclusive(async () => {
      this.negotiated(); requireRuntime(this.session, 'claim_first');
      const reply = await this.request('/scene-detach', {...request, session_id:this.session});
      requireRuntime(object(reply).detached === true, 'detach_unconfirmed');
      this.session = undefined;
      return reply;
    });
  }
  /** Read the upstream execution receipt, independently of the acknowledgement. */
  async actionStatus(runId: string, signal?: AbortSignal): Promise<ActionReceipt> {
    const caps = this.negotiated(); requireRuntime(typeof runId === 'string' && runId.length > 0, 'invalid_run_id');
    const receipt = parseActionReceipt(await this.request('/actions/' + encodeURIComponent(runId), undefined, signal), runId);
    requireRuntime(caps.machine_package?.actions.some(a => a.action_id === receipt.action_id), 'unknown_action');
    requireRuntime(receipt.feedback_source === (caps.definition.backend === 'virtual' ? 'simulated' : 'measured'), 'invalid_provenance');
    return receipt;
  }
  /** Hold the entire owned machine. v2 has no run-scoped cancellation; read its receipt afterward. */
  async cancel(signal?: AbortSignal): Promise<CommandReply> { return this.command({ op: 'hold' }, signal); }
  /** Release ownership and disarm upstream. Failed release retains the session for an explicit retry. */
  async release(signal?: AbortSignal): Promise<void> {
    return this.exclusive(async () => {
      if (!this.session) return;
      const reply = object(await this.request('/release', { session_id: this.session }, signal));
      requireRuntime(reply.released === true, 'release_not_confirmed'); this.session = undefined;
    });
  }
  /** Abort local I/O only. Call release first; disposal cannot promise a remote stop. */
  dispose(): void {
    this.closed = true; this.session = undefined; this.caps = undefined;
    for (const controller of this.pending) controller.abort(new RuntimeError('client_disposed'));
    this.pending.clear();
  }
}

/** Create an independent read-only observer; control ownership and heartbeats remain explicit. */
export function observeOpenForma(options: OpenFormaOptions, syncOptions: SyncOptions = {}): RuntimeSynchronizer {
  const client = new OpenFormaClient(options);
  return new RuntimeSynchronizer({
    async connect(signal) {
      const capabilities = await client.connect(signal), sync = capabilities.state_sync;
      requireRuntime(sync?.format === 'forma.control-state' && sync.version === 1 && sync.full_snapshot === true
        && typeof sync.epoch === 'string', 'state_sync_unsupported');
      return {epoch:sync.epoch};
    },
    read: signal => client.stateFrame(signal),
    dispose: () => client.dispose(),
  },syncOptions);
}
