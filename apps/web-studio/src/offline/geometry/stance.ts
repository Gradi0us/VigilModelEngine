// V6.5.14 stance-foot contact IK + balance refinement for walk/run clips.
// Sagittal 2-bone IK on the 0.41 m thigh / 0.35 m calf rig: during stance the ankle
// slides back at constant speed (planted relative to the travelling body) while the
// vertical extension the FK pose chose is kept, so hip-height compensation in sample()
// still lands the stance foot. Foot orientation offsets (heel strike / toe off) survive.

type Euler3 = [number, number, number];
export type Pose = Record<string, Euler3>;

const TAU = Math.PI * 2;
const L1 = 0.41, L2 = 0.35;
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const ss = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** Ankle position relative to the hip joint in the sagittal plane (+z forward, y down negative). */
export function ankleOf(hipsX: number, thighX: number, calfX: number) {
  const a = hipsX + thighX, b = a + calfX;
  return { z: -(L1 * Math.sin(a) + L2 * Math.sin(b)), y: -(L1 * Math.cos(a) + L2 * Math.cos(b)) };
}

/** Solve thigh world pitch + knee flex reaching (z, y); knee always flexes forward (+X). */
export function solveLeg(z: number, y: number) {
  const d = clamp(Math.hypot(z, y), Math.abs(L1 - L2) + 1e-3, L1 + L2 - 1e-4);
  const k = Math.PI - Math.acos(clamp((L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2), -1, 1));
  const target = Math.atan2(-z, -y);
  return { a: target - Math.atan2(L2 * Math.sin(k), L1 + L2 * Math.cos(k)), k };
}

export interface StanceOptions {
  offsets: readonly (readonly [string, number])[]; // side suffix + phase offset
  contact: number; // stance duration as a fraction of the cycle, starting at u = 0
}

export function withStanceIK(primary: (p: number) => Pose, opt: StanceOptions) {
  return (p: number): Pose => {
    const out = primary(p);
    const hipsX = out.hips[0];
    for (const [s, off] of opt.offsets) {
      const phi = (((p + off) % 1) + 1) % 1; // 0 = touchdown
      if (phi >= opt.contact) continue;
      const t = phi / opt.contact;
      const weight = ss(0, 0.12, t) * (1 - ss(0.88, 1, t)); // zero at contact edges -> seamless loop
      if (weight <= 0) continue;
      const thigh = out['thigh_' + s], calf = out['calf_' + s], foot = out['foot_' + s];
      // Touchdown / lift-off ankle positions taken from the FK pose itself.
      const at = (q: number) => {
        const f = primary((((q - off) % 1) + 1) % 1);
        return ankleOf(f.hips[0], f['thigh_' + s][0], f['calf_' + s][0]).z;
      };
      const z0 = at(0), z1 = at(opt.contact);
      const cur = ankleOf(hipsX, thigh[0], calf[0]);
      const sol = solveLeg(z0 + (z1 - z0) * t, cur.y);
      const newThigh = thigh[0] + weight * (sol.a - hipsX - thigh[0]);
      const newKnee = calf[0] + weight * (sol.k - calf[0]);
      foot[0] += (thigh[0] + calf[0]) - (newThigh + newKnee); // keep world sole pitch
      thigh[0] = newThigh;
      calf[0] = newKnee;
    }
    // Balance: counter the pelvic list/pitch up the spine so the head stays level over the stance foot.
    const roll = out.hips[2] + out.spine[2] + out.chest[2];
    out.chest[2] -= 0.35 * roll;
    out.neck[2] -= 0.4 * (roll - 0.35 * roll);
    const pitch = out.hips[0] + out.spine[0] + out.chest[0] + out.neck[0] + out.head[0];
    out.head[0] -= 0.3 * (pitch - (out.hips[0] > 0.06 ? 0.04 : 0.01)); // run keeps a slight forward gaze tilt
    return out;
  };
}
