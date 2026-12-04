import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {runtimeObserver} from '../../server/runtime-observer.mjs';

/** The browser bridge cannot forward control, credentials, arbitrary paths or targets. */
test('runtime observer is a bounded read-only route allowlist',async()=>{
  const requests=[];
  const upstream=createServer((req,res)=>{requests.push({url:req.url,headers:req.headers});res.setHeader('Content-Type','application/json');res.end(JSON.stringify({upstream:true}));});
  upstream.listen(0,'127.0.0.1');await once(upstream,'listening');
  const proxy=createServer(runtimeObserver('http://127.0.0.1:'+upstream.address().port));proxy.listen(0,'127.0.0.1');await once(proxy,'listening');
  const root='http://127.0.0.1:'+proxy.address().port;
  try{
    const response=await fetch(root+'/api/control/v2/machines/slide/state',{headers:{Authorization:'not-forwarded',Cookie:'not-forwarded',Origin:'http://example.invalid'}});
    assert.equal(response.status,200);assert.deepEqual(await response.json(),{upstream:true});assert.equal(response.headers.get('cache-control'),'no-store');
    assert.equal(requests[0].headers.authorization,undefined);assert.equal(requests[0].headers.cookie,undefined);assert.equal(requests[0].headers.origin,undefined);
    for(const route of ['claim','lease','command','release'])assert.equal((await fetch(root+'/api/control/v2/machines/slide/'+route,{method:'POST'})).status,405);
    for(const route of ['/health','/api/control/v2/machines/slide/state?target=http://example.invalid','/api/control/v2/machines/slide/claim'])assert.equal((await fetch(root+route)).status,404);
    assert.equal(requests.length,1);
    assert.throws(()=>runtimeObserver('https://example.invalid'));
    assert.throws(()=>runtimeObserver('http://127.0.0.1:1234/path'));
    await new Promise(r=>upstream.close(r));
    assert.equal((await fetch(root+'/api/control/v2/machines/slide/state')).status,502);
  }finally{proxy.closeAllConnections();upstream.closeAllConnections();await new Promise(r=>proxy.close(r));if(upstream.listening)await new Promise(r=>upstream.close(r));}
});
