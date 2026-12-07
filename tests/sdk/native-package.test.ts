import assert from 'node:assert/strict';
import {test} from 'node:test';
import {RustClient,RustError} from '../../src/sdk/rust';

const identity={version:'1',workspace_id:'workspace-id',session_id:'session-id'};
const json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});

test('native transfer keeps the binary package, identity headers and revision precondition',async t=>{
  const requests:{path:string;init?:RequestInit}[]=[];
  const bytes=new Uint8Array([80,75,3,4,0,255]);const file=new Blob([bytes]);
  t.mock.method(globalThis,'fetch',async(input:RequestInfo|URL,init?:RequestInit)=>{
    const path=new URL(String(input)).pathname;requests.push({path,init});
    if(path==='/health')return json({identity});
    const headers=new Headers(init?.headers);
    assert.equal(headers.get('X-Forma-Workspace'),identity.workspace_id);
    assert.equal(headers.get('X-Forma-Session'),identity.session_id);
    if(path==='/v1/capabilities')return json({scene_packages:{schema:'forma.scene-package/1',enabled:true}});
    if(path==='/v1/scene-packages/import'){
      assert.equal(init?.body,file);assert.equal(headers.get('Content-Type'),'application/zip');
      return json({scene_id:'factory',revision:17,manufacturing_files:7});
    }
    assert.equal(path,'/v1/scenes/factory/package');
    assert.deepEqual(JSON.parse(String(init?.body)),{expected_scene_revision:17});
    return new Response(bytes,{headers:{'Content-Type':'application/zip'}});
  });
  const client=new RustClient('http://127.0.0.1:12345');
  assert.deepEqual(await client.importPackage(file),{scene_id:'factory',revision:17,manufacturing_files:7});
  assert.deepEqual(new Uint8Array(await (await client.exportPackage('factory',17)).arrayBuffer()),bytes);
  assert.equal(requests.filter(r=>r.path==='/health').length,1);
});

test('older service cannot silently fall back to lossy OI JSON',async t=>{
  let writes=0;
  t.mock.method(globalThis,'fetch',async(input:RequestInfo|URL,init?:RequestInit)=>{
    if(init?.method==='POST')writes++;
    return json(new URL(String(input)).pathname==='/health'?{identity}:{});
  });
  const client=new RustClient('http://127.0.0.1:12345');
  await assert.rejects(client.exportPackage('factory',0),/does not support native scene packages/);
  await assert.rejects(client.importPackage(new Blob()),/does not support native scene packages/);
  assert.equal(writes,0);
});

test('import refuses oversized data and preserves service conflict errors',async t=>{
  let uploads=0;
  t.mock.method(globalThis,'fetch',async(input:RequestInfo|URL)=>{
    const path=new URL(String(input)).pathname;
    if(path==='/health')return json({identity});
    if(path==='/v1/capabilities')return json({scene_packages:{schema:'forma.scene-package/1',enabled:true}});
    uploads++;return json({error:{code:'WORKSPACE_NOT_EMPTY',message:'Use a fresh workspace'}},409);
  });
  const client=new RustClient('http://127.0.0.1:12345');
  const large=new Blob();Object.defineProperty(large,'size',{value:256*1024*1024+1});
  await assert.rejects(client.importPackage(large),/256 MiB/);assert.equal(uploads,0);
  await assert.rejects(client.importPackage(new Blob()),(e:unknown)=>e instanceof RustError&&e.code==='WORKSPACE_NOT_EMPTY'&&e.status===409);
});
