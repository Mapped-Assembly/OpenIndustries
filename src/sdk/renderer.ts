import { PerspectiveCamera, Vector3, WebGLRenderer } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createWorld } from '../lib/world';
import { updateCameraDepth } from '../lib/camera-depth';
import type { Asset, Vec3 } from '../lib/scene';
import type { EvaluatedPose } from '../lib/workspace';
import { captureSyntheticCamera, validateImageSize, type SyntheticCameraObservation } from './sensors';

export type { Asset, Vec3, EvaluatedPose };
/** Already evaluated display state. Callers retain execution authority. */
export interface ViewportFrame {
  sceneId: string;
  revision: string;
  room: Vec3;
  instances: { id: string; asset: Asset; pose: EvaluatedPose }[];
}

/** Reject malformed display inputs before allocating or replacing a world. */
function validateFrame(frame: ViewportFrame): void {
  const vector = (v: number[]): boolean => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
  if (!frame.sceneId || !frame.revision || !vector(frame.room) || frame.room.some(v => v <= 0)) throw new Error('Invalid scene identity, revision or room.');
  const ids = new Set<string>();
  for (const { id, asset, pose } of frame.instances) {
    if (!id || ids.has(id)) throw new Error('Instance IDs must be unique and nonempty.');
    ids.add(id);
    if (asset.units !== 'm' || asset.upAxis !== 'Y' || !asset.parts.length) throw new Error('Assets require metre units, Y up and geometry.');
    const partIds = new Set<string>();
    for (const part of asset.parts) {
      if (!part.id || partIds.has(part.id) || part.vertices.length < 9 || part.vertices.length % 3 || !part.vertices.every(Number.isFinite)
        || part.indices.length < 3 || part.indices.length % 3 || !part.indices.every(i => Number.isInteger(i) && i >= 0 && i < part.vertices.length / 3)) throw new Error('Invalid asset geometry.');
      partIds.add(part.id);
    }
    if (typeof pose.visible !== 'boolean' || !vector(pose.position) || !vector(pose.rotation)
      || Object.entries(pose.parts).some(([id, p]) => !partIds.has(id) || !vector(p.position) || !vector(p.rotation))) throw new Error('Invalid instance pose.');
  }
}

/** Browser-owned renderer. Imports are safe in Node; mounting requires WebGL. */
export interface Viewport {
  readonly canvas: HTMLCanvasElement;
  setFrame(frame: ViewportFrame): void;
  setCamera(position: Vec3, target: Vec3): void;
  resize(width: number, height: number): void;
  render(): void;
  capture(width?: number, height?: number): SyntheticCameraObservation;
  dispose(): void;
}

/** Mount an isolated, on-demand viewport with no UI framework, auth or service. */
export function createViewport(container: HTMLElement, initial: ViewportFrame): Viewport {
  validateFrame(initial);
  let frame = structuredClone(initial);
  const renderer = new WebGLRenderer({ antialias: true });
  const camera = new PerspectiveCamera(45, 1, 0.01, 1000);
  camera.position.set(6, 5, 6);
  let world = createWorld(frame.instances.map(i => i.asset), frame.room, -1, -1, frame.instances.map(i => i.pose));
  const canvas = renderer.domElement;
  canvas.style.display = 'block';
  container.appendChild(canvas);
  const controls = new OrbitControls(camera, canvas);
  controls.target.set(0, frame.room[2] / 2, 0);
  controls.update();
  let disposed = false;
  let width = 1, height = 1;
  const assertActive = (): void => { if (disposed) throw new Error('Viewport has been disposed.'); };
  const render = (): void => {
    assertActive();
    if (renderer.getContext().isContextLost()) throw new Error('WebGL context is lost.');
    updateCameraDepth(camera, world.scene, controls.target);
    renderer.render(world.scene, camera);
  };
  const resize = (w: number, h: number): void => {
    assertActive(); validateImageSize(w, h);
    width = w; height = h;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    render();
  };
  const onChange = (): void => { if (!disposed && !renderer.getContext().isContextLost()) render(); };
  controls.addEventListener('change', onChange);
  const observer = new ResizeObserver(entries => {
    const size = entries[0]?.contentRect;
    if (!disposed && size && size.width > 0 && size.height > 0 && !renderer.getContext().isContextLost()) {
      resize(Math.min(4096, Math.max(1, Math.floor(size.width))), Math.min(4096, Math.max(1, Math.floor(size.height))));
    }
  });
  observer.observe(container);
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    observer.disconnect();
    controls.removeEventListener('change', onChange);
    controls.dispose();
    world.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    canvas.remove();
  };
  try { resize(Math.min(4096, Math.max(1, container.clientWidth)), Math.min(4096, Math.max(1, container.clientHeight))); }
  catch (error) { dispose(); throw error; }
  return {
    canvas, render, resize, dispose,
    setFrame(next) {
      assertActive(); validateFrame(next);
      const copy = structuredClone(next);
      const replacement = createWorld(copy.instances.map(i => i.asset), copy.room, -1, -1, copy.instances.map(i => i.pose));
      world.dispose(); world = replacement; frame = copy; render();
    },
    setCamera(position, target) {
      assertActive();
      if (![position, target].every(v => v.length === 3 && v.every(Number.isFinite)) || new Vector3(...position).distanceTo(new Vector3(...target)) < 1e-7) throw new Error('Invalid camera position or target.');
      camera.position.fromArray(position); controls.target.fromArray(target); controls.update(); render();
    },
    capture(w = width, h = height) {
      assertActive();
      updateCameraDepth(camera, world.scene, controls.target);
      return captureSyntheticCamera(renderer, world.scene, camera, frame, w, h);
    },
  };
}
