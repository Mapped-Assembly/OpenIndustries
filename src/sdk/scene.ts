import { parseAsset } from '../lib/portable-asset';
import type { Asset } from '../lib/scene';
import {
  readManifest, hydrateManifest, makeManifest, canonicalJSON, assertSourceMatches,
  type AssetReference, type SceneManifest, type Workspace,
} from '../lib/workspace';

export {
  readManifest, makeManifest, emptyWorkspace, appendAssets, evaluateWorkspace,
  writeKeyframe, zeroPose, canonicalJSON, assertSourceMatches,
} from '../lib/workspace';
export type {
  SceneManifest, Workspace, SceneItem, Pose, EvaluatedPose, Animation, Track,
  Keyframe, AssetReference, VersionedAsset,
} from '../lib/workspace';

/** Explicit resolver supplied by the host; the SDK never guesses endpoints or paths. */
export type AssetResolver = (reference: AssetReference, versionId?: string) => Promise<unknown>;

/** Validate declarative JSON with existing OI manifest rules. */
export function parseScene(value: unknown): SceneManifest {
  const manifest = readManifest(typeof value === 'string' ? JSON.parse(value) : value);
  if (manifest.bundledAssets !== undefined) {
    if (!Array.isArray(manifest.bundledAssets) || manifest.bundledAssets.length > 1000) throw new Error('Invalid bundled assets.');
    const seen = new Set<string>();
    manifest.bundledAssets = manifest.bundledAssets.map(value => {
      const asset = parseAsset(value);
      const ref = manifest.assets.find(ref => ref.id === asset.id);
      if (!ref || seen.has(asset.id)) throw new Error('Unknown or duplicate bundled asset.');
      seen.add(asset.id); assertSourceMatches(ref, asset);
      return asset;
    });
  }
  manifest.bundledVersions = manifest.bundledVersions?.map(entry => {
    const asset = parseAsset(entry.asset);
    const ref = manifest.assets.find(ref => ref.id === asset.id);
    if (!ref) throw new Error('Unknown versioned asset.');
    assertSourceMatches(ref, asset);
    return { ...entry, asset };
  });
  return manifest;
}

/** Load exact geometry or fail; SDK loading never fabricates missing-asset placeholders. */
export async function loadScene(value: unknown, resolve?: AssetResolver): Promise<Workspace> {
  const manifest = parseScene(value);
  const assets = new Map<string, Asset>((manifest.bundledAssets ?? []).map(a => [a.id, a]));
  const versions = new Map<string, Asset>((manifest.bundledVersions ?? []).map(v => [v.cloudVersionId, v.asset]));
  for (const instance of manifest.instances) {
    const version = instance.cloudVersionId;
    const available = version ? versions.get(version) : assets.get(instance.assetId);
    if (available) continue;
    const ref = manifest.assets.find(a => a.id === instance.assetId)!;
    if (!resolve) throw new Error(`Missing geometry for ${instance.id} (${version ?? ref.id}).`);
    const asset = parseAsset(await resolve(structuredClone(ref), version));
    assertSourceMatches(ref, asset);
    if (version) versions.set(version, asset); else assets.set(asset.id, asset);
  }
  return hydrateManifest(manifest, [...assets.values()], versions);
}

/** Serialize validated authored state; includes portable geometry by default. */
export function serializeScene(workspace: Workspace, bundle = true): string {
  if (workspace.items.some(item => item.missing)) throw new Error('Cannot serialize missing geometry as a complete scene.');
  return canonicalJSON(parseScene(makeManifest(workspace, bundle)));
}

/** Apply an explicit authored edit to a copy and validate before returning it. */
export function editScene(value: unknown, edit: (draft: SceneManifest) => void): SceneManifest {
  const draft = parseScene(value);
  edit(draft);
  return parseScene(draft);
}
