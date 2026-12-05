#!/usr/bin/env node
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rustTools } from './mcp-rust-contract.mjs';

let runtime;
async function rustModule() {
  runtime ??= import('tsx/esm/api').then(({ tsImport }) => tsImport('./mcp-rust.ts', import.meta.url));
  return runtime;
}
const response = (id, result) => ({jsonrpc:'2.0', id, result});
const errorResponse = (id, message) => ({jsonrpc:'2.0', id, error:{code:-32000, message}});
async function handle(request, toolNamespace) {
  if (!Object.hasOwn(request, 'id')) return null;
  if (request.method === 'initialize') return response(request.id, {protocolVersion:'2025-06-18',serverInfo:{name:'openindustries',version:'0.2.0'},capabilities:{tools:{}}});
  if (request.method === 'ping') return response(request.id, {});
  if (request.method === 'tools/list') return response(request.id, {tools:rustTools.map(tool=>({...tool,name:tool.name.replace(/^astra\./,toolNamespace+'.')}))});
  if (request.method !== 'tools/call') return errorResponse(request.id, `Unsupported MCP method: ${request.method}`);
  const name = request.params?.name?.replace(/^openindustries\./,'astra.');
  try {
    if (!rustTools.some(tool=>tool.name===name)) throw Object.assign(new Error('Unknown tool. OI only forwards FormaRust commands and observations.'),{code:'UNKNOWN_TOOL'});
    const result = await (await rustModule()).callRustTool(name, request.params?.arguments ?? {});
    return response(request.id,{content:[{type:'text',text:JSON.stringify(result)}],structuredContent:result});
  } catch(error) {
    const result={error:{code:error.code??'UNAVAILABLE',message:error.message,status:error.status??0,details:error.details??null}};
    return response(request.id,{content:[{type:'text',text:JSON.stringify(result)}],structuredContent:result,isError:true});
  }
}

/** Start either public entry point without changing internal receipt identities. */
export function startMcpServer({ legacyToolNames = false } = {}) {
  const toolNamespace = legacyToolNames ? 'astra' : 'openindustries';
  // Bound memory before parsing and serialize account refreshes and writes. Local
  // project handoffs keep their existing 10 MiB limit; scene arguments cap at 1 MiB.
  const LINE_LIMIT = 11 * 1024 * 1024;
  let buffer = '', dropping = false, pending = 0, queue = Promise.resolve();
  const send = value => process.stdout.write(JSON.stringify(value) + '\n');
  function line(value) {
    let request;
    try { request = JSON.parse(value); if (!request || typeof request !== 'object' || Array.isArray(request)) throw new Error(); }
    catch { send(errorResponse(null, 'Invalid JSON-RPC request.')); return; }
    if (pending >= 8) { if (Object.hasOwn(request, 'id')) send(errorResponse(request.id, 'Server busy. Retry after outstanding requests finish.')); return; }
    pending++;
    queue = queue.then(() => handle(request, toolNamespace)).then(result => { if (result) send(result); }, () => send(errorResponse(request.id ?? null, 'MCP request failed.'))).finally(() => { pending--; });
  }
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', chunk => {
    for (const [i, part] of chunk.split('\n').entries()) {
      if (i) {
        if (!dropping && buffer.trim()) line(buffer);
        buffer = ''; dropping = false;
      }
      if (dropping) continue;
      if (Buffer.byteLength(buffer) + Buffer.byteLength(part) > LINE_LIMIT) {
        buffer = ''; dropping = true; send(errorResponse(null, 'MCP request exceeds 11 MiB.'));
      } else buffer += part;
    }
  });
  process.stdin.on('end', () => { if (!dropping && buffer.trim()) line(buffer); });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) startMcpServer();
