/** Separate connected-scene tools: never alias standalone local/Supabase mutations. */
const revision={type:'integer',minimum:0,description:'Exact revision read from rust_scene_snapshot. Never guess or automatically rebase.'};
const schema=(properties={},required=[])=>({type:'object',additionalProperties:false,properties,required});
export const rustTools=[
  {name:'astra.rust_scene_snapshot',description:'Read the configured live Rust scene shared with the dashboard. No local fallback.',inputSchema:schema()},
  {name:'astra.rust_scene_capabilities',description:'Read supported operations and edit permissions for the configured Rust scene.',inputSchema:schema()},
  {name:'astra.rust_scene_command',description:'Submit one revision-checked command to the configured Rust scene. Retain command_id and the exact payload for an uncertain-response retry. On conflict read and review; on identity mismatch stop and reconnect explicitly. Commands do not automatically save.',inputSchema:schema({command_id:{type:'string',minLength:1},expected_scene_revision:revision,action:{type:'object',properties:{operation:{type:'string'}},required:['operation']}},['command_id','expected_scene_revision','action'])},
  {name:'astra.rust_scene_save',description:'Persist the reviewed revision of the configured Rust scene. Requires operator-enabled writes.',inputSchema:schema({expected_scene_revision:revision},['expected_scene_revision'])},
];

// Structured success envelopes match the service; errors use MCP isError responses.
const object={type:'object'}, revisionValue={type:'integer',minimum:0};
const outputs=[
  {scene:object},
  {capabilities:object,scene_revision:revisionValue},
  {receipt:object,scene_revision:revisionValue},
  {scene_id:{type:'string'},saved_revision:revisionValue},
];
for(const [index,tool] of rustTools.entries()) {
  tool.outputSchema={type:'object',properties:outputs[index],required:Object.keys(outputs[index])};
}
