import { Box3, MathUtils, PerspectiveCamera, Vector3 } from 'three';

/** Fit every bounds corner with padding, preserving the requested viewing direction. */
export function fitPerspectiveBounds(camera: PerspectiveCamera, bounds: Box3, direction: Vector3, padding = 1.1): Vector3 {
  const center = bounds.getCenter(new Vector3());
  const back = direction.clone().normalize();
  if (back.lengthSq() === 0) back.set(1,1,1).normalize();
  const right = new Vector3().crossVectors(camera.up,back);
  if (right.lengthSq() < 1e-12) right.crossVectors(new Vector3(0,0,1),back);
  right.normalize();
  const up = new Vector3().crossVectors(back,right);
  const tanY = Math.tan(MathUtils.degToRad(camera.getEffectiveFOV()/2));
  const tanX = tanY * camera.aspect;
  let distance = camera.near;
  for (const x of [bounds.min.x,bounds.max.x]) for (const y of [bounds.min.y,bounds.max.y]) for (const z of [bounds.min.z,bounds.max.z]) {
    const offset = new Vector3(x,y,z).sub(center);
    distance = Math.max(distance,offset.dot(back) + Math.max(
      padding*Math.abs(offset.dot(right))/tanX,
      padding*Math.abs(offset.dot(up))/tanY,
      camera.near*2,
    ));
  }
  camera.position.copy(center).addScaledVector(back,distance);
  camera.lookAt(center);
  camera.updateMatrixWorld(true);
  return center;
}
