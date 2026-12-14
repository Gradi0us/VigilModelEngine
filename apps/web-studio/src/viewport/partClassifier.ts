import type * as THREE from 'three';
import { SEMANTIC_PART_META, type PartSegmentRecord, type SemanticPartCategory } from '@vigil/model-schema';

/** Multi-word / dotted keys checked against the normalized full name before token matching. */
const COMPOUND_RULES: [RegExp, SemanticPartCategory][] = [
  [/(^|[^a-z0-9])base\.00[123]($|[^0-9])/, 'head_face'],
  [/robe[_\s-]?jade/, 'outer_robe'],
  [/shoulder[_\s-]?vest/, 'outer_robe'],
  [/robe[_\s-]?inner/, 'inner_garment'],
];

/** Order = priority when a name contains words from several categories (e.g. "head_hair" → hair). */
const WORD_RULES: [SemanticPartCategory, string[]][] = [
  ['hair', ['hair', 'ponytail', 'wisp', 'crown', 'bang', 'scalp']],
  ['weapon_prop', ['sword', 'jade', 'tassel', 'weapon', 'hilt', 'scabbard', 'prop']],
  ['footwear', ['boot', 'shoe', 'foot', 'feet', 'greave', 'sandal']],
  ['sash_armor', ['sash', 'waist', 'belt', 'armor', 'armour', 'pauldron', 'lapel', 'collar']],
  ['inner_garment', ['sleeve', 'bracer', 'shirt', 'inner', 'tunic']],
  ['outer_robe', ['outer', 'skirt', 'coat', 'cape', 'cloak']],
  ['head_face', ['body', 'eye', 'lash', 'eyelash', 'mouth', 'head', 'face', 'teeth', 'tooth', 'tongue']],
];

function tokenize(name: string): string[] {
  return name
    .replace(/([a-z])([A-Z])/g, '$1 $2') // camelCase split
    .toLowerCase()
    .split(/[^a-z]+/) // drops digits + separators: "Hair01_L" → hair, l
    .filter(Boolean);
}

function tokenMatches(token: string, key: string): boolean {
  return token === key || token === `${key}s` || token === `${key}es`;
}

export function classifyMeshPart(meshName: string): SemanticPartCategory {
  const lower = meshName.toLowerCase();
  for (const [re, cat] of COMPOUND_RULES) if (re.test(lower)) return cat;
  const tokens = tokenize(meshName);
  for (const [cat, keys] of WORD_RULES) {
    if (tokens.some((t) => keys.some((k) => tokenMatches(t, k)))) return cat;
  }
  return 'other';
}

function triangleCount(geom: THREE.BufferGeometry): number {
  const count = geom.index ? geom.index.count : geom.getAttribute('position')?.count ?? 0;
  return Math.floor(count / 3);
}

/** Mesh naming matches `ModelViewportEngine` (`mesh.name || mesh_${i}`). */
export function buildPartSegments(meshes: THREE.Mesh[], hiddenNames: Set<string>): PartSegmentRecord[] {
  return meshes.map((mesh, i) => {
    const meshName = mesh.name || `mesh_${i}`;
    const category = classifyMeshPart(meshName);
    return {
      id: `${i}:${meshName}`,
      meshName,
      category,
      color: SEMANTIC_PART_META[category].color,
      triangles: triangleCount(mesh.geometry),
      visible: !hiddenNames.has(meshName),
    };
  });
}
