import type { Asset } from './scene';
import { canonicalJSON, makeManifest, type Workspace } from './workspace';
import { type RenderProfile } from './render-profile';
import { validatePovPreset, type PovCameraFrame, type PovCameraPreset } from './pov-capture';
import { defaultGifCamera, regionBounds, type FloorRegion, type GifOptions, type GifCamera } from './gif-contract';
export { defaultGifCamera, regionBounds, type FloorRegion, type GifOptions, type GifCamera } from './gif-contract';

export type GifResult = { blob: Blob; filename: string; metadata: GifMetadata };
export type PovEvidence = {
  sourceClassification: 'synthetic_scene_render'; units: 'm'; upAxis: 'Y';
  preset: PovCameraPreset; sceneSha256: string; mediaSha256?: string; frames: PovCameraFrame[];
};
/** Hash the exact scene manifest evaluated for this capture, not the live mutable revision head. */
export async function captureSceneHash(workspace: Workspace): Promise<string> {
  const serialized = new TextEncoder().encode(canonicalJSON(makeManifest(workspace, false)));
  return captureBytesHash(serialized);
}
/** Content-address an exported media Blob or other exact byte payload. */
export async function captureBytesHash(bytes: Uint8Array | ArrayBuffer | Blob): Promise<string> {
  const buffer: ArrayBuffer = bytes instanceof Blob ? await bytes.arrayBuffer() : bytes instanceof Uint8Array ? bytes.slice().buffer as ArrayBuffer : bytes;
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('');
}
/** Common provenance marker used by GIFs and still screenshots. */
export function povEvidence(preset: PovCameraPreset, sceneSha256: string): PovEvidence {
  return { sourceClassification: 'synthetic_scene_render', units: 'm', upAxis: 'Y',
    preset: validatePovPreset(preset), sceneSha256, frames: [] };
}
export type GifMetadata = {
  schemaVersion: 1; units: 'm'; upAxis: 'Y'; scope: GifOptions['scope']; motion: GifOptions['motion']; renderProfile?: RenderProfile;
  width: number; height: number; frameCount: number; frameDelayMs: number; durationSeconds: number;
  room: number[]; region?: FloorRegion; camera?: GifCamera & { target: number[]; distance: number }; emptyRoom?: boolean;
  assets: { id: string; instanceId: string; name: string; source: Asset['source']; position: number[]; rotation: number[]; visible: boolean; warnings: string[] }[];
  note: string; animation?: Workspace['animation']; pov?: PovEvidence;
  frames?: { time: number; instances: { id: string; position: number[]; rotation: number[]; visible: boolean; parts: Record<string, unknown> }[] }[];
};
