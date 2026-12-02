import { finalizeAsset, type Asset, type AssetNode } from './scene';
import { scrubPortableData } from './portable-data.mjs';

/** Validate and copy compiled geometry without changing its stored coordinate frame. */
export function parseAsset(value: unknown): Asset {
  const asset = scrubPortableData(value) as Asset;
  if (asset?.schemaVersion !== 1 || asset.units !== 'm' || asset.upAxis !== 'Y'
      || typeof asset.id !== 'string' || typeof asset.name !== 'string' || !['form', 'step', 'generated'].includes(asset.source?.kind)
      || typeof asset.source.filename !== 'string' || typeof asset.source.digest !== 'string'
      || (asset.source.kind === 'generated' && !['form-industries', 'opencad-robot', 'oi-fixture'].includes(asset.source.generator))
      || !Array.isArray(asset.parts) || !Array.isArray(asset.warnings) || !asset.warnings.every(w => typeof w === 'string')
      || !Array.isArray(asset.originOffset) || asset.originOffset.length !== 3 || !asset.originOffset.every(Number.isFinite)) {
    throw new Error('Unsupported or incomplete portable asset bundle.');
  }
  for (const part of asset.parts) {
    if (typeof part.id !== 'string' || typeof part.name !== 'string' || !Array.isArray(part.vertices) || !Array.isArray(part.indices)
        || !part.metadata || typeof part.metadata !== 'object' || !Object.values(part.metadata).every(v => typeof v === 'string')
        || (part.color && (part.color.length !== 3 || !part.color.every(n => Number.isFinite(n) && n >= 0 && n <= 1)))) {
      throw new Error('Invalid part geometry or metadata in portable asset.');
    }
  }
  const ids = new Set(asset.parts.map(p => p.id));
  if (asset.cadSource !== undefined && (asset.cadSource.format !== 'step' || !/^[a-f0-9]{64}$/.test(asset.cadSource.sha256))) throw new Error('Invalid original CAD digest.');
  let count = 0;
  const validateNode = (node: AssetNode, depth: number) => {
    if (++count > 10000 || depth > 64 || !node || typeof node.id !== 'string' || typeof node.name !== 'string'
        || !Array.isArray(node.children) || !Array.isArray(node.partIds) || !node.partIds.every(id => ids.has(id))) throw new Error('Invalid portable asset hierarchy.');
    node.children.forEach(child => validateNode(child, depth + 1));
  };
  validateNode(asset.hierarchy, 0);
  // Validate triangle topology and finite bounds without changing the stored coordinate frame.
  const validated = finalizeAsset({ ...asset, parts: asset.parts.map(part => ({ ...part })) });
  return { ...asset, dimensions: validated.dimensions };
}
