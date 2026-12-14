/** Scoped evidence from a rejected sample. Never use it for scene transforms. */
export type AgentFault = {
  code: string;
  action_id?: string | null;
  sample_time_s?: number | null;
  last_valid_time_s?: number | null;
  last_valid_revision?: number | null;
  fault_revision?: number | null;
  limit_mm?: number | null;
  maximum_mm?: number | null;
  pair_mm?: number | null;
  normal_force_n?: number | null;
  geometry_pair?: string[] | null;
  scoped_body_pair?: (string | null)[] | null;
};

/** Prefer scoped object names. A withheld contact must not be guessed. */
export function faultDetails(f: AgentFault, objects: Record<string, {name: string}> = {}) {
  const action = f.action_id?.replaceAll('_', ' ') || 'Action';
  const reason = f.code === 'penetration_limit' ? 'Penetration limit exceeded' : f.code.replaceAll('_', ' ');
  const pair = f.geometry_pair?.map((geometry, i) => {
    const id = f.scoped_body_pair?.[i];
    return (id && objects[id]?.name) || geometry;
  });
  const details: string[] = [];
  if (pair?.length === 2) details.push(pair.join(' against '));
  if (f.limit_mm != null && f.maximum_mm != null)
    details.push(`Peak penetration ${f.maximum_mm.toFixed(6)} mm · limit ${f.limit_mm} mm`);
  if (pair?.length === 2 && f.normal_force_n != null)
    details.push(`Pair normal force ${f.normal_force_n.toFixed(2)} N`);
  if (f.sample_time_s != null)
    details.push(`Rejected sample at ${f.sample_time_s.toFixed(3)} s` +
      (f.fault_revision != null ? ` · revision ${f.fault_revision}` : ''));
  if (f.last_valid_time_s != null)
    details.push(`Last valid state at ${f.last_valid_time_s.toFixed(3)} s` +
      (f.last_valid_revision != null ? ` · revision ${f.last_valid_revision}` : ''));
  return { title: `Execution stopped · ${action}`, reason, details };
}
