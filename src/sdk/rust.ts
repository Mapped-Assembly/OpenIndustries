import type { Vec3 } from '../lib/scene';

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


/** Explicit operator configuration for one authoritative scene. */
export type RustSceneOptions = {
  endpoint: string;
  workspaceId: string;
  sceneId: string;
  readOnly?: boolean;
};

/** Agent-facing scene adapter. Never creates a local scene or retries automatically. */
export class RustSceneSession {
  private readonly client: RustClient;
  private readonly sceneId: string;
  private readonly readOnly: boolean;

  /** Pin a workspace on first contact and retain its session identity until disposed. */
  constructor(options: RustSceneOptions) {
    if (!options.workspaceId?.trim() || !options.sceneId?.trim())
      throw new RustError('Explicit workspaceId and sceneId are required.', 'INVALID_REQUEST');
    this.client = new RustClient(options.endpoint, options.workspaceId);
    this.sceneId = options.sceneId;
    this.readOnly = options.readOnly !== false;
  }

  /** Read the service snapshot; it is never reconstructed from a client cache. */
  snapshot(): Promise<{scene: RustScene}> { return this.client.snapshot(this.sceneId); }

  /** Discover current edit permissions and supported operations. */
  capabilities(): Promise<{capabilities: RustCapabilities}> { return this.client.capabilities(this.sceneId); }

  /** Submit a caller-identified command at the observed revision, preserving receipts. */
  async command(commandId: string, expectedRevision: number, action: Record<string, unknown>): Promise<unknown> {
    this.checkWrite(expectedRevision);
    if (typeof commandId !== 'string' || !commandId.trim() || !action || typeof action !== 'object' || Array.isArray(action))
      throw new RustError('commandId and an action object are required.', 'INVALID_REQUEST');
    const {capabilities} = await this.capabilities();
    if (!capabilities.edits_enabled || !capabilities.operations.includes(String(action.operation)))
      throw new RustError('The scene does not allow this operation.', 'UNSUPPORTED_OPERATION');
    return this.client.submit({schema_version: '0.1.0', command_id: commandId, scene_id: this.sceneId,
      expected_scene_revision: expectedRevision, action});
  }

  /** Save only the revision the caller has reviewed; the service owns persistence. */
  async save(expectedRevision: number): Promise<unknown> {
    this.checkWrite(expectedRevision);
    return this.client.request('/v1/scenes/' + encodeURIComponent(this.sceneId) + '/save',
      {expected_scene_revision: expectedRevision});
  }

  /** Reject disabled writes and malformed revision preconditions before transport. */
  private checkWrite(revision: number): void {
    if (this.readOnly) throw new RustError('Rust scene writes are disabled for this adapter.', 'READ_ONLY');
    if (!Number.isSafeInteger(revision) || revision < 0)
      throw new RustError('expectedRevision must be a nonnegative safe integer.', 'INVALID_REQUEST');
  }
}
