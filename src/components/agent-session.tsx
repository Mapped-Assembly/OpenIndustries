import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Euler, Quaternion, Vector3 } from 'three';
import { RustClient, RustError } from '../sdk/rust';
import { box } from '../lib/embodied-scene';
import type { Vec3 } from '../lib/scene';
import type { Workspace } from '../lib/workspace';
import { WorkspaceViewer } from './workspace-viewer';
import { faultDetails, type AgentFault } from './agent-fault';
import './agent-session.css';

type Choice = { provider: string; model: string };
type History = {
  enabled: boolean;
  sessions: { session_id: string; created: number; objective: string; status: string }[];
};
type Machine = {
  choices: Choice[];
  scene_id: string;
  revision: number;
  objective: string;
  session_id: string | null;
};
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
  fault?: AgentFault;
  declined?: string;
  observation?: Feedback;
};
type Run = {
  choice: Choice;
  archived: boolean;
  history_error: boolean;
  revision: number;
  session_id: string;
  status: string;
  pending?: Action;
  sequence: number;
  elapsed: number;
  failure?: string;
  fault?: AgentFault;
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
export function AgentSession({ client }: { client?: RustClient }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" disabled={!client} onClick={() => setOpen(true)}>
        SO-101 agent
      </button>
      {open && client && createPortal(<Session client={client} close={() => setOpen(false)} />, document.body)}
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
  if (e.fault) return 'Execution stopped · ' + e.fault.code.replaceAll('_', ' ');
  if (e.declined) return 'Closure skipped · ' + e.declined.replaceAll('_', ' ') + '. No motion occurred.';
  if (e.tool === 'checked_gripper') return 'Check gripper command · ' + (e.action ?? '');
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

function Session({ client, close }: { client: RustClient; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null),
    log = useRef<HTMLDivElement>(null);
  const [machine, setMachine] = useState<Machine>();
  const [objective, setObjective] = useState(''),
    [run, setRun] = useState<Run>(),
    [error, setError] = useState('');
  const [lost, setLost] = useState(false);
  const [busy, setBusy] = useState(false),
    [id, setId] = useState<string | null>(null);
  const [choice, setChoice] = useState(0);
  const [connectionAttempt, setConnectionAttempt] = useState(0);
  const [history, setHistory] = useState<History>();
  const [archive, setArchive] = useState<Run>();
  const [frame, setFrame] = useState(0);
  const [events, setEvents] = useState<Entry[]>([]);
  const [message, setMessage] = useState(''),
    [commandError, setCommandError] = useState('');
  const [sent, setSent] = useState<{ sequence: number; action: Action }>();
  const pending =
    run?.pending ?? (sent && run && sent.sequence > run.sequence ? sent.action : undefined);
  const selected = machine?.choices?.[choice];
  const paused = run?.status === 'paused';
  const budget = run?.budget;
  const locked =
    run?.sequence === undefined || busy || lost || !!pending || !run || run.status === 'stopping';
  const active = !archive && !!id && (!run || live(run.status));
  useEffect(() => {
    if (!machine || active) return;
    let current = true;
    client
      .request<History>('/v1/agent/history')
      .then((value) => {
        if (current) setHistory(value);
      })
      .catch(() => {
        if (current) setCommandError('History is unavailable. Live sessions are still usable.');
      });
    return () => {
      current = false;
    };
  }, [client, machine, active, run?.session_id]);

  async function review(sessionId: string) {
    if (!client || busy || active) return;
    setError('');
    if (!sessionId) {
      setArchive(undefined);
      return;
    }
    setBusy(true);
    try {
      const saved = await client.request<Run>('/v1/agent/history/' + encodeURIComponent(sessionId));
      if (!saved.archived || saved.session_id !== sessionId || live(saved.status))
        throw Error('Invalid archived session');
      setFrame(saved.events.length);
      setArchive(saved);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    dialog.current?.showModal();
    setError('');
    let current = true;
    async function connect() {
      const m = await client.request<Machine>('/v1/agent/machine', {});
      if (current) {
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
  }, [client, connectionAttempt]);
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
  }, [events, archive, frame]);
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
    if (!machine || !client || busy || archive || (!stop && !selected)) return;
    setBusy(true);
    setError('');
    try {
      if (stop) await client.request('/v1/agent/sessions/' + id + '/cancel', {});
      else {
        const next = await client.request<Run>('/v1/agent/sessions', {
          scene_id: machine.scene_id,
          revision: machine.revision,
          ...selected,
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
  const displayed = archive ? archive.events.slice(0, frame) : events;
  const shown = archive ?? run;
  const sample = [...displayed].reverse().find((e) => e.observation)?.observation;
  // Scrubbing before the fault shows only information available at that frame.
  const fault = displayed.find((e) => e.fault)?.fault ?? (archive ? undefined : run?.fault);
  const notice = fault && faultDetails(fault, sample?.objects);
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
          {archive
            ? 'Archive · ' + archive.status
            : active && pending && run?.status !== 'stopping'
              ? pending + ' pending'
              : (run?.failure?.replaceAll('_', ' ') ??
                run?.status ??
                (machine ? 'Ready' : error ? 'Connection failed' : 'Connecting'))}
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
              {notice && 'Last displayed measurement · '}
              {sample.time_s.toFixed(3)} s · Body envelopes · Confirmed grasp:{' '}
              {sample.grasped_object ?? 'none'}
            </small>
          )}
        </div>
        <aside>
          {!active && history?.enabled && (
            <label>
              Session history
              <select
                disabled={busy}
                value={archive?.session_id ?? ''}
                onChange={(e) => void review(e.target.value)}
              >
                <option value="">Current workspace</option>
                {history.sessions.map((row) => (
                  <option key={row.session_id} value={row.session_id}>
                    {new Date(row.created).toLocaleString()} · {row.status} ·{' '}
                    {row.objective.slice(0, 64)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {archive ? (
            <>
              <strong>Recorded session · Read only</strong>
              <label>
                Event {frame} of {archive.events.length}
                <input
                  type="range"
                  min={1}
                  max={archive.events.length}
                  value={frame}
                  onChange={(e) => setFrame(Number(e.target.value))}
                />
              </label>
              <button onClick={() => void review('')}>Back to workspace</button>
            </>
          ) : (
            <strong>Agent activity</strong>
          )}
          {shown?.choice && (
            <small>
              {shown.choice.provider} · {shown.choice.model} · Scene revision {shown.revision}
            </small>
          )}
          {notice && (
            <div className="agent-fault" role="alert">
              <strong>{notice.title}</strong>
              <span>{notice.reason}</span>
              {notice.details.map((detail) => <small key={detail}>{detail}</small>)}
            </div>
          )}
          {shown?.history_error && <p role="alert">History could not be saved.</p>}
          {!archive && budget && (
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
            {displayed.map((e, i) => (
              <p key={i} className={e.answer ? 'answer' : e.user || e.objective ? 'question' : ''}>
                {describe(e)}
              </p>
            ))}
          </div>
          {shown?.evaluation?.failures?.length ? (
            <p>Failed checks · {shown.evaluation.failures.join(', ')}</p>
          ) : null}
          {shown?.status === 'failed' && !shown.evaluation && !shown.failure && (
            <p>Session failed before verification. Check the runner and provider configuration.</p>
          )}
          {lost && (
            <small>
              Connection lost. The simulation may still be running. Reopen the agent to reconnect.
            </small>
          )}
          {error && <p role="alert">{error}</p>}
          {!machine && error && (
            <>
              <small>Retry once the workspace service is available. If it was restarted, reload the page.</small>
              <button onClick={() => setConnectionAttempt((attempt) => attempt + 1)}>Retry connection</button>
            </>
          )}
          {!archive && !active && machine && (
            <small>
              Starting a session resets the simulation. Live inference uses the host’s provider account.
            </small>
          )}
          {commandError && <p role="alert">{commandError}</p>}
          {archive ? null : active ? (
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
              {machine &&
                (machine.choices?.length ? (
                  <label>
                    Provider and model
                    <select
                      value={choice}
                      disabled={busy}
                      onChange={(e) => setChoice(Number(e.target.value))}
                    >
                      {machine.choices.map((item, i) => (
                        <option value={i} key={i}>
                          {item.provider} · {item.model}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <small>
                    Set OPENAI_API_KEY and FORMA_OPENAI_MODELS, or OPENROUTER_API_KEY and
                    FORMA_OPENROUTER_MODELS on the host, then restart the workspace.
                  </small>
                ))}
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
                disabled={!machine || !selected || busy || !objective.trim()}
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
