import * as THREE from 'three';
import type { BoneRegionStats, RigRegionKey } from '@vigil/model-schema';

export const RIG_REGION_ORDER: RigRegionKey[] = [
  'core_body',
  'hands_fingers',
  'body_corrective',
  'facial_micro',
  'hair_chains',
  'cloth_skirt',
  'cloth_sleeves_sash',
  'props_weapon',
];

/**
 * Ordered rules: first match wins. Raw prefixes are matched against the lowercased
 * name; keywords are matched as token prefixes so that e.g. "forearm" never hits "ear".
 */
const RULES: { region: RigRegionKey; prefixes: string[]; keywords: string[] }[] = [
  {
    region: 'props_weapon',
    prefixes: ['prop_', 'weapon_'],
    keywords: ['sword', 'weapon', 'jade', 'tassel', 'scabbard', 'hilt', 'pommel', 'blade', 'sheath'],
  },
  {
    region: 'facial_micro',
    prefixes: ['fac_', 'face_', 'facs_'],
    keywords: [
      'lip', 'lid', 'brow', 'cheek', 'jaw', 'tongue', 'eye', 'nose', 'chin', 'ear', 'nostril',
      'squint', 'puff', 'smile', 'frown', 'mouth', 'teeth',
    ],
  },
  {
    region: 'hair_chains',
    prefixes: ['hair_'],
    keywords: ['hair', 'ponytail', 'wisp', 'bang', 'braid', 'strand', 'crown'],
  },
  {
    region: 'cloth_skirt',
    prefixes: ['robe_skirt', 'skirt_'],
    keywords: ['skirt', 'hem', 'drape'],
  },
  {
    region: 'cloth_sleeves_sash',
    prefixes: ['robe_', 'cloth_'],
    keywords: ['sleeve', 'sash', 'lapel', 'collar', 'cuff', 'belt', 'ribbon', 'robe'],
  },
  {
    region: 'hands_fingers',
    prefixes: [],
    keywords: ['thumb', 'index', 'middle', 'ring', 'pinky', 'finger', 'metacarpal', 'palm', 'hand'],
  },
  {
    region: 'body_corrective',
    prefixes: ['corr_', 'corrective_'],
    keywords: ['twist', 'bicep', 'deltoid', 'pec', 'lat', 'trap', 'glute', 'quad', 'calf', 'scapula'],
  },
];

function tokenize(name: string): string[] {
  return name
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);
}

const cache = new Map<string, RigRegionKey>();

export function classifyBone(name: string): RigRegionKey {
  const hit = cache.get(name);
  if (hit) return hit;
  // Strip common namespace prefixes such as "mixamorig:" / "Armature|".
  const bare = name.replace(/^.*[:|]/, '');
  const lower = bare.toLowerCase();
  const tokens = tokenize(bare);
  let result: RigRegionKey = 'core_body';
  for (const rule of RULES) {
    if (
      rule.prefixes.some((p) => lower.startsWith(p)) ||
      tokens.some((t) => rule.keywords.some((k) => t.startsWith(k)))
    ) {
      result = rule.region;
      break;
    }
  }
  cache.set(name, result);
  return result;
}

export function computeBoneRegionStats(
  bones: THREE.Bone[],
  hiddenRegions: Set<RigRegionKey>,
): BoneRegionStats[] {
  const counts = new Map<RigRegionKey, number>(RIG_REGION_ORDER.map((r) => [r, 0]));
  for (const b of bones) {
    const r = classifyBone(b.name);
    counts.set(r, (counts.get(r) ?? 0) + 1);
  }
  return RIG_REGION_ORDER.map((region) => ({
    region,
    count: counts.get(region) ?? 0,
    visible: !hiddenRegions.has(region),
  }));
}

/** Max number of non-zero joint weights on any vertex across all skinned meshes. */
export function checkMaxBoneInfluences(root: THREE.Object3D): number {
  let max = 0;
  root.traverse((obj) => {
    const mesh = obj as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh && !(mesh as THREE.Mesh).isMesh) return;
    const geom = mesh.geometry as THREE.BufferGeometry | undefined;
    if (!geom) return;
    const weights = geom.getAttribute('skinWeight') as THREE.BufferAttribute | undefined;
    const indices = (geom.getAttribute('skinIndex') ?? geom.getAttribute('SKININDICES')) as
      | THREE.BufferAttribute
      | undefined;
    if (!weights && !indices) return;
    const src = weights ?? indices!;
    const size = src.itemSize;
    for (let i = 0; i < src.count; i++) {
      let n = 0;
      for (let c = 0; c < size; c++) {
        if (weights) {
          if (Math.abs(weights.getComponent(i, c)) > 1e-5) n++;
        } else if (indices!.getComponent(i, c) !== 0 || c === 0) {
          n++;
        }
      }
      if (n > max) max = n;
      if (max >= size) break;
    }
  });
  return max;
}
