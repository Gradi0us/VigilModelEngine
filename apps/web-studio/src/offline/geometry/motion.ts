import * as THREE from 'three';
import { withStanceIK } from './stance';

// Procedural locomotion clips for the characterRig() skeleton (rig.ts).
// Conventions (rest pose has identity rotations, so local axes = world axes):
//   +Z forward, +Y up. Rotation about X, radians:
//   thigh/upperarm/forearm -X = swing forward; calf +X = knee flex; foot +X = toes down;
//   hips/spine/chest +X = lean forward.
// One rotation track per bone, plus hip translation. Endpoints match for looping.

type Euler3 = [number, number, number];
type Pose = Record<string, Euler3>;

const TAU = Math.PI * 2;
const SIDES = [['L', 0], ['R', 0.5]] as const; // R leg is half a cycle behind L
const BONES = [
  'hips', 'spine', 'chest', 'neck', 'head', 'hair_pony', 'sash_tie',
  ...(['L', 'R'] as const).flatMap(s => [
    'upperarm_' + s, 'forearm_' + s, 'hand_' + s, 'thigh_' + s, 'calf_' + s, 'foot_' + s,
    'cloth_skirt_' + s, 'cloth_hem_' + s,
  ]),
];

const pos = (x: number) => Math.max(0, x);
const ease = (p: number) => (1 - Math.cos(TAU * p)) / 2; // 0 -> 1 -> 0 over a cycle

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const ss = (a: number, b: number, p: number) => { const t = clamp01((p - a) / (b - a)); return t * t * (3 - 2 * t); };

function sample(name: string, duration: number, pose: (p: number) => Pose, keys = 41,
  height?: (p: number, ground: number) => number): THREE.AnimationClip {
  const times: number[] = [];
  const values = new Map<string, number[]>(BONES.map(b => [b, []]));
  const prev = new Map<string, THREE.Quaternion>();
  const e = new THREE.Euler(0, 0, 0, 'XYZ');
  for (let i = 0; i < keys; i++) {
    const p = i === keys - 1 ? 0 : i / (keys - 1); // exact loop closure
    times.push((i / (keys - 1)) * duration);
    const frame = pose(p);
    for (const bone of BONES) {
      const [x, y, z] = frame[bone] ?? [0, 0, 0];
      const q = new THREE.Quaternion().setFromEuler(e.set(x, y, z));
      const last = prev.get(bone);
      if (last && last.dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w); // hemisphere continuity
      prev.set(bone, q);
      values.get(bone)!.push(q.x, q.y, q.z, q.w);
    }
  }
  const tracks:THREE.KeyframeTrack[] = BONES.map(b => new THREE.QuaternionKeyframeTrack(b + '.quaternion', times, values.get(b)!));
  // Compensate for leg shortening in the 0.88 m hips / 0.11 m ankle rig.
  if(name!=='Climb_Cycle'){
    const coords=times.flatMap((_,i)=>{
      const p=i===keys-1?0:i/(keys-1); // same phase as rotations -> exact loop closure
      const frame=pose(p);
      const extension=Math.max(...SIDES.map(([s])=>{
        const a=frame.hips[0]+frame['thigh_'+s][0];
        return .41*Math.cos(a)+.35*Math.cos(a+frame['calf_'+s][0]);
      }));
      const ground=Math.max(name==='Run_Cycle'?.81:0,.12+extension);
      return [0,height?height(p,ground):ground,0];
    });
    tracks.push(new THREE.VectorKeyframeTrack('hips.position',times,coords));
  }
  return new THREE.AnimationClip(name, duration, tracks);
}

/** Secondary follow-through: cloth/hair driven by lagged primary motion. */
function secondary(out: Pose, pose: (p: number) => Pose, p: number, lag: number, gain: number) {
  const late = pose((p - lag + 1) % 1);
  for (const [s] of SIDES) {
    const t = late['thigh_' + s]![0], k = late['calf_' + s]![0];
    // Skirt follows thigh swing (reduced so it does not clip), hem trails knee.
    out['cloth_skirt_' + s] = [0.55 * t * gain, 0, 0];
    out['cloth_hem_' + s] = [(0.18 * k - 0.08 * t) * gain, 0, 0];
  }
  const h = late['hips']!, c = late['chest']!;
  out['hair_pony'] = [-(h[0] + c[0]) * 0.6 * gain + 0.04 * gain * Math.sin(TAU * p * 2), -c[1] * 0.8 * gain, -h[2] * 1.2 * gain];
  out['sash_tie'] = [-h[0] * 0.5 * gain, -h[1] * 0.6 * gain, -h[2] * 0.8 * gain];
}

/** Foot pitch that keeps the sole level with the ground given the chain above it. */
const flatFoot = (hipsX: number, thighX: number, calfX: number) => -(hipsX + thighX + calfX);

function walkPrimary(p: number): Pose {
  const w = TAU * p, out: Pose = {};
  const hipsX = 0.03;
  out.hips = [hipsX, 0.07 * Math.sin(w), 0.03 * Math.cos(w)]; // yaw + pelvic list
  out.spine = [0.01, -0.035 * Math.sin(w), -0.015 * Math.cos(w)];
  out.chest = [0.015 + 0.01 * Math.cos(2 * w), -0.05 * Math.sin(w), -0.015 * Math.cos(w)];
  out.neck = [-0.02, 0.03 * Math.sin(w), 0];
  out.head = [-0.02 - 0.008 * Math.cos(2 * w), 0.02 * Math.sin(w), 0];
  for (const [s, off] of SIDES) {
    const u = TAU * (p + off);
    const sign = s === 'L' ? 1 : -1;
    // Stance u in [0, PI): thigh moves forward(-0.30) -> back(+0.30) with knee nearly straight.
    const thighWorld = -0.30 * Math.cos(u) - 0.06 * pos(-Math.sin(u)) * Math.cos(u);
    const swing = pos(-Math.sin(u));
    const knee = 0.06 + 0.08 * pos(Math.sin(2 * u)) * (Math.sin(u) > 0 ? 1 : 0) + 1.05 * Math.pow(swing, 1.3)
      * (0.6 + 0.4 * Math.cos(u - 1.2 * Math.PI));
    const thigh = thighWorld - hipsX;
    out['thigh_' + s] = [thigh, 0, sign * 0.02];
    out['calf_' + s] = [knee, 0, 0];
    const toeOff = 0.23 * pos(Math.cos(u - Math.PI)) ** 8;
    const heelStrike = 0.14 * pos(Math.cos(u)) ** 6; // dorsiflexed ankle at initial contact
    out['foot_' + s] = [flatFoot(hipsX, thigh, knee) + toeOff - 0.12 * swing - heelStrike, 0, 0];
    const arm = 0.24 * Math.cos(u); // contralateral: arm back when same-side leg forward
    out['upperarm_' + s] = [arm, sign * 0.03 * Math.cos(u), sign * 0.06];
    out['forearm_' + s] = [-0.18 - 0.12 * pos(-Math.cos(u - 0.4)), 0, 0]; // elbow lags shoulder
    out['hand_' + s] = [0.05 * Math.cos(u - 0.6), 0, 0];
  }
  return out;
}

function runPrimary(p: number): Pose {
  const w = TAU * p, out: Pose = {};
  const hipsX = 0.1;
  out.hips = [hipsX + 0.02 * Math.cos(2 * w), 0.1 * Math.sin(w), 0.04 * Math.cos(w)];
  out.spine = [0.04, -0.06 * Math.sin(w), -0.02 * Math.cos(w)];
  out.chest = [0.05 + 0.02 * Math.cos(2 * w), -0.09 * Math.sin(w), -0.02 * Math.cos(w)];
  out.neck = [-0.08, 0.05 * Math.sin(w), 0];
  out.head = [-0.06 - 0.02 * Math.cos(2 * w), 0.04 * Math.sin(w), 0];
  for (const [s, off] of SIDES) {
    const u = TAU * (p + off);
    const sign = s === 'L' ? 1 : -1;
    const swing = pos(-Math.sin(u));
    const thighWorld = -0.45 * Math.cos(u) - 0.25 * swing + 0.05;
    const knee = 0.22 + 0.15 * pos(Math.sin(u)) + 1.55 * Math.pow(swing, 1.1);
    const thigh = thighWorld - hipsX;
    out['thigh_' + s] = [thigh, 0, sign * 0.025];
    out['calf_' + s] = [knee, 0, 0];
    out['foot_' + s] = [flatFoot(hipsX, thigh, knee) + 0.3 * pos(Math.sin(u - 0.6 * Math.PI)) - 0.15 * swing, 0, 0];
    out['upperarm_' + s] = [0.55 * Math.cos(u) + 0.05, sign * 0.08 * Math.cos(u), sign * 0.1]; // slight cross-body
    out['forearm_' + s] = [-1.25 - 0.25 * pos(-Math.cos(u - 0.35)), 0, 0];
    out['hand_' + s] = [0.08 * Math.cos(u - 0.7), 0, 0];
  }
  return out;
}

// Ladder-style climb in place: contralateral reach (L hand high while R knee high).
function climbPrimary(p: number): Pose {
  const w = TAU * p, out: Pose = {};
  const hipsX = 0.08;
  out.hips = [hipsX, 0.05 * Math.sin(w), 0.05 * Math.cos(w)];
  out.spine = [0.04, -0.03 * Math.sin(w), -0.03 * Math.cos(w)];
  out.chest = [0.06, -0.05 * Math.sin(w), -0.03 * Math.cos(w)];
  out.neck = [-0.15, 0, 0];
  out.head = [-0.2 + 0.05 * Math.cos(w), 0.04 * Math.sin(w), 0];
  for (const [s, off] of SIDES) {
    const u = TAU * (p + off);
    const sign = s === 'L' ? 1 : -1;
    const reach = (1 + Math.cos(u)) / 2;       // arm high at u=0
    const step = (1 - Math.cos(u)) / 2;        // same-side leg high at u=PI
    const thigh = -0.15 - 1.05 * step - hipsX;
    const knee = 0.2 + 1.35 * step;
    out['thigh_' + s] = [thigh, 0, sign * 0.05];
    out['calf_' + s] = [knee, 0, 0];
    out['foot_' + s] = [flatFoot(hipsX, thigh, knee) + 0.1 * (1 - step), 0, 0];
    out['upperarm_' + s] = [-1.7 - 0.95 * reach, 0, sign * (0.12 - 0.08 * reach)];
    out['forearm_' + s] = [-1.1 + 0.85 * reach, 0, 0];
    out['hand_' + s] = [0.25 - 0.2 * reach, 0, 0];
  }
  return out;
}

// Squat depth drives the hip translation calculated in sample().
function squatPrimary(p: number): Pose {
  const d = ease(p), out: Pose = {};
  const hipsX = 0.32 * d;
  out.hips = [hipsX, 0, 0];
  out.spine = [0.06 * d, 0, 0];
  out.chest = [0.04 * d, 0, 0];
  out.neck = [-0.12 * d, 0, 0];
  out.head = [-0.18 * d, 0, 0];
  for (const [s] of SIDES) {
    const sign = s === 'L' ? 1 : -1;
    const thigh = -0.85 * d - hipsX;
    const knee = 1.2 * d;
    out['thigh_' + s] = [thigh, 0, sign * 0.12 * d]; // knees track over toes
    out['calf_' + s] = [knee, 0, -sign * 0.06 * d];
    out['foot_' + s] = [flatFoot(hipsX, thigh, knee), 0, 0];
    out['upperarm_' + s] = [-1.35 * d - hipsX * 0.5, 0, sign * 0.05 * d];
    out['forearm_' + s] = [-0.15 * d, 0, 0];
    out['hand_' + s] = [0.05 * d, 0, 0];
  }
  return out;
}

// Vertical jump: stand -> anticipation crouch -> takeoff -> parabolic flight -> landing absorb -> recover.
const jumpAnt = (p: number) => ss(0.08, 0.30, p) * (1 - ss(0.32, 0.42, p));
const jumpLand = (p: number) => 0.75 * ss(0.69, 0.76, p) * (1 - ss(0.78, 0.98, p));
const jumpToe = (p: number) => ss(0.34, 0.42, p) * (1 - ss(0.62, 0.71, p));
const jumpAir = (p: number) => ss(0.38, 0.43, p) * (1 - ss(0.69, 0.72, p));
const jumpFlight = (p: number) => clamp01((p - 0.42) / 0.28);

function jumpPrimary(p: number): Pose {
  const out: Pose = {};
  const lagged = (q: number) => jumpAnt(q) + jumpLand(q);
  const c = lagged(p), cLag = lagged((p - 0.03 + 1) % 1), cLag2 = lagged((p - 0.06 + 1) % 1);
  const f = jumpFlight(p), air = Math.sin(Math.PI * f) * (f > 0 && f < 1 ? 1 : 0);
  const up = ss(0.30, 0.44, p) * (1 - ss(0.50, 0.74, p)); // arm drive overhead
  const toe = jumpToe(p);
  const hipsX = 0.45 * c - 0.06 * air;
  out.hips = [hipsX, 0, 0];
  out.spine = [0.10 * cLag - 0.05 * air, 0, 0];   // spine follows hips with lag
  out.chest = [0.08 * cLag2 - 0.04 * air, 0, 0];  // chest lags further
  out.neck = [-0.22 * cLag - 0.08 * up, 0, 0];     // keep gaze level, look up at takeoff
  out.head = [-0.22 * cLag2 - 0.06 * up + 0.05 * air, 0, 0];
  for (const [s] of SIDES) {
    const sign = s === 'L' ? 1 : -1;
    const thigh = -1.1 * c - hipsX - 0.4 * air;
    const knee = 1.6 * c + 0.6 * air;
    out['thigh_' + s] = [thigh, 0, sign * (0.03 + 0.06 * c)];
    out['calf_' + s] = [knee, 0, -sign * 0.03 * c];
    out['foot_' + s] = [flatFoot(hipsX, thigh, knee) + 0.7 * toe, 0, 0];
    const ant = jumpAnt(p), land = jumpLand(p);
    out['upperarm_' + s] = [0.8 * ant - 2.6 * up - 0.6 * land, 0, sign * (0.08 + 0.15 * up + 0.2 * land)];
    out['forearm_' + s] = [-0.15 - 0.35 * up - 0.4 * land - 0.2 * ant, 0, 0];
    out['hand_' + s] = [0.35 * jumpAnt((p - 0.03 + 1) % 1) - 0.25 * up + 0.2 * land, 0, 0];
  }
  return out;
}

const jumpHeight = (p: number, ground: number) => {
  const f = jumpFlight(p), a = jumpAir(p);
  return (1 - a) * (ground + 0.08 * jumpToe(p)) + a * (0.96 + (9.81*(1.6*.28)**2/8) * 4 * f * (1 - f));
};

// V6.5.14: planted stance foot (both primaries plant while sin(u) > 0; IK blends out at contact edges).
const walkStance = withStanceIK(walkPrimary, { offsets: SIDES, contact: 0.5 });
const runStance = withStanceIK(runPrimary, { offsets: SIDES, contact: 0.5 });

function withSecondary(primary: (p: number) => Pose, lag: number, gain: number) {
  return (p: number): Pose => {
    const out = primary(p);
    secondary(out, primary, p, lag, gain);
    return out;
  };
}

export function movementClips(sway=1): THREE.AnimationClip[] {
  const clips = [
    sample('Walk_Cycle', 1.1, withSecondary(walkStance, 0.06, 1)),
    sample('Run_Cycle', 0.7, withSecondary(runStance, 0.08, 0.8)),
    sample('Climb_Cycle', 1.8, withSecondary(climbPrimary, 0.05, 0.6)),
    sample('Squat_Test', 2.4, withSecondary(squatPrimary, 0.04, 0.5)),
    sample('Jump_Cycle', 1.6, withSecondary(jumpPrimary, 0.05, 0.7), 41, jumpHeight),
  ];
  if(sway!==1)for(const clip of clips)for(const track of clip.tracks){
    if(!/^(cloth_|sash_tie)/.test(track.name))continue;
    for(let i=0;i<track.values.length;i+=4){
      new THREE.Quaternion().identity().slerp(new THREE.Quaternion().fromArray(track.values,i),sway).normalize().toArray(track.values,i);
    }
  }
  return clips;
}
