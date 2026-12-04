import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import type { Asset, Vec3 } from './scene';
import { hydrateManifest, readManifest, type Workspace } from './workspace';

export type Pose = { translation_m: Vec3; rotation_xyz_deg: Vec3 };
export type RustInstance = { id: string; name: string; asset_id: string; asset_version?: number; cloud_version_id: string|null; parent_id: string|null; transform: Pose; visible: boolean };
export type RustRegion = { id: string; name: string; parent_id: string|null; transform: Pose; size_xz_m: [number, number] };
export type RustScene = {
  schema_version: string; id: string; revision: number;
  coordinates: {units: string; up_axis: string; handedness: string};
  room_width_depth_height_m: Vec3;
  assets: RustAsset[];
  instances: RustInstance[]; regions: RustRegion[]; source_oi: unknown;
};
export type RustAsset = {id:string;source_digest:string;project_revision:string|null;dimensions_xyz_m:Vec3;filesystem_version?:number;manifest_path?:string};
export type Target = {kind:'instance'|'region';id:string};
export type Command = {schema_version:'0.1.0';command_id:string;scene_id:string;expected_scene_revision:number;action:Record<string,unknown>};
export type RustCapabilities = {edits_enabled:boolean;operations:string[];region_frames:string[]};

/** Preserve structured service errors; a transport error has an uncertain commit outcome. */
export class RustError extends Error {
  constructor(message:string, public code:string, public status:number=0, public details?:{unresolved?:{entity_id:string;reason:string;remediation:string}[]}) {super(message);}
}
/** Explicit loopback service only; credentials and query/path endpoints are rejected. */
export class RustClient {
  readonly endpoint: string;
  private identity: {version:string;workspace_id:string;session_id:string}|null=null;
  private handshake: Promise<unknown>|null=null;
  constructor(endpoint:string, private expectedWorkspaceId?:string) {
    const url=new URL(endpoint);
    if(url.protocol!=='http:'||!['localhost','127.0.0.1'].includes(url.hostname)||!url.port||url.username||url.password||url.search||url.hash||url.pathname!=='/')
      throw new Error('Enter the loopback endpoint printed by forma-service, including its port.');
    this.endpoint=url.origin;
  }
  private async response(path:string, body?:unknown, timeout=8000):Promise<Response> {
    if(path!=='/health'&&!this.identity) {
      this.handshake??=this.request('/health').finally(()=>{this.handshake=null;});
      await this.handshake;
    }
    const headers:Record<string,string>=body===undefined?{}:{'Content-Type':'application/json'};
    if(this.identity){headers['X-Forma-Workspace']=this.identity.workspace_id;headers['X-Forma-Session']=this.identity.session_id;}
    let response:Response;
    try {response=await fetch(this.endpoint+path,{method:body===undefined?'GET':'POST',
      headers,body:body===undefined?undefined:JSON.stringify(body),
      signal:AbortSignal.timeout(timeout),cache:'no-store',credentials:'omit'});}
    catch {throw new RustError('Service unavailable. Check the endpoint and its --allow-origin setting. A submitted command may have committed.','UNAVAILABLE');}
    if(!response.ok){
      let value;try{value=await response.json();}catch{throw new RustError('Invalid service error response; outcome may be uncertain.','PROTOCOL');}
      throw new RustError(value.error?.message??'Service request failed',value.error?.code??'HTTP',response.status,value.error?.details);
    }
    return response;
  }
  /** JSON and binary requests share the same identity, timeout and error boundary. */
  async request<T>(path:string, body?:unknown):Promise<T> {
    const response=await this.response(path,body);
    let value;try{value=await response.json();}catch{throw new RustError('Invalid service response; outcome may be uncertain.','PROTOCOL');}
    if(path==='/health') {
      const id=value.identity;
      if(id?.version!=='1'||typeof id.workspace_id!=='string'||!id.workspace_id||typeof id.session_id!=='string'||!id.session_id)
        throw new RustError('Service identity protocol is unsupported. Upgrade the service.','PROTOCOL');
      if((this.expectedWorkspaceId&&id.workspace_id!==this.expectedWorkspaceId)||(this.identity&&(id.workspace_id!==this.identity.workspace_id||id.session_id!==this.identity.session_id)))
        throw new RustError('Service changed. Reconnect explicitly and review the scene.','IDENTITY_MISMATCH');
      this.identity=id;
    }
    return value as T;
  }
  /** Read registered geometry from the same pinned authority as the scene snapshot. */
  async binary(path:string):Promise<ArrayBuffer> {
    return (await this.response(path,undefined,15000)).arrayBuffer();
  }
  snapshot(id:string) {return this.request<{scene:RustScene}>('/v1/scenes/'+encodeURIComponent(id));}
  capabilities(id:string) {return this.request<{capabilities:RustCapabilities}>('/v1/scenes/'+encodeURIComponent(id)+'/capabilities');}
  submit(command:Command) {return this.request('/v1/scenes/'+encodeURIComponent(command.scene_id)+'/commands',command);}
}

/** Render-only frame composition matches the Rust core's parent-relative XYZ convention. */
export function worldMatrix(scene:RustScene,id:string,seen=new Set<string>()):Matrix4 {
  if(seen.has(id))throw new Error('Scene parent cycle');
  seen.add(id);
  const node=[...scene.instances,...scene.regions].find(n=>n.id===id);
  if(!node)throw new Error('Missing scene parent: '+id);
  const p=node.transform;
  for(const v of [p.translation_m,p.rotation_xyz_deg])if(!Array.isArray(v)||v.length!==3||!v.every(Number.isFinite))throw new Error('Invalid scene transform');
  const matrix=new Matrix4().compose(new Vector3(...p.translation_m),
    new Quaternion().setFromEuler(new Euler(...p.rotation_xyz_deg.map(v=>v*Math.PI/180) as Vec3,'XYZ')),new Vector3(1,1,1));
  return node.parent_id?worldMatrix(scene,node.parent_id,seen).multiply(matrix):matrix;
}
function poseFromMatrix(matrix:Matrix4) {
  const position=new Vector3(),scale=new Vector3(),rotation=new Quaternion();
  matrix.decompose(position,rotation,scale);
  const euler=new Euler().setFromQuaternion(rotation,'XYZ');
  return {position:position.toArray() as Vec3,rotation:[euler.x,euler.y,euler.z].map(v=>v*180/Math.PI) as Vec3};
}
/** Project the authoritative snapshot into existing OI rendering types; never replay source placements. */
export function renderScene(scene:RustScene, geometry:ReadonlyMap<string,Asset>=new Map()):{workspace:Workspace;targets:Target[]} {
  if(!['0.1.0','0.2.0','0.3.0'].includes(scene.schema_version)||scene.coordinates.units!=='m'||scene.coordinates.up_axis!=='Y'||scene.coordinates.handedness!=='right'
    ||!Number.isSafeInteger(scene.revision)||scene.revision<0)throw new Error('Unsupported Rust snapshot version or coordinates');
  if(scene.instances.length+scene.regions.length>128)throw new Error('Scene exceeds supported editor size');
  const ids=new Set<string>();
  for(const node of [...scene.instances,...scene.regions]) {if(ids.has(node.id))throw new Error('Duplicate scene target');ids.add(node.id);}
  const original=readManifest(scene.source_oi??{format:'astra.scene',version:1,units:'m',upAxis:'Y',room:scene.room_width_depth_height_m,assets:[],instances:[],animation:{duration:3,loop:false,tracks:[]}});
  const legacy=scene.instances.filter(i=>i.asset_version===undefined);
  const manifest={...original,room:scene.room_width_depth_height_m,animation:{duration:3,loop:false,tracks:[]},instances:legacy.map(i=>{
    const ref=scene.assets.find(a=>a.id===i.asset_id&&a.filesystem_version===undefined);
    const source=original.assets.find(a=>a.id===i.asset_id);
    if(!ref||!source||ref.source_digest!==source.source.digest||(ref.project_revision??undefined)!==source.projectRevision)
      throw new Error('Asset geometry/version does not match the Rust snapshot: '+i.name);
    return {id:i.id,name:i.name,assetId:i.asset_id,visible:i.visible,...poseFromMatrix(worldMatrix(scene,i.id)),...(i.cloud_version_id?{cloudVersionId:i.cloud_version_id}:{})};
  })};
  const legacyWorkspace=hydrateManifest(readManifest(manifest),[]);
  const workspace:Workspace={...legacyWorkspace,items:scene.instances.map(i=>{
    if(i.asset_version===undefined)return legacyWorkspace.items.find(item=>item.id===i.id)!;
    const ref=scene.assets.find(a=>a.id===i.asset_id&&a.filesystem_version===i.asset_version);
    const asset=ref&&geometry.get(assetKey(ref));
    if(!asset)throw new Error('Exact geometry not loaded: '+i.name+' v'+i.asset_version);
    return {id:i.id,name:i.name,visible:i.visible,asset,...poseFromMatrix(worldMatrix(scene,i.id))};
  })};
  if(workspace.items.some(i=>i.missing))throw new Error('Exact asset geometry is unavailable. Load a scene with matching bundled assets.');
  const targets:Target[]=scene.instances.map(i=>({kind:'instance',id:i.id}));
  for(const r of scene.regions) {
    const [x,z]=r.size_xz_m;
    if(![x,z].every(n=>Number.isFinite(n)&&n>0))throw new Error('Invalid planning region dimensions');
    // A labeled planning overlay, not physical asset geometry or a collision object.
    const asset:Asset={id:'planning-region/'+r.id,name:r.name,schemaVersion:1,units:'m',upAxis:'Y',originOffset:[0,0,0],
      dimensions:[x,0,z],source:{kind:'generated',generator:'oi-fixture',filename:'rust-planning-overlay',digest:x+':'+z},
      parts:[{id:r.id+'/overlay',name:'Planning region',vertices:[-x/2,0,-z/2,x/2,0,-z/2,x/2,0,z/2,-x/2,0,z/2],
        indices:[0,2,1,0,3,2,0,1,2,0,2,3],color:[.35,.8,.65],metadata:{representation:'Planning region overlay; not physical geometry'}}],
      hierarchy:{id:r.id+'/root',name:r.name,partIds:[r.id+'/overlay'],children:[]},warnings:[]};
    workspace.items.push({id:r.id,name:'Zone · '+r.name,asset,visible:true,...poseFromMatrix(worldMatrix(scene,r.id))});
    targets.push({kind:'region',id:r.id});
  }
  return {workspace,targets};
}
/** Convert a plan drag in world XZ back to the existing parent's coordinates. */
export function moveInPlan(scene:RustScene,target:Target,x:number,z:number):Pose {
  const node=[...scene.instances,...scene.regions].find(n=>n.id===target.id)!;
  const world=new Vector3().setFromMatrixPosition(worldMatrix(scene,node.id));world.x=x;world.z=z;
  if(node.parent_id)world.applyMatrix4(worldMatrix(scene,node.parent_id).invert());
  return {...node.transform,translation_m:world.toArray() as Vec3};
}
/** Resolve the positive-X/Z region corner for a plan resize handle. */
export function resizeHandle(scene:RustScene,id:string):[number,number]|null {
  const r=scene.regions.find(n=>n.id===id)!;const m=worldMatrix(scene,id).elements;
  if(Math.abs(m[0]*m[10]-m[8]*m[2])<1e-6)return null;
  const p=new Vector3(r.size_xz_m[0]/2,0,r.size_xz_m[1]/2).applyMatrix4(worldMatrix(scene,id));
  return [p.x,p.z];
}
/** Invert the local plane's XZ projection, including rotated parents; reject edge-on planes. */
export function resizeInPlan(scene:RustScene,id:string,x:number,z:number):[number,number] {
  const m=worldMatrix(scene,id).elements;const det=m[0]*m[10]-m[8]*m[2];
  if(Math.abs(det)<1e-6)throw new Error('This region is edge-on in plan view. Use numeric dimensions.');
  const dx=x-m[12],dz=z-m[14];
  return [Math.max(.1,Math.round(Math.abs((m[10]*dx-m[8]*dz)/det)*20)/10),
    Math.max(.1,Math.round(Math.abs((-m[2]*dx+m[0]*dz)/det)*20)/10)];
}

/** Immutable cache identity includes both version and manifest content. */
export function assetKey(asset:RustAsset):string {return JSON.stringify([asset.id,asset.filesystem_version,asset.source_digest]);}
/** A registered artifact route; no browser filesystem paths or implicit latest versions. */
export function artifactPath(sceneId:string,asset:RustAsset,kind:'preview'|'specification'):string {
  return '/v1/scenes/'+encodeURIComponent(sceneId)+'/assets/'+encodeURIComponent(asset.id)+'/versions/'+asset.filesystem_version+'/'+kind;
}
/** Decode supported binary STL without recentering or inventing geometry. */
export function authoredMesh(asset:RustAsset,buffer:ArrayBuffer):Asset {
  const data=new DataView(buffer);
  if(buffer.byteLength<84)throw new Error('Truncated STL');
  const count=data.getUint32(80,true);
  if(!count||count>666666||84+count*50!==buffer.byteLength)throw new Error('Invalid or oversized STL');
  const vertices:number[]=[],indices:number[]=[];
  for(let t=0;t<count;t++)for(let v=0;v<3;v++){
    const offset=84+t*50+12+v*12;
    const x=data.getFloat32(offset,true),y=data.getFloat32(offset+4,true),z=data.getFloat32(offset+8,true);
    if(![x,y,z].every(Number.isFinite))throw new Error('Non-finite STL');
    vertices.push(x/1000,z/1000,-y/1000);indices.push(t*3+v);
  }
  const id=assetKey(asset),part=id+'/mesh';
  return {id,name:asset.id+' v'+asset.filesystem_version,schemaVersion:1,units:'m',upAxis:'Y',originOffset:[0,0,0],dimensions:asset.dimensions_xyz_m,
    source:{kind:'step',filename:'model.step (STL preview)',digest:asset.source_digest},
    parts:[{id:part,name:'Authored geometry',vertices,indices,color:[.72,.79,.65],metadata:{asset_id:asset.id,filesystem_version:String(asset.filesystem_version),manifest_digest:asset.source_digest}}],
    hierarchy:{id:id+'/root',name:'Authored asset',partIds:[part],children:[]},warnings:[]};
}
/** Load all required versions before swapping a displayed snapshot. */
export async function loadSceneGeometry(client:RustClient,scene:RustScene,cache:Map<string,Asset>):Promise<void> {
  const needed=scene.assets.filter(a=>a.filesystem_version!==undefined&&scene.instances.some(i=>i.asset_id===a.id&&i.asset_version===a.filesystem_version));
  await Promise.all(needed.map(async asset=>{
    const key=assetKey(asset);if(cache.has(key))return;
    cache.set(key,authoredMesh(asset,await client.binary(artifactPath(scene.id,asset,'preview'))));
  }));
}
