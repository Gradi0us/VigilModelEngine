import * as T from 'three';
import {clamp,smooth} from './measure';

// Single closed pinna. Local coordinates run towards the face (u)
// and crown (v). The back sinks into the measured temporal surface.
export function auricle(skull:T.BufferGeometry,cx:number,side:number){
  const p=skull.attributes.position;
  const height=p.getY(10)-p.getY(152);
  const cy=(p.getY(33)+p.getY(263)+2*p.getY(2))*.25;
  const cz=-.035*height;
  const ray=new T.Ray(new T.Vector3(cx+side*height,cy,cz),new T.Vector3(-side,0,0));
  const point=new T.Vector3(),vs=[new T.Vector3(),new T.Vector3(),new T.Vector3()];
  let radius=0;
  for(let i=0;i<skull.index!.count;i+=3){
    vs.forEach((v,k)=>v.fromBufferAttribute(p,skull.index!.getX(i+k)));
    if(ray.intersectTriangle(vs[0],vs[1],vs[2],false,point))
      radius=Math.max(radius,side*(point.x-cx));
  }
  const root=clamp(radius||.38*height,.28*height,.49*height);
  const size=clamp(height*.162,.018,.032);
  const pos:number[]=[],colors:number[]=[],tri:number[]=[];
  const n=48,rows=24;
  const bell=(d:number,w:number)=>Math.exp(-(d*d)/(w*w));
  function vertex(r:number,t:number,back=false){
    const u=r*Math.cos(t),v=r*Math.sin(t);
    const z=.51*u*(1+.18*v)-.16*v-.065*v*v;
    const bowl=bell(u-.12,.45)*bell(v+.06,.42);
    const crest=bell(r-.81,.13)*smooth((v+.8)/.55)*(1-.72*smooth((u-.52)/.34));
    const fold=bell(u+.32-.46*v,.17)*bell(v-.14,.52);
    const tragus=bell(u-.56,.2)*bell(v+.14,.24);
    const lobe=bell(v+.74,.27);
    const depth=back?-.36:.215+.16*crest+.09*fold+.13*tragus+.08*lobe-.15*bowl;
    const out=.075-.23*z+depth*Math.sqrt(Math.max(0,1-r*r));
    // Soft occlusion at the concha and inside the upper rim.
    const ao=back?.94:1-.48*bowl-.16*bell(r-.61,.15)*smooth((v+.65)/.43);
    colors.push(ao,ao*(1-.12*bowl),ao*(1-.09*bowl));
    pos.push(cx+side*(root+size*out),cy+size*v,cz+size*z);
    return pos.length/3-1;
  }
  const front=vertex(0,0),rear=vertex(0,0,true);
  const edge=Array.from({length:n},(_,j)=>vertex(1,2*Math.PI*j/n));
  for(const back of [false,true]){
    let prev=Array<number>(n).fill(back?rear:front);
    const total=back?6:rows;
    function face(a:number,b:number,c:number){
      if(side*(back?-1:1)>0)tri.push(a,c,b);else tri.push(a,b,c);
    }
    for(let i=1;i<=total;i++){
      const line=i===total?edge:edge.map((_,j)=>vertex(Math.sin(Math.PI*.5*i/total),2*Math.PI*j/n,back));
      for(let j=0;j<n;j++){
        const k=(j+1)%n;
        face(prev[j],line[j],line[k]);
        if(i>1)face(prev[j],line[k],prev[k]);
      }
      prev=line;
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.userData.anchor={cy,cz,root,size};
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  g.setIndex(tri);g.computeVertexNormals();
  return g;
}
