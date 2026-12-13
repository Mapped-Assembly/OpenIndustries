import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Euler, Quaternion, Vector3 } from 'three';
import { RustClient, RustError } from '../sdk/rust';
import { box } from '../lib/embodied-scene';
import type { Vec3 } from '../lib/scene';
import type { Workspace } from '../lib/workspace';
import { WorkspaceViewer } from './workspace-viewer';
import './agent-session.css';

type Machine = { scene_id: string; revision: number; objective: string; session_id: string | null };
type Body = {
  name: string;
  body_origin_scene_m: Vec3;
  dimensions_xyz_m: Vec3;
  rotation_scene_xyzw: [number, number, number, number];
};
type Feedback = {
  time_s: number;
  objects: Record<string, Body>;
  grasped_object: string | null;
  tcp_scene_m: Vec3;
};
type Action = 'ask' | 'revise' | 'pause' | 'resume';
type Entry = {
  user?: { action: Action; text: string };
  ack?: Action;
  interrupted?: Action;
  answer?: string;
  objective?: string;
  tool?: string;
  action?: string;
  ok?: boolean;
  receipt?: string;
  observation?: Feedback;
};
type Run = {
  session_id: string;
  status: string;
  pending?: Action;
  sequence: number;
  elapsed: number;
  failure?: string;
  budget?: {
    requests: number;
    tools: number;
    tokens: number;
    mutations: number;
    allocation?: { estimated_cost_usd: number; allocation_usd: number };
    limits: {
      requests: number;
      tools: number;
      mutations: number;
      reported_tokens: number;
      wall_seconds: number;
    };
  };
  events: Entry[];
  cursor: number;
  evaluation?: { failures?: string[] };
};
const colors: Record<string, Vec3> = {
  blue: [0.12, 0.35, 0.9],
  purple: [0.6, 0.23, 0.8],
  orange: [1, 0.45, 0.1],
  green: [0.16, 0.65, 0.4],
};

/** The scope provides body envelopes in Y-up scene coordinates. Never solve robot joints locally. */
export function measuredWorkspace(sample: Feedback): Workspace {
  const items = Object.entries(sample.objects).map(([id, body]) => {
    const [x, y, z] = body.dimensions_xyz_m;
    const asset = box(id, [x, z, y], colors[body.name.split(' ')[0]] ?? [0.48, 0.58, 0.7], id, {
      evidence: 'Measured body envelope',
    });
    const q = new Quaternion(...body.rotation_scene_xyzw);
    const position = new Vector3(...asset.originOffset)
      .applyQuaternion(q)
      .add(new Vector3(...body.body_origin_scene_m))
      .toArray() as Vec3;
    const rotation = new Euler()
      .setFromQuaternion(q)
      .toArray()
      .slice(0, 3)
      .map((v) => (Number(v) * 180) / Math.PI) as Vec3;
    return { id, name: body.name, asset, position, rotation, visible: true };
  });
  return { room: [1, 1, 1], items, animation: { duration: 0, loop: false, tracks: [] } };
}

/** Open a separate simulation view so agent feedback never overwrites editor transforms. */
export function AgentSession({ endpoint, disabled }: { endpoint: string; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" disabled={disabled} onClick={() => setOpen(true)}>
        SO-101 agent
      </button>
      {open && createPortal(<Session endpoint={endpoint} close={() => setOpen(false)} />, document.body)}
    </>
  );
}

const live = (state: string) => ['running', 'paused', 'stopping'].includes(state);

function describe(e: Entry) {
  if (e.user)
    return (
      'You · ' + (e.user.action === 'revise' ? 'New objective · ' : '') + (e.user.text || e.user.action)
    );
  if (e.interrupted) return 'Session ended before acknowledgement · ' + e.interrupted;
  if (e.ack)
    return e.answer
      ? 'Agent · ' + e.answer
      : {
          pause: 'Paused at a step boundary',
          revise: 'Objective updated. Resume to replan.',
          resume: 'Resumed · refreshing the plan',
          ask: 'Question received',
        }[e.ack];
  if (e.objective) return 'You · ' + e.objective;
  if (e.tool) return [e.tool.replaceAll('_', ' '), e.action].filter(Boolean).join(' · ');
  if (e.ok === false) return 'Runtime rejected request';
  if (e.observation)
    return (
      'Measured at ' +
      e.observation.time_s.toFixed(2) +
      ' s · TCP (mm) ' +
      e.observation.tcp_scene_m.map((v) => Math.round(v * 1000)).join(', ')
    );
  return e.receipt || 'Received';
}

function Session({ endpoint, close }: { endpoint: string; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null),
    log = useRef<HTMLDivElement>(null);
  const [client, setClient] = useState<RustClient>(),
    [machine, setMachine] = useState<Machine>();
  const [objective, setObjective] = useState(''),
    [run, setRun] = useState<Run>(),
    [error, setError] = useState('');
  const [lost, setLost] = useState(false);
  const [busy, setBusy] = useState(false),
    [id, setId] = useState<string | null>(null);
  const [events, setEvents] = useState<Entry[]>([]);
  const [message, setMessage] = useState(''),
    [commandError, setCommandError] = useState('');
  const [sent, setSent] = useState<{ sequence: number; action: Action }>();
  const pending =
    run?.pending ?? (sent && run && sent.sequence > run.sequence ? sent.action : undefined);
  const paused = run?.status === 'paused';
  const budget = run?.budget;
  const locked =
    run?.sequence === undefined || busy || lost || !!pending || !run || run.status === 'stopping';
  const active = !!id && (!run || live(run.status));
  useEffect(() => {
    dialog.current?.showModal();
    let current = true;
    async function connect() {
      const api = new RustClient(endpoint);
      const m = await api.request<Machine>('/v1/agent/machine', {});
      if (current) {
        setClient(api);
        setMachine(m);
        setObjective(m.objective);
        setId(m.session_id);
      }
    }
    void connect().catch((e) => {
      if (current) setError(e.message);
    });
    return () => {
      current = false;
    };
  }, [endpoint]);
  useEffect(() => {
    if (!client || !id) return;
    let current = true,
      cursor = 0,
      timer: number;
    async function poll() {
      try {
        const next = await client!.request<Run>('/v1/agent/sessions/' + id + '?after=' + cursor);
        if (!current) return;
        if (next.events.length) setEvents((previous) => [...previous, ...next.events]);
        cursor = next.cursor;
        setLost(false);
        setRun(next);
        setError('');
        if (!live(next.status)) return;
      } catch (e) {
        if (!current) return;
        setError((e as Error).message);
        setLost(true);
        if (e instanceof RustError && e.status === 404) return;
      }
      timer = window.setTimeout(poll, 300);
    }
    void poll();
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [client, id]);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [events]);
  async function send(action: Action) {
    if (!client || !run || locked) return;
    const text = action === 'ask' || action === 'revise' ? message.trim() : '';
    const sequence = run.sequence + 1;
    setBusy(true);
    setCommandError('');
    try {
      await client.request('/v1/agent/sessions/' + id + '/control', { sequence, action, text });
      setSent({ sequence, action });
      if (text) setMessage('');
    } catch (e) {
      setCommandError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function submit(stop: boolean) {
    if (!machine || !client || busy) return;
    setBusy(true);
    setError('');
    try {
      if (stop) await client.request('/v1/agent/sessions/' + id + '/cancel', {});
      else {
        const next = await client.request<Run>('/v1/agent/sessions', {
          scene_id: machine.scene_id,
          revision: machine.revision,
          objective,
        });
        setEvents([]);
        setSent(undefined);
        setMessage('');
        setCommandError('');
        setRun(next);
        setId(next.session_id);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const sample = [...events].reverse().find((e) => e.observation)?.observation;
  const workspace = useMemo(() => sample && measuredWorkspace(sample), [sample]);
  return (
    <dialog
      className="agent-session"
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        if (!active && !busy) close();
      }}
    >
      <header>
        <strong>SO-101 · Simulation</strong>
        <span role="status">
          {active && pending && run?.status !== 'stopping'
            ? pending + ' pending'
            : (run?.failure?.replaceAll('_', ' ') ?? run?.status ?? (machine ? 'Ready' : 'Connecting'))}
        </span>
        {active && (
          <>
            <button disabled={locked} onClick={() => void send(paused ? 'resume' : 'pause')}>
              {paused ? 'Resume' : 'Pause'}
            </button>
            <button
              className="stop"
              disabled={busy || run?.status === 'stopping'}
              onClick={() => void submit(true)}
            >
              Stop
            </button>
          </>
        )}
        <button disabled={(active && !lost) || busy} onClick={close}>
          {lost ? 'Disconnect' : 'Close'}
        </button>
      </header>
      <section>
        <div className="agent-stage">
          {workspace ? (
            <WorkspaceViewer
              workspace={workspace}
              selected={-1}
              selectedPart={-1}
              time={null}
              focus={0}
              focusSelection={false}
              overview={{ position: [0.48, 0.36, 0.46], target: [0.21, 0.07, 0] }}
              region={null}
              onSelect={() => {}}
            />
          ) : (
            <p>Measured poses will appear after the first observation.</p>
          )}
          {sample && (
            <small>
              {sample.time_s.toFixed(2)} s · Body envelopes · Confirmed grasp:{' '}
              {sample.grasped_object ?? 'none'}
            </small>
          )}
        </div>
        <aside>
          <strong>Agent activity</strong>
          {budget && (
            <div className="agent-budget">
              <span>
                {budget.requests}/{budget.limits.requests} requests · {budget.tokens.toLocaleString()}/
                {budget.limits.reported_tokens.toLocaleString()} tokens
              </span>
              <span>
                {Math.max(0, budget.limits.tools - budget.tools)} tools ·{' '}
                {Math.max(0, budget.limits.mutations - budget.mutations)} changes ·{' '}
                {Math.max(0, budget.limits.wall_seconds - run!.elapsed)} s left
              </span>
              {budget.allocation && (
                <span>
                  Estimated ${budget.allocation.estimated_cost_usd.toFixed(3)} of $
                  {budget.allocation.allocation_usd}
                </span>
              )}
            </div>
          )}
          <div role="log" ref={log}>
            {events.map((e, i) => (
              <p key={i} className={e.answer ? 'answer' : e.user || e.objective ? 'question' : ''}>
                {describe(e)}
              </p>
            ))}
          </div>
          {run?.evaluation?.failures?.length ? (
            <p>Failed checks · {run.evaluation.failures.join(', ')}</p>
          ) : null}
          {run?.status === 'failed' && !run.evaluation && !run.failure && (
            <p>Session failed before verification. Check the runner and provider configuration.</p>
          )}
          {lost && (
            <small>
              Connection lost. The simulation may still be running. Reopen the agent to reconnect.
            </small>
          )}
          {error && <p role="alert">{error}</p>}
          {!active && machine && (
            <small>
              Starting a session resets the simulation. Live inference uses the host’s provider account.
            </small>
          )}
          {commandError && <p role="alert">{commandError}</p>}
          {active ? (
            <>
              <label>
                Message
                <textarea
                  rows={2}
                  value={message}
                  disabled={busy}
                  maxLength={4096}
                  placeholder={
                    paused ? 'Ask a question or give a new objective' : 'Ask about the measured state'
                  }
                  onChange={(e) => setMessage(e.target.value)}
                />
              </label>
              <div className="agent-actions">
                <button disabled={locked || !message.trim()} onClick={() => void send('ask')}>
                  Ask
                </button>
                {paused && (
                  <button disabled={locked || !message.trim()} onClick={() => void send('revise')}>
                    Update objective
                  </button>
                )}
              </div>
              <small>
                {paused
                  ? 'The clock continues while paused. A new objective replaces the old one and has no verified goal check.'
                  : 'Pause to change the objective. Questions use the same inference budget.'}
              </small>
            </>
          ) : (
            <>
              <label>
                Objective
                <textarea
                  rows={4}
                  disabled={busy}
                  value={objective}
                  onChange={(e) => setObjective(e.target.value)}
                />
              </label>
              {machine && objective.trim() !== machine.objective && (
                <small>Custom objectives run without a verified goal check.</small>
              )}
              <button
                disabled={!machine || busy || !objective.trim()}
                onClick={() => void submit(false)}
              >
                Start session
              </button>
            </>
          )}
        </aside>
      </section>
    </dialog>
  );
}
