import * as THREE from 'three';

export type Point = [number, number, number];
export type Ring = [height: number, radiusX: number, radiusZ: number, centerX?: number, centerZ?: number];
const tau = Math.PI * 2;

export function surface(cols: number, rows: number, at: (u: number, v: number) => Point) {
  const positions: number[] = [], uv: number[] = [], indices: number[] = [];
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++) {
      positions.push(...at(i / cols, j / rows));
      uv.push(i / cols, j / rows);
      if (i < cols && j < rows) {
        const a = j * (cols + 1) + i, b = a + cols + 1;
        indices.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

export function loft(rings: Ring[], cols: number, folds = 0, start = 0, end = tau) {
  const g = surface(cols, rings.length - 1, (u, v) => {
    const [y, rx, rz, x = 0, z = 0] = rings[Math.round(v * (rings.length - 1))];
    const a = start + (end - start) * u;
    const offset = folds * (1 - v) ** 1.5 * (Math.sin(11 * a + 1.2 * v) + .38 * Math.sin(17 * a - 2 * v));
    return [x + (rx + offset) * Math.sin(a), y, z + (rz + offset) * Math.cos(a)];
  });
  // A cylindrical UV seam has two vertices but should shade continuously.
  if (Math.abs(end - start - tau) < 1e-5) {
    const n = g.getAttribute('normal');
    for (let j = 0; j < rings.length; j++) {
      const a = j * (cols + 1), b = a + cols;
      const v = new THREE.Vector3().fromBufferAttribute(n,a).add(new THREE.Vector3().fromBufferAttribute(n,b)).normalize();
      n.setXYZ(a,v.x,v.y,v.z); n.setXYZ(b,v.x,v.y,v.z);
    }
  }
  return g;
}

export function line(points: Point[], radius: number, segments = 18) {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p))),segments,radius,6,false);
}

export function ellipsoid(c: Point, scale: Point, cols = 20) {
  return new THREE.SphereGeometry(1,cols,Math.max(6,Math.floor(cols/2))).scale(...scale).translate(...c);
}

/** Close a fabric panel along its four boundaries. Interior faces share the same UV chart. */
export function clothPanel(cols: number, rows: number, at: (u:number,v:number)=>Point, thickness=.002) {
  const outer=surface(cols,rows,at);
  const pos=outer.getAttribute('position'), normal=outer.getAttribute('normal'), tex=outer.getAttribute('uv');
  const count=pos.count;
  const points=new Float32Array(count*6), uv=new Float32Array(count*4);
  for(let i=0;i<count;i++){
    for(const offset of [0,count]){
      const t=offset===0?0:thickness;
      points.set([pos.getX(i)-normal.getX(i)*t,pos.getY(i)-normal.getY(i)*t,pos.getZ(i)-normal.getZ(i)*t],(i+offset)*3);
      uv.set([tex.getX(i),tex.getY(i)],(i+offset)*2);
    }
  }
  const original=outer.index!;
  const faces:number[]=[];
  for(let i=0;i<original.count;i+=3){
    const a=original.getX(i), b=original.getX(i+1), c=original.getX(i+2);
    faces.push(a,b,c,c+count,b+count,a+count);
  }
  function rim(a:number,b:number){faces.push(b,a,a+count,b,a+count,b+count);}
  for(let i=0;i<cols;i++){
    rim(i,i+1);
    rim(rows*(cols+1)+i+1,rows*(cols+1)+i);
  }
  for(let j=0;j<rows;j++){
    const a=j*(cols+1);
    rim(a+cols,a+cols*2+1);
    rim(a+cols+1,a);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.BufferAttribute(points,3));
  g.setAttribute('uv',new THREE.BufferAttribute(uv,2));
  g.setIndex(faces);
  g.computeVertexNormals();
  outer.dispose();
  return g;
}
