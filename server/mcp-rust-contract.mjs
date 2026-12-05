/** Separate connected-scene tools: never alias standalone local/Supabase mutations. */
const revision={type:'integer',minimum:0,description:'Exact revision read from rust_scene_snapshot. Never guess or automatically rebase.'};
const schema=(properties={},required=[])=>({type:'object',additionalProperties:false,properties,required});
export const rustTools=[
  {name:'astra.rust_scene_snapshot',description:'Read the configured live Rust scene shared with the dashboard. No local fallback.',inputSchema:schema()},
  {name:'astra.rust_scene_capabilities',description:'Read scene editing permissions plus native motion setup guidance. An unattached runtime is not an unsupported platform feature.',inputSchema:schema()},
  {name:'astra.rust_scene_command',description:'Submit one revision-checked command to the configured Rust scene. Retain command_id and the exact payload for an uncertain-response retry. On conflict read and review; on identity mismatch stop and reconnect explicitly. Commands do not automatically save. set_instance_transform edits authored layout; do not use per-link transform loops for articulated animation. Discover rust_motion_discover first.',inputSchema:schema({command_id:{type:'string',minLength:1},expected_scene_revision:revision,action:{type:'object',properties:{operation:{type:'string'}},required:['operation']}},['command_id','expected_scene_revision','action'])},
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

const id={type:'string',minLength:1,maxLength:100};
const pin=schema({asset_id:id,version:{type:'integer',minimum:0}},['asset_id','version']);
const input=schema({kind:{const:'declarative'},specification:{type:'object',minProperties:1}},['kind','specification']);
const ids={type:'array',items:id,minItems:1,maxItems:128,uniqueItems:true};
const scope={oneOf:[schema({kind:{const:'insert'},instance_id:id},['kind','instance_id']),schema({kind:{const:'replace'},instance_ids:ids},['kind','instance_ids'])]};
const request={oneOf:[schema({operation:{const:'generate'},input},['operation','input']),schema({operation:{const:'edit'},base:pin,input},['operation','base','input'])]};
const vector={type:'array',items:{type:'number'},minItems:3,maxItems:3};
const instance=schema({id,name:{type:'string',minLength:1,maxLength:512},asset_id:id,asset_version:{type:'integer',minimum:0},cloud_version_id:{type:'null'},parent_id:{type:['string','null']},transform:schema({translation_m:vector,rotation_xyz_deg:vector},['translation_m','rotation_xyz_deg']),visible:{type:'boolean'}},['id','name','asset_id','asset_version','cloud_version_id','parent_id','transform','visible']);
const source={oneOf:[schema({kind:{const:'job'},job_id:id},['kind','job_id']),schema({kind:{const:'registered'},asset:pin},['kind','asset'])]};
const placement={oneOf:[schema({kind:{const:'insert'},instance},['kind','instance']),schema({kind:{const:'replace'},instance_ids:ids,base:pin},['kind','instance_ids','base'])]};
const publication=schema({command_id:id,expected_scene_revision:revision,source,placement},['command_id','expected_scene_revision','source','placement']);
const envelope=properties=>({type:'object',properties,required:Object.keys(properties)});
rustTools.push(
  {name:'astra.rust_asset_capabilities',description:'Read actual executor and publication capabilities. Declarative jobs require a configured OpenForma worker; this tool does not start one.',inputSchema:schema(),outputSchema:{type:'object'}},
  {name:'astra.rust_asset_job_submit',description:'Submit generate/edit intent for this configured scene. Full declarative specification and pinned edit base required. Reuse job_id only with an identical payload. Succeeded means authored, not published. Poll explicitly; never regenerate on publication conflict.',inputSchema:schema({job_id:id,expected_scene_revision:revision,scope,request},['job_id','expected_scene_revision','scope','request']),outputSchema:envelope({job:object})},
  {name:'astra.rust_asset_job_read',description:'Read authoring and application status of a job belonging to this scene. Never claims a succeeded authoring job is applied.',inputSchema:schema({job_id:id},['job_id']),outputSchema:envelope({job:object})},
  {name:'astra.rust_asset_job_cancel',description:'Cancel queued/running work for this scene. Cancellation is fenced by Rust; terminal completion may win the race. Does not undo publication.',inputSchema:schema({job_id:id},['job_id']),outputSchema:envelope({job:object})},
  {name:'astra.rust_asset_specification',description:'Read the verified source declaration for an exact registered asset version in this scene before editing. No arbitrary file paths or implicit latest.',inputSchema:pin,outputSchema:{type:'object'}},
  {name:'astra.rust_asset_publication_check',description:'Check proposed publication without changing scene, job application state or receipts. Advisory only: publish rechecks revision, scope, artifacts and dependencies.',inputSchema:publication,outputSchema:{type:'object'}},
  {name:'astra.rust_asset_publish',description:'Explicitly publish a completed job or registered version into this scene. Requires writes enabled. Preserve command_id and exact payload for uncertain-response retries. On conflict inspect/review before a new attempt; never rerun authoring automatically. Replacement affects only listed instance IDs and preserves placement.',inputSchema:publication,outputSchema:{type:'object'}},
);

// Read-only discovery is available alongside scene/asset tools, including passive workspaces.
rustTools.push({name:'astra.rust_motion_discover',description:'Discover native articulated motion before animating a machine. Explains OpenForma MachineRuntime ownership, configured versus missing/unsupported components, the installed example command, declarative joint bindings and feedback requirements. Does not start a runtime or claim a lease.',inputSchema:schema(),outputSchema:{type:'object'}});
