import { OpenFormaClient, observeOpenForma } from 'open-industries/openforma';
import { createViewport } from 'open-industries/renderer';
import { parseAsset } from 'open-industries/assets';
import { emptyWorkspace, appendAssets, serializeScene, loadScene } from 'open-industries/scene';
import { Matrix4, Euler } from 'three';

const byId = id => document.getElementById(id);
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const basis = new Matrix4().set(1,0,0,0, 0,0,1,0, 0,-1,0,0, 0,0,0,1);
const inverse = basis.clone().invert();
let client, capabilities, observer, viewport, documentCase, assets, busy = false, loadGeneration = 0;
const evidence = { samples: [], receipts: [], errors: [], commandAttempts: [], transitions: [] };
let latest = null, lastRendered = null;

/** Reject ambiguous scene bindings before rendering or accepting task execution. */
export function validateMappings(doc, caps, telemetry) {
  const entities = new Set(), bodies = new Set();
  const declaredBodies = new Set(caps.definition.axes.flatMap(axis => axis.joint?.body_ids ?? []));
  const native = telemetry.execution?.details;
  if (native?.provenance !== 'simulated-ground-truth' || native.configuration_sha256 !== doc.configuration_sha256)
    throw new Error('Native simulation identity/provenance mismatch');
  if (doc.mappings.length !== doc.assets.length) throw new Error('Incomplete entity mappings');
  for (const binding of doc.mappings) {
    if (entities.has(binding.entityId) || bodies.has(binding.bodyIndex)
        || !doc.assets.some(asset => asset.id === binding.entityId)
        || !declaredBodies.has(binding.bodyName)
        || !native.bodies.some(body => body.index === binding.bodyIndex)
        || !native.body_position_mm[binding.bodyName]) throw new Error('Invalid entity mapping');
    // Native diagnostic indices are tied to the hash-pinned model, and name/position
    // must agree. Static declarations are never used as moving world poses.
    const observed = native.bodies.find(body => body.index === binding.bodyIndex);
    const named = native.body_position_mm[binding.bodyName];
    if (observed.position_mm.some((v, i) => Math.abs(v - named[['x','y','z'][i]]) > 1e-8))
      throw new Error('Body identity mismatch');
    entities.add(binding.entityId); bodies.add(binding.bodyIndex);
  }
}

/** Project native world body transforms into the renderer's Y-up metre convention. */
function frame(view) {
  validateMappings(documentCase, capabilities, view.telemetry);
  const native = view.telemetry.execution.details;
  return { sceneId: documentCase.id, revision: `${view.epoch}:${view.revision}`, room: [1,1,1],
    instances: documentCase.mappings.map(binding => {
      const body = native.bodies.find(value => value.index === binding.bodyIndex), r = body.rotation;
      if (!Array.isArray(r) || r.length !== 9 || !r.every(Number.isFinite)) throw new Error('Invalid body rotation');
      const matrix = new Matrix4().set(r[0],r[1],r[2],0,r[3],r[4],r[5],0,r[6],r[7],r[8],0,0,0,0,1);
      const angles = new Euler().setFromRotationMatrix(basis.clone().multiply(matrix).multiply(inverse), 'XYZ');
      const [x,y,z] = body.position_mm;
      return { id:binding.entityId, asset:assets.get(binding.entityId), pose:{position:[x/1000,z/1000,-y/1000],
        rotation:[angles.x,angles.y,angles.z].map(value=>value*180/Math.PI), visible:true, parts:{}} };
    }) };
}

/** Record only actual transport attempts; observation never calls this function. */
async function command(value) {
  evidence.commandAttempts.push({ at:performance.now(), ...value });
  return client.command(value);
}

/** Replace a read-only observation session without claiming or arming a machine. */
async function load(id) {
  if (busy) throw new Error('Task is running');
  byId('cases').value=id;
  const generation = ++loadGeneration;
  observer?.dispose(); client?.dispose(); viewport?.dispose(); viewport = null; lastRendered = null;
  latest = null; byId('run').disabled = true;
  documentCase = await (await fetch(`/${id}/case.json`)).json();
  // Roundtrip through the public scene API, using exact bundled geometry.
  const workspace = await loadScene(serializeScene(appendAssets(emptyWorkspace(), documentCase.assets.map(parseAsset))));
  assets = new Map(workspace.items.map(item => [item.asset.id,item.asset]));
  client = new OpenFormaClient({endpoint:location.origin,machineId:id,timeoutMs:1500});
  capabilities = await client.connect();
  validateMappings(documentCase, capabilities, await client.snapshot());
  observer = observeOpenForma({endpoint:location.origin,machineId:id},
    {pollIntervalMs:40,staleAfterMs:300,requestTimeoutMs:700,reconnectDelayMs:100,maxReconnectDelayMs:500,maxReconnectAttempts:40});
  observer.start();
  const source = observer;
  (async () => {
    for await (const view of source) {
      if (generation !== loadGeneration) break;
      latest = view;
      evidence.transitions.push({at:performance.now(),case:id,status:view.status,fresh:view.fresh,epoch:view.epoch});
      byId('status').textContent = `${id}: ${view.status}${view.fresh ? '' : ' — retained state is stale'}`;
      byId('run').disabled = busy || !view.fresh;
      if (!view.fresh || view.revision === null || `${view.epoch}:${view.revision}` === lastRendered) continue;
      try {
        const start = performance.now(), next = frame(view);
        if (!viewport) { viewport = createViewport(byId('viewport'),next); viewport.setCamera([.5,.4,.65],[.04,.15,0]); }
        else viewport.setFrame(next);
        const end = performance.now();
        evidence.samples.push({case:id,epoch:view.epoch,revision:view.revision,at:end,renderSubmitMs:end-start,
          receivedToRenderMs:Date.now()-view.receivedAt,axes:view.telemetry.axes,
          simulationTimeS:view.telemetry.execution.details.time_s,
          nativeBodies:view.telemetry.execution.details.bodies,
          poses:next.instances.map(i=>({id:i.id,...i.pose}))});
        if (evidence.samples.length > 20000) evidence.samples.shift();
        lastRendered = next.revision;
        byId('state').textContent = JSON.stringify({state:view.telemetry.state,revision:view.revision,
          provenance:view.telemetry.execution.details.provenance,axes:view.telemetry.axes},null,2);
      } catch (error) { evidence.errors.push(String(error)); byId('status').textContent=String(error); byId('run').disabled=true; }
    }
  })().catch(error => evidence.errors.push(String(error)));
}

/** Dispatch a JSON sequence; the runtime alone decides whether each step completed. */
async function run() {
  if (busy || !latest?.fresh) throw new Error('Fresh observation required');
  busy=true; byId('run').disabled=true;
  const epoch=latest.epoch;
  try {
    validateMappings(documentCase,capabilities,latest.telemetry);
    await client.claim('independent-consumer');
    await command({op:'arm'});
    for (const step of documentCase.task.steps) {
      if (!latest?.fresh || latest.epoch !== epoch) throw new Error('Observation lost; explicit restart required');
      const startedAt=performance.now();
      const ack=await command({op:'action',...step});
      const deadline=performance.now()+15000;
      let receipt;
      do {
        if (!latest?.fresh || latest.epoch !== epoch) throw new Error('Observation lost; execution outcome unknown');
        if (performance.now()>deadline) throw new Error('Receipt deadline exceeded');
        await command({op:'heartbeat'});
        receipt=await client.actionStatus(ack.run_id);
        if (receipt.status==='running') await delay(40);
      } while (receipt.status==='running');
      evidence.receipts.push({case:documentCase.id,observedDurationMs:performance.now()-startedAt,...receipt});
      byId('receipts').textContent=JSON.stringify(evidence.receipts,null,2);
      if (receipt.status!=='completed') throw new Error(`Action ${receipt.status}: ${receipt.reason}`);
    }
    await command({op:'disarm'});
    await client.release();
  } catch (error) {
    evidence.errors.push(String(error));
    // Best effort stop, never retry an action with ambiguous acknowledgement.
    try { await command({op:'hold'}); await client.release(); } catch { /* watchdog remains authoritative */ }
    throw error;
  } finally { busy=false; byId('run').disabled=!latest?.fresh; }
}

const index=await (await fetch('/cases.json')).json();
for (const item of index) byId('cases').add(new Option(item.id,item.id));
byId('load').onclick=()=>load(byId('cases').value).catch(error=>{byId('status').textContent=String(error);});
byId('run').onclick=()=>run().catch(error=>{byId('status').textContent=String(error);});
byId('export').onclick=()=>{
  const url=URL.createObjectURL(new Blob([JSON.stringify(evidence,null,2)],{type:'application/json'}));
  const a=document.createElement('a'); a.href=url; a.download='consumer-evidence.json'; a.click(); URL.revokeObjectURL(url);
};
window.benchmark={load,run,evidence,get view(){return latest;},get doc(){return documentCase;},get client(){return client;},get capabilities(){return capabilities;},
  validateMappings,capture:()=>Array.from(viewport.capture(160,120).rgba)};
await load(index[0].id);

window.addEventListener('pagehide',()=>{observer?.dispose();client?.dispose();viewport?.dispose();});
