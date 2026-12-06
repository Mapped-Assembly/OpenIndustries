/** Stable, meter-valued first-person camera state; independent of scene mutations. */
export type Point3 = [number, number, number];

/** Session-only camera bookmarks, deliberately excluded from scene serialization. */
export type CameraSession = {
  orbit?: { position: Point3; target: Point3 };
  pov?: PovPose;
  /** One-shot request from the saved-camera picker; consumed by the active viewer. */
  requestedPov?: { id: string; pose: PovPose };
};

/** Y-up viewpoint; zero yaw looks toward negative world Z. */
export type PovPose = { position: Point3; yaw: number; pitch: number };

export type PovAction = 'forward' | 'backward' | 'left' | 'right' | 'turnLeft' | 'turnRight' | 'sprint';

const WALK_SPEED = 1.8;
const TURN_SPEED = 1.65;
/** Observed geometry bounds guide initial framing, never define physical walls. */
export type ViewBounds = {min: Point3; max: Point3};

/** Compatibility name: validate a free camera pose; dimensions never imply navigation limits. */
export function clampPovPosition(position: Point3, _room?: readonly number[] | ViewBounds): Point3 {
  if (!position.every(Number.isFinite)) throw new Error('Invalid camera position');
  return [...position];
}

/** Search observed bounds for an advisory initial viewpoint; no collision/safety guarantee. */
export function choosePovSpawn(
  extent: readonly number[] | ViewBounds,
  blocked: (point: Point3) => boolean = () => false,
): {pose: PovPose; verified: boolean} {
  // Old dimensions-only callers have no located room. Use a small neutral camera extent.
  const bounds: ViewBounds = 'min' in extent ? extent : {min:[-.5,0,-.5],max:[.5,2,.5]};
  const width=bounds.max[0]-bounds.min[0], depth=bounds.max[2]-bounds.min[2];
  const cx=(bounds.min[0]+bounds.max[0])/2, cz=(bounds.min[2]+bounds.max[2])/2;
  const eye=bounds.min[1]+1.65;
  const fallback: Point3=[cx,eye,cz+depth*.25];
  for(const z of [.25,0,-.25,.4,-.4]) for(const x of [0,-.25,.25,-.4,.4]) {
    const candidate: Point3=[cx+width*x,eye,cz+depth*z];
    if(!blocked(candidate))return {pose:{position:candidate,yaw:0,pitch:0},verified:true};
  }
  return {pose:{position:fallback,yaw:0,pitch:0},verified:false};
}

/** Rotate the first-person view using pointer displacement in CSS pixels. */
export function lookPov(pose: PovPose, dx: number, dy: number): PovPose {
  const sensitivity = 0.0024;
  const yaw = Math.atan2(Math.sin(pose.yaw - dx * sensitivity), Math.cos(pose.yaw - dx * sensitivity));
  const pitch = Math.max(-1.48, Math.min(1.48, pose.pitch - dy * sensitivity));
  return { ...pose, yaw, pitch };
}

/**
 * Advance camera-only navigation with a bounded delta; diagonal motion is normalized.
 * Keyboard and touch actions use the same deterministic integration path.
 */
export function stepPov(pose: PovPose, actions: ReadonlySet<PovAction>, seconds: number, room: readonly number[]): PovPose {
  const dt = Math.max(0, Math.min(seconds, 0.05));
  const turn = Number(actions.has('turnRight')) - Number(actions.has('turnLeft'));
  const yawRaw = pose.yaw + turn * TURN_SPEED * dt;
  const yaw = Math.atan2(Math.sin(yawRaw), Math.cos(yawRaw));
  const forward = Number(actions.has('forward')) - Number(actions.has('backward'));
  const right = Number(actions.has('right')) - Number(actions.has('left'));
  const length = Math.hypot(forward, right);
  if (!length || !dt) return { ...pose, yaw };
  const distance = WALK_SPEED * (actions.has('sprint') ? 2 : 1) * dt / length;
  const dx = (forward * Math.sin(yaw) + right * Math.cos(yaw)) * distance;
  const dz = (-forward * Math.cos(yaw) + right * Math.sin(yaw)) * distance;
  return {
    ...pose,
    yaw,
    position: clampPovPosition([pose.position[0] + dx, pose.position[1], pose.position[2] + dz], room),
  };
}
