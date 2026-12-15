import * as T from 'three';

// Integrate residual motion over baked contact envelopes. Restore the base
// before mixer.update: Three skips writes when a key is unchanged.
type Driver={bone:T.Bone,base:T.Vector3,q:T.Quaternion,row:number,layer:number,side:number};
const h=1/120;
const layers=['skirt','apron','lining','outer'];
const clamp=T.MathUtils.clamp;
export class FlowDynamics {
  private cloth:Driver[]=[];
  private locks:Driver[]=[];
  private pendants:Driver[]=[];
  private gain=0;
  private head?:T.Bone;
  private previous=new T.Vector3();
  private now=new T.Vector3();
  private velocity=new T.Vector3();
  private delta=new T.Vector3();
  private initialized=false;
  private applied=false;
  private angle=new T.Quaternion();
  private axis=new T.Vector3(0,0,1);
  private time=0;
  private carry=0;
  private x=new Float64Array(128);
  private speed=new Float64Array(128);
  private before=new Float64Array(128);
  private lambda=new Float64Array(128);
  private swing=new Float64Array(24);
  private spin=new Float64Array(24);
  constructor(root:T.Object3D){
    root.traverse(o=>{
      if(o.userData.secondary?.method==='flow-14')this.gain=clamp(o.userData.secondary.gain,0,2);
      if(!(o instanceof T.Bone))return;
      if(o.name==='head')this.head=o;
      const [type,k,j,s]=o.name.split('_');
      if(!['fabric','tress','inertia'].includes(type))return;
      const d={bone:o,base:o.position.clone(),q:o.quaternion.clone(),layer:0,row:0,side:0};
      if(type==='fabric'&&layers.includes(k)){
        d.layer=layers.indexOf(k);d.row=Number(j);d.side=Number(s);this.cloth.push(d);
      }else if(type==='tress'){
        d.layer=Number(k);d.row=Number(j);this.locks.push(d);
      }else if(type==='inertia'){
        d.layer=k==='wrap'?16:k==='temple'?17:k==='pendant'?18:19;
        d.side=j==='R'?-1:1;this.pendants.push(d);
      }
    });
  }
  restore(){
    if(!this.applied)return;
    for(const d of this.cloth)d.bone.position.copy(d.base);
    for(const d of this.locks)d.bone.position.copy(d.base);
    for(const d of this.pendants)d.bone.quaternion.copy(d.q);
    this.applied=false;
  }
  reset(){
    this.restore();this.initialized=false;this.carry=this.time=0;
    this.x.fill(0);this.speed.fill(0);this.swing.fill(0);this.spin.fill(0);
  }
  private step(acc:number,bounce:number,wind:number){
    this.time+=h;
    for(let i=0;i<20;i++){
      const rate=i===16?28:i===17?21:i===18?15:i===19?10:10+i%5*.53;
      const drive=i>=16?-acc*(i===16?.003:.011):-.002*acc+.012*wind*Math.sin(6*this.time+.6*i);
      this.spin[i]+=h*(rate*rate*(drive-this.swing[i])-1.35*rate*this.spin[i]);
      this.swing[i]+=h*this.spin[i];
    }
    if(!this.cloth.length)return;
    // Scalar XPBD stretch constraints along each side of the four cages.
    // Outward displacements only. The inner surface acts as a hard contact.
    this.before.set(this.x);this.lambda.fill(0);
    for(let i=0;i<128;i++){
      const row=i%16,k=i>>5,sign=i&16?-1:1;
      const force=.65+wind*(1.7+sign*Math.sin(this.time*7-.24*row-k))+.08*bounce;
      this.x[i]+=h*(.94*this.speed[i]+h*(force*(1-row/15)*(1+k*.45)-260*this.x[i]));
    }
    const alpha=.00018/(h*h);
    for(let pass=0;pass<5;pass++)for(let i=0;i<128;i++){
      const row=i%16;
      if(row===15){this.x[i]=0;continue;}
      const dl=-(this.x[i]-this.x[i+1]+alpha*this.lambda[i])/(alpha+(row===14?1:2));
      this.lambda[i]+=dl;this.x[i]+=dl;
      if(row<14)this.x[i+1]-=dl;
      this.x[i]=clamp(this.x[i],i<32?0:this.x[i-32],.042*(1-row/15));
    }
    for(let i=0;i<128;i++)this.speed[i]=(this.x[i]-this.before[i])/h;
  }
  update(dt:number,clip:string){
    if(!this.gain||!this.head||dt<=0||clip==='Hand_Grip')return;
    this.restore();
    if(dt>.12)this.reset();
    dt=clamp(dt,.0001,.1);
    this.head.getWorldPosition(this.now);
    if(!this.initialized){this.previous.copy(this.now);this.velocity.setScalar(0);this.initialized=true;}
    this.delta.subVectors(this.now,this.previous).divideScalar(dt);
    this.previous.copy(this.now);
    const ax=clamp((this.delta.x-this.velocity.x)*18,-12,12);
    const ay=clamp((this.delta.y-this.velocity.y)*18,-14,14);
    this.velocity.lerp(this.delta,1-Math.exp(-18*dt));
    this.carry+=dt;
    while(this.carry>=h){this.step(ax,ay,clip==='Run_Cycle'?1:clip==='Walk_Cycle'?.45:.14);this.carry-=h;}
    for(const d of this.cloth){
      d.base.copy(d.bone.position);
      const i=d.layer*32+d.side*16+d.row;
      d.bone.position.z+=(d.side?-1:1)*this.x[i]*this.gain;
    }
    for(const d of this.locks){
      d.base.copy(d.bone.position);
      const free=T.MathUtils.smoothstep(d.row,1,16);
      d.bone.position.x+=free*this.swing[d.layer]*this.gain;
      d.bone.position.z-=free*Math.abs(this.swing[d.layer])*.35*this.gain;
    }
    for(const d of this.pendants){
      d.q.copy(d.bone.quaternion);
      d.bone.quaternion.multiply(this.angle.setFromAxisAngle(this.axis,this.swing[d.layer]*this.gain*d.side));
    }
    this.applied=true;
  }
}
