/// <reference types="@webgpu/types" preserve="true" />
import { PerspectiveCamera, Scene, WebGLRenderer, WebGLRenderTarget } from 'three';

/** Provenance for a synthetic image; a scene render is never a physical reading. */
export interface SyntheticCameraObservation {
  schemaVersion: 1;
  sourceClassification: 'synthetic_scene_render';
  physicalValidation: 'not_performed';
  sceneId: string;
  revision: string;
  capturedAt: string;
  units: 'm';
  upAxis: 'Y';
  width: number;
  height: number;
  camera: { position: number[]; quaternion: number[]; fovDegrees: number; near: number; far: number };
  /** RGBA8 rows run top to bottom. No depth or physical calibration is inferred. */
  rgba: Uint8Array;
}

/** Validate allocation sizes before creating GPU or CPU buffers. */
export function validateImageSize(width: number, height: number): void {
  if (![width, height].every(v => Number.isInteger(v) && v > 0 && v <= 4096)) {
    throw new Error('Image dimensions must be integers from 1 to 4096.');
  }
}

/** Read a synthetic camera without changing the active viewport or its camera. */
export function captureSyntheticCamera(
  renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera,
  source: { sceneId: string; revision: string }, width: number, height: number,
): SyntheticCameraObservation {
  validateImageSize(width, height);
  if (!source.sceneId || !source.revision) throw new Error('Scene identity and revision are required.');
  if (renderer.getContext().isContextLost()) throw new Error('WebGL context is lost.');
  const view = camera.clone();
  view.aspect = width / height;
  view.updateProjectionMatrix();
  const previous = renderer.getRenderTarget();
  const target = new WebGLRenderTarget(width, height);
  const bottomUp = new Uint8Array(width * height * 4);
  try {
    renderer.setRenderTarget(target);
    renderer.render(scene, view);
    renderer.readRenderTargetPixels(target, 0, 0, width, height, bottomUp);
  } finally {
    renderer.setRenderTarget(previous);
    target.dispose();
  }
  const rgba = new Uint8Array(bottomUp.length);
  const stride = width * 4;
  for (let y = 0; y < height; y++) rgba.set(bottomUp.subarray(y * stride, (y + 1) * stride), (height - y - 1) * stride);
  return {
    schemaVersion: 1, sourceClassification: 'synthetic_scene_render', physicalValidation: 'not_performed',
    sceneId: source.sceneId, revision: source.revision, capturedAt: new Date().toISOString(),
    units: 'm', upAxis: 'Y', width, height, rgba,
    camera: { position: view.position.toArray(), quaternion: view.quaternion.toArray(), fovDegrees: view.fov, near: view.near, far: view.far },
  };
}

/** Encode a captured frame as PNG; call only in a browser. */
export async function observationToPng(observation: SyntheticCameraObservation): Promise<Blob> {
  validateImageSize(observation.width, observation.height);
  if (observation.rgba.length !== observation.width * observation.height * 4) throw new Error('Invalid RGBA buffer.');
  const canvas = document.createElement('canvas');
  canvas.width = observation.width;
  canvas.height = observation.height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D is unavailable.');
  context.putImageData(new ImageData(new Uint8ClampedArray(observation.rgba), canvas.width, canvas.height), 0, 0);
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG encoding failed.')), 'image/png'));
}
