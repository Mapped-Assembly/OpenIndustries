/** Check scoped fault labels independently of the native session integration tests. */
import assert from 'node:assert/strict';
import { faultDetails } from '../src/components/agent-fault';

const rejected = {
  code: 'penetration_limit',
  action_id: 'close_jaws',
  maximum_mm: 3.0008233566770333,
  limit_mm: 3,
  sample_time_s: 4.538,
  fault_revision: 2271,
  last_valid_revision: 2270,
  last_valid_time_s: 4.536,
};
const message = faultDetails(
  {
    ...rejected,
    geometry_pair: ['payload_geom', 'table'],
    scoped_body_pair: ['part', null],
    normal_force_n: 15.539795,
  },
  { part: { name: 'blue block' } },
);
assert.equal(message.title, 'Execution stopped · close jaws');
assert.equal(message.reason, 'Penetration limit exceeded');
assert.deepEqual(message.details, [
  'blue block against table',
  'Peak penetration 3.000823 mm · limit 3 mm',
  'Pair normal force 15.54 N',
  'Rejected sample at 4.538 s · revision 2271',
  'Last valid state at 4.536 s · revision 2270',
]);
const withheld = faultDetails(rejected);
assert.equal(withheld.details.length, 3);
assert.doesNotMatch(withheld.details.join(' '), /table|block|force|undefined/);
const incomplete = faultDetails({ code: 'feedback_unavailable' });
assert.equal(incomplete.details.length, 0);
assert.equal(incomplete.reason, 'feedback unavailable');
console.log('PASS scoped fault, withheld pair and unavailable feedback');
