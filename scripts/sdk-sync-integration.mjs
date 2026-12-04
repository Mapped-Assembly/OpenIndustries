/** Installed-package E2E: read-only observation survives a real Python host restart. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile,writeFile,mkdtemp,rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { OpenFormaClient,observeOpenForma,fetchRuntimeTransport } from 'open-industries/openforma';
const directory=await mkdtemp(join(tmpdir(),'oi-sync-e2e-'));
const machines=JSON.parse(await readFile(new URL('./sync-machines.json',import.meta.url),'utf8'));
const files=[];for(const m of machines){const file=join(directory,m.definition.machine_id+'.json');await writeFile(file,JSON.stringify(m));files.push('--machine-package',file);}
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(test){const end=performance.now()+15000;while(!test()){assert.ok(performance.now()<end,'E2E wait timed out: '+JSON.stringify({observers:observers.map(s=>{const v=s.view();return {status:v.status,fresh:v.fresh,errors:v.errors,lastError:v.lastError};}),hostExit:host?.exitCode,stderr:stderr.slice(-8000)}));await pause(10);}}
let host,stderr='',endpoint;const observers=[];let control;
async function start(port){
  host=spawn(process.env.OPENFORMA_CONTROL,['--host','127.0.0.1','--port',String(port),...files],{cwd:directory,env:{...process.env,PYTHONPATH:''},stdio:['ignore','pipe','pipe']});
  stderr='';host.stderr.on('data',d=>{stderr=(stderr+d).slice(-8000);});
  return new Promise((resolve,reject)=>{
    let output='';const timer=setTimeout(()=>reject(Error('host startup: '+stderr)),15000);
    host.once('error',e=>{clearTimeout(timer);reject(e);});host.once('exit',()=>{clearTimeout(timer);reject(Error('host exited: '+stderr));});
    host.stdout.on('data',d=>{output+=d;if(output.includes('\n')){clearTimeout(timer);resolve(JSON.parse(output.split('\n')[0]).endpoint);}});
  });
}
async function stop(){if(host&&host.exitCode===null&&host.signalCode===null){const exited=once(host,'exit');host.kill('SIGKILL');await exited;}}
try{
  endpoint=await start(0);
  let requests=0;
  for(const machine of machines){
    const observer=observeOpenForma({endpoint,machineId:machine.definition.machine_id,timeoutMs:500,transport:async request=>{
      assert.equal(request.method,'GET');assert.equal(request.body,undefined);requests++;return fetchRuntimeTransport(request);
    }},{pollIntervalMs:20,staleAfterMs:150,requestTimeoutMs:500,reconnectDelayMs:30,maxReconnectDelayMs:100,maxReconnectAttempts:100,queueCapacity:2});
    observers.push(observer);observer.start();
  }
  await until(()=>observers.every(s=>s.view().fresh));
  const firstEpoch=observers[0].view().epoch;
  control=new OpenFormaClient({endpoint,machineId:machines[0].definition.machine_id});await control.connect();await control.claim('sync-e2e');await control.command({op:'arm'});
  const ack=await control.command({op:'action',action_id:'position',parameters:{x:10}});
  let receipt;
  for(let i=0;i<100;i++){await control.command({op:'heartbeat'});receipt=await control.actionStatus(ack.run_id);if(receipt.status!=='running')break;await pause(30);}
  assert.equal(receipt.status,'completed');await until(()=>observers[0].view().telemetry.axes.x.simulated===10);
  assert.equal(observers[0].view().telemetry.axes.x.measured,null);
  await control.command({op:'action',action_id:'position',parameters:{x:-80}});
  await stop();control.dispose();
  await until(()=>observers.every(s=>!s.view().fresh));
  assert.ok(observers[0].view().telemetry);assert.ok(observers[0].view().errors>0);
  endpoint=await start(new URL(endpoint).port);
  await until(()=>observers.every(s=>s.view().fresh&&s.view().epoch!==firstEpoch));
  for(const observer of observers){
    assert.equal(observer.view().telemetry.state,'DISARMED');assert.equal(observer.view().telemetry.owner,null);
    assert.ok(observer.view().droppedUpdates>0);observer.dispose();
  }
  const stoppedRequests=requests;await pause(100);assert.equal(requests,stoppedRequests);
  assert.ok(observers.every(s=>s.view().status==='disposed'));
  console.log('PASS installed sync E2E: two machines, authoritative feedback, bounded slow consumers, real host kill/restart, new epochs, no automatic claim/arm, no requests after disposal');
}finally{for(const s of observers)s.dispose();control?.dispose();await stop();await rm(directory,{recursive:true,force:true});}
