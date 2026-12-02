import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RuntimeSynchronizer, parseRuntimeFrame, type RuntimeFrame, type RuntimeSource } from '../../src/sdk/runtime';
import { observeOpenForma } from '../../src/sdk/openforma';

const pause = (ms:number) => new Promise(resolve=>setTimeout(resolve,ms));
/** Bound every test wait so a polling regression fails instead of hanging. */
async function until(predicate:()=>boolean):Promise<void> {
  const end=performance.now()+2000;
  while(!predicate()){assert.ok(performance.now()<end,'condition timed out');await pause(2);}
}
/** Minimal full simulated frame, without fabricated action completion. */
function frame(revision:number,epoch='a',event=revision):RuntimeFrame {
  return {epoch,revision,telemetry:{protocol_version:2,machine_id:'fixture',backend:'virtual',state:'DISARMED',ack_seq:null,uptime_ms:revision,
    axes:{x:{unit:'mm',commanded:null,target:null,simulated:null,measured:null}}},events:[{id:event,uptime_ms:revision}]};
}
const fast={pollIntervalMs:5,staleAfterMs:50,requestTimeoutMs:80,reconnectDelayMs:5,maxReconnectDelayMs:10,queueCapacity:3};

test('orders full frames, ignores duplicate/out-of-order data, preserves copies and reports event gaps',async()=>{
  let revision=0;
  const updates=[frame(2),frame(2),frame(1),frame(4,'a',30)];
  const source:RuntimeSource={connect:async()=>({epoch:'a'}),read:async()=>updates[revision++]??frame(revision+2,'a',revision+30),dispose(){}};
  const sync=new RuntimeSynchronizer(source,fast);sync.start();
  try {
    await until(()=>sync.view().revision!>=4);
    assert.equal(sync.view().discardedFrames,2);assert.ok(sync.view().eventGaps>=1);
    const copy=sync.view();copy.telemetry!.state='FAULT';assert.equal(sync.view().telemetry!.state,'DISARMED');
    assert.ok(sync.view().fresh);assert.ok(sync.view().droppedUpdates>0);
    let count=0;sync.stop();for await(const update of sync){count++;assert.equal(update.fresh,false);}assert.equal(count,1);
  }finally{sync.dispose();}
});

test('disconnect is stale, reconnect negotiates restart epoch and never applies an old epoch',async()=>{
  let epoch='a',revision=0,offline=false,connections=0,wrong=false;
  const sync=new RuntimeSynchronizer({connect:async()=>{connections++;if(offline)throw Error('offline');return {epoch};},
    read:async()=>{if(offline)throw Error('offline');return frame(++revision,wrong?'a':epoch);},dispose(){}},fast);
  sync.start();try{
    await until(()=>sync.view().fresh);offline=true;
    await until(()=>sync.view().status==='reconnecting');assert.equal(sync.view().fresh,false);assert.ok(sync.view().telemetry);
    epoch='b';revision=0;wrong=true;offline=false;
    await until(()=>sync.view().lastError?.code==='runtime_epoch_changed');assert.equal(sync.view().epoch,'a');assert.equal(sync.view().fresh,false);
    wrong=false;await until(()=>sync.view().epoch==='b'&&sync.view().fresh);assert.ok(connections>=3);assert.ok(sync.view().errors>=2);
  }finally{sync.dispose();}
});

test('slow consumers stay bounded and observers never require a render callback',async()=>{
  let revision=0;
  const sync=new RuntimeSynchronizer({connect:async()=>({epoch:'a'}),read:async()=>frame(++revision),dispose(){}},{...fast,queueCapacity:2});
  sync.start();try{
    await until(()=>revision>=12);assert.ok(sync.view().droppedUpdates>=10);
    const a=await sync.next(),b=await sync.next();assert.ok(b.value.revision>a.value.revision);
    sync.stop();assert.equal((await sync.next()).value.status,'stopped');assert.equal((await sync.next()).done,true);
  }finally{sync.dispose();}
});

test('timeouts and stale status are observable; stop/dispose abort and suppress late responses',async()=>{
  let reads=0,resolveLate:((v:RuntimeFrame)=>void)|undefined,aborted=false,disposed=0;
  const sync=new RuntimeSynchronizer({connect:async()=>({epoch:'a'}),read:async signal=>{
    if(++reads===1)return frame(1);
    signal.addEventListener('abort',()=>{aborted=true;},{once:true});return new Promise(resolve=>{resolveLate=resolve;});
  },dispose(){disposed++;}},{...fast,staleAfterMs:15,requestTimeoutMs:40,maxReconnectAttempts:0});
  sync.start();await until(()=>sync.view().status==='stale');assert.equal(sync.view().fresh,false);
  await until(()=>sync.view().status==='failed');assert.equal(sync.view().lastError?.code,'observation_timeout');assert.ok(aborted);
  resolveLate!(frame(999));await pause(10);assert.equal(sync.view().revision,1);
  sync.dispose();sync.dispose();assert.equal(disposed,1);assert.equal((await sync.next()).done,true);
  assert.throws(()=>sync.start(),/disposed/);
});

test('stopping an inflight request and restarting cannot publish the previous generation',async()=>{
  let resolveOld:((v:RuntimeFrame)=>void)|undefined,reads=0;
  const sync=new RuntimeSynchronizer({connect:async()=>({epoch:'a'}),read:async()=>{
    if(++reads===1)return new Promise(resolve=>{resolveOld=resolve;});return frame(reads);
  },dispose(){}},fast);
  sync.start();await until(()=>reads===1);sync.stop();sync.start();
  try{await until(()=>sync.view().fresh);resolveOld!(frame(999));await pause(10);assert.ok(sync.view().revision!<999);}
  finally{sync.dispose();}
});

test('invalid frames fail closed; disposal resolves waiting iteration and retries are bounded',async()=>{
  assert.throws(()=>parseRuntimeFrame({...frame(1),revision:NaN}));
  assert.throws(()=>parseRuntimeFrame({...frame(1),events:[{id:2,uptime_ms:1},{id:1,uptime_ms:1}]}));
  let connects=0;
  const sync=new RuntimeSynchronizer({connect:async()=>{connects++;throw Error('broken');},read:async()=>frame(1),dispose(){}},{...fast,maxReconnectAttempts:2});
  sync.start();await until(()=>sync.view().status==='failed');assert.equal(connects,3);sync.dispose();
  const waiting=new RuntimeSynchronizer({connect:async()=>({epoch:'a'}),read:async()=>frame(1),dispose(){}},fast);
  const pending=waiting.next();waiting.dispose();assert.equal((await pending).done,true);
});

test('OpenForma observer negotiates the envelope using only GETs and no ownership credentials',async()=>{
  const calls:string[]=[];let revision=0;
  const caps={protocol_version:2,state_sync:{format:'forma.control-state',version:1,full_snapshot:true,epoch:'a'},
    definition:{format:'forma.control-definition',version:1,machine_id:'fixture',backend:'virtual',axes:[{axis_id:'x',unit:'mm',minimum:-1,maximum:1}],timing:{heartbeat_ms:200,lease_ms:500,link_loss_ms:1000}},machine_package:null};
  const sync=observeOpenForma({endpoint:'http://localhost:1',machineId:'fixture',transport:async r=>{
    calls.push(r.method+' '+r.url);assert.equal(r.body,undefined);
    if(r.url.endsWith('/capabilities'))return caps;
    const f=frame(++revision);return {sync:{format:'forma.control-state',version:1,epoch:f.epoch,revision:f.revision},telemetry:f.telemetry,events:f.events};
  }},fast);
  sync.start();try{await until(()=>sync.view().revision!>=2);assert.ok(calls.every(s=>s.startsWith('GET ')));}
  finally{sync.dispose();}
});

test('discard notifications do not redeliver events from the last accepted frame',async()=>{
  let reads=0;
  const sync=new RuntimeSynchronizer({connect:async()=>({epoch:'a'}),read:async()=>frame(++reads<3?1:2),dispose(){}},fast);
  sync.start();const events:number[]=[];
  try{
    for await(const view of sync){events.push(...view.events.map(e=>e.id));if(view.revision===2)break;}
    assert.deepEqual(events,[1,2]);
  }finally{sync.dispose();}
});
