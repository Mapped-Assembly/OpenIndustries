#!/usr/bin/env node
// OI has no local scene writer. Use the same Rust client as the viewport and MCP.
import { readFile } from 'node:fs/promises';
const [command, file] = process.argv.slice(2);
try {
  if (!command || ['--help','-h'].includes(command)) {
    console.log('openindustries snapshot | command REQUEST.json | save REVISION\nSet OI_RUST_ENDPOINT, OI_RUST_WORKSPACE_ID and OI_RUST_SCENE_ID. Writes require OI_RUST_WRITES_ENABLED=true.');
  } else {
    const { tsImport } = await import('tsx/esm/api');
    const { callRustTool } = await tsImport('../server/mcp-rust.ts', import.meta.url);
    const operations={snapshot:'astra.rust_scene_snapshot',command:'astra.rust_scene_command',save:'astra.rust_scene_save'};
    if (!operations[command]) throw new Error('Unsupported command. Legacy OI scene writes were removed; use the Rust command API.');
    const args=command==='command'?JSON.parse(await readFile(file,'utf8')):command==='save'?{expected_scene_revision:Number(file)}:{};
    console.log(JSON.stringify(await callRustTool(operations[command],args),null,2));
  }
} catch(error) { console.error(JSON.stringify({error:{code:error.code??'INVALID_REQUEST',message:error.message}}));process.exitCode=1; }
