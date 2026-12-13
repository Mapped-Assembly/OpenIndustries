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
type Entry = {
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
  const active = !!id && (!run || ['running', 'stopping'].includes(run.status));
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
        if (!['running', 'stopping'].includes(next.status)) return;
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
        <span role="status">{run?.status ?? (machine ? 'Ready' : 'Connecting')}</span>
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
          <div role="log" ref={log}>
            {events.map((e, i) => (
              <p key={i}>
                {e.objective
                  ? 'You · ' + e.objective
                  : e.tool
                    ? [e.tool.replaceAll('_', ' '), e.action].filter(Boolean).join(' · ')
                    : e.ok === false
                      ? 'Runtime rejected request'
                      : e.observation
                        ? 'Measured at ' +
                          e.observation.time_s.toFixed(2) +
                          ' s · TCP (mm) ' +
                          e.observation.tcp_scene_m.map((v) => Math.round(v * 1000)).join(', ')
                        : e.receipt || 'Received'}
              </p>
            ))}
          </div>
          {run?.evaluation?.failures?.length ? (
            <p>Failed checks · {run.evaluation.failures.join(', ')}</p>
          ) : null}
          {run?.status === 'failed' && !run.evaluation && (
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
          <label>
            Objective
            <textarea
              rows={4}
              disabled={active || busy}
              value={objective}
              onChange={(e) => setObjective(e.target.value)}
            />
          </label>
          {machine && objective.trim() !== machine.objective && (
            <small>Custom objectives run without a verified goal check.</small>
          )}
          <button
            disabled={!machine || busy || (!active && !objective.trim()) || run?.status === 'stopping'}
            onClick={() => void submit(active)}
          >
            {active ? 'Stop' : 'Start session'}
          </button>
        </aside>
      </section>
    </dialog>
  );
}
