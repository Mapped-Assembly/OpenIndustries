/** Read-only same-origin bridge to one operator-configured loopback OpenForma host. */
export function runtimeObserver(endpoint = process.env.OI_RUNTIME_OBSERVER_ENDPOINT) {
  let target;
  if (endpoint) {
    const url = new URL(endpoint);
    if (url.protocol !== 'http:' || !['127.0.0.1','localhost'].includes(url.hostname)
      || !url.port || url.username || url.password || url.pathname !== '/' || url.search || url.hash)
      throw new Error('OI_RUNTIME_OBSERVER_ENDPOINT must be an explicit loopback HTTP origin.');
    target = url.origin;
  }
  /** Forward only observation reads; browser input never selects an upstream host. */
  return async function observe(req, res) {
    const send = (status, value) => {
      res.statusCode = status; res.setHeader('Content-Type','application/json');
      res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
      res.end(JSON.stringify(value));
    };
    if (req.method !== 'GET') return send(405,{reason:'observer_read_only'});
    const route = req.url ?? '';
    if (!/^\/api\/control\/v2\/machines\/[a-z][a-z0-9_-]*\/(capabilities|state|actions\/[a-zA-Z0-9_-]+)$/.test(route))
      return send(404,{reason:'observer_route_not_allowed'});
    if (!target) return send(503,{reason:'observer_not_configured'});
    try {
      const response = await fetch(target+route,{redirect:'error',signal:AbortSignal.timeout(2000),headers:{Accept:'application/json'}});
      if (!response.body) return send(502,{reason:'invalid_observer_response'});
      const reader=response.body.getReader();let bytes=0;const chunks=[];
      try {while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.length;if(bytes>2*1024*1024)throw new Error('response too large');chunks.push(Buffer.from(value));}}
      finally {await reader.cancel();}
      const value=JSON.parse(Buffer.concat(chunks).toString('utf8'));
      send(response.status,value);
    } catch {send(502,{reason:'observer_unavailable'});}
  };
}
