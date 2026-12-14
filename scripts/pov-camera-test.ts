import assert from 'node:assert/strict';
import {Euler,Vector3} from 'three';
import { choosePovSpawn, clampPovPosition, lookPov, stepPov, type PovAction } from '../src/lib/pov-camera';

const room = [8, 6, 3];
const origin = choosePovSpawn(room);
assert.equal(origin.verified, true);
assert.equal(origin.pose.position[1], 1.65);
assert.ok(origin.pose.position[2] > 0, 'default should face into the workspace');

const candidates: string[] = [];
const blocked = choosePovSpawn(room, position => {
  candidates.push(position.join(','));
  return candidates.length === 1;
});
assert.equal(blocked.verified, true);
assert.notDeepEqual(blocked.pose.position, origin.pose.position, 'blocked initial location must not be used');
assert.equal(choosePovSpawn(room, () => true).verified, false, 'uncertain fallback must be marked as such');

const pressed = (...items: PovAction[]): Set<PovAction> => new Set(items);
const forward = stepPov({ position: [0, 1.65, 0], yaw: 0, pitch: 0 }, pressed('forward'), .05, room);
assert.ok(forward.position[2] < 0, 'W moves forward down -Z');
const diagonal = stepPov({ position: [0, 1.65, 0], yaw: 0, pitch: 0 }, pressed('forward', 'right'), .05, room);
assert.ok(Math.abs(Math.hypot(diagonal.position[0], diagonal.position[2]) - .09) < 1e-9, 'diagonal speed is normalized');
const turned = stepPov({ position: [0, 1.65, 0], yaw: 0, pitch: 0 }, pressed('turnRight'), .05, room);
assert.ok(turned.yaw < 0, 'right look rotates clockwise in the rendered camera');
assert.deepEqual(turned.position,[0,1.65,0],'look does not walk');
assert.ok(stepPov(origin.pose,pressed('turnLeft'),.05,room).yaw > 0);
assert.ok(stepPov(origin.pose,pressed('lookUp'),.05,room).pitch > 0);
assert.ok(stepPov(origin.pose,pressed('lookDown'),.05,room).pitch < 0);
for(const pitch of [-1.48,1.48]){
  const limit=stepPov({...origin.pose,pitch},pressed(pitch>0?'lookUp':'lookDown'),.05,room);
  assert.equal(limit.pitch,pitch,'keyboard look respects the same pitch limits as mouse look');
}
for(const yaw of [-Math.PI,-Math.PI/2,-.6,.6,Math.PI/2,Math.PI]){
  const pose={position:[0,1.65,0] as [number,number,number],yaw,pitch:.7};
  for(const [action,axis] of [['forward',[0,0,-1]],['backward',[0,0,1]],['left',[-1,0,0]],['right',[1,0,0]]] as const){
    const expected=new Vector3(...axis).applyEuler(new Euler(0,yaw,0)).multiplyScalar(.09);
    const next=stepPov(pose,pressed(action),.05,room);
    const actual=new Vector3(...next.position).sub(new Vector3(...pose.position));
    assert.ok(actual.distanceTo(expected)<1e-9,`${action} follows the camera heading at yaw ${yaw}`);
    assert.equal(next.position[1],pose.position[1],'looking up does not make walking fly');
  }
}
assert.deepEqual(stepPov(origin.pose,pressed('turnLeft','turnRight','lookUp','lookDown'),.05,room),origin.pose,'opposing look keys cancel');
const looked = lookPov(origin.pose, 4000, 4000);
assert.ok(Math.abs(looked.pitch) <= 1.48, 'look must not flip upside down');
assert.ok(Math.abs(looked.yaw) <= Math.PI, 'yaw is bounded');
assert.deepEqual(clampPovPosition([99, 99, -99], room), [3.82, 2.88, -2.82]);
const stopped = stepPov(forward, pressed(), .05, room);
assert.deepEqual(stopped.position, forward.position);
assert.equal(pressed().size, 0);
console.log('PASS POV spawn, blocked fallback, movement, diagonal normalization, yaw/pitch and room bounds.');
