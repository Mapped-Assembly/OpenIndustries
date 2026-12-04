import Ajv from 'ajv';
import { RustSceneSession, RustError, type RustAssetJobRequest, type RustAssetPublication, type RustAssetVersion } from '../src/sdk/rust';
import { rustTools } from './mcp-rust-contract.mjs';
import { oiEnv } from './oi-environment.mjs';

const ajv = new Ajv({allErrors: true});
const validators = new Map(rustTools.map(tool => [tool.name, ajv.compile(tool.inputSchema)]));
let session: RustSceneSession | undefined;

/** Lazily bind one operator-selected authority for the life of this MCP process. */
function configuredSession(): RustSceneSession {
  if (session) return session;
  const endpoint = oiEnv('RUST_ENDPOINT');
  const workspaceId = oiEnv('RUST_WORKSPACE_ID');
  const sceneId = oiEnv('RUST_SCENE_ID');
  if (!endpoint || !workspaceId || !sceneId)
    throw new RustError('Set OI_RUST_ENDPOINT, OI_RUST_WORKSPACE_ID and OI_RUST_SCENE_ID. No local fallback is available.', 'NOT_CONFIGURED');
  session = new RustSceneSession({endpoint, workspaceId, sceneId, readOnly: oiEnv('RUST_WRITES_ENABLED') !== 'true'});
  return session;
}

/** Validate MCP inputs and forward them to the same transport used by the editor. */
export async function callRustTool(name: string, args: Record<string, unknown> = {}): Promise<unknown> {
  const validate = validators.get(name);
  if (!validate || !validate(args)) throw new RustError('Invalid Rust scene tool arguments.', 'INVALID_REQUEST');
  const client = configuredSession();
  switch (name) {
    case 'astra.rust_asset_capabilities': return client.assetCapabilities();
    case 'astra.rust_asset_job_submit': return client.submitAssetJob(args as RustAssetJobRequest);
    case 'astra.rust_asset_job_read': return client.assetJob(args.job_id as string);
    case 'astra.rust_asset_job_cancel': return client.cancelAssetJob(args.job_id as string);
    case 'astra.rust_asset_specification': return client.assetSpecification(args as RustAssetVersion);
    case 'astra.rust_asset_publication_check': return client.checkAssetPublication(args as RustAssetPublication);
    case 'astra.rust_asset_publish': return client.publishAsset(args as RustAssetPublication);
    case 'astra.rust_scene_snapshot': return client.snapshot();
    case 'astra.rust_scene_capabilities': return client.capabilities();
    case 'astra.rust_scene_command': return client.command(args.command_id as string, args.expected_scene_revision as number, args.action as Record<string, unknown>);
    case 'astra.rust_scene_save': return client.save(args.expected_scene_revision as number);
    default: throw new RustError('Unknown Rust scene tool.', 'INVALID_REQUEST');
  }
}
