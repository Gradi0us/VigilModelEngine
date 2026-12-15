// Classic worker, sharing the local MediaPipe runtime with the face scanner.
self.exports={};
importScripts('./runtime/vision.js');
const {ImageSegmenter,FilesetResolver}=self.exports;
const clamp=x=>Math.max(0,Math.min(1,x));
function smooth(x){x=clamp(x);return x*x*(3-2*x);}
async function personPrior(bitmap,w,h){
  const base=new URL('./',self.location.href).href;
  const fileset=await FilesetResolver.forVisionTasks(base+'runtime');
  let model;
  try{
    model=await ImageSegmenter.createFromOptions(fileset,{
      baseOptions:{modelAssetPath:base+'person.tflite',delegate:'GPU'},
      runningMode:'IMAGE',outputCategoryMask:false,outputConfidenceMasks:true
    });
  }catch{
    model=await ImageSegmenter.createFromOptions(fileset,{
      baseOptions:{modelAssetPath:base+'person.tflite',delegate:'CPU'},
      runningMode:'IMAGE',outputCategoryMask:false,outputConfidenceMasks:true
    });
  }
  const scale=Math.min(1,512/Math.max(w,h));
  const canvas=new OffscreenCanvas(Math.round(w*scale)||1,Math.round(h*scale)||1);
  canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
  try{
    const id=model.getLabels().indexOf('person');
    if(id<0)throw Error('Missing person label');
    const result=model.segment(canvas);
    try{
      const m=result.confidenceMasks[id],prob=m.getAsFloat32Array();
      const out=new Float32Array(w*h);
      for(let y=0;y<h;y++){
        const ty=Math.max(0,(y+.5)*m.height/h-.5),i=Math.floor(ty),dy=ty-i;
        const a=i*m.width,b=Math.min(i+1,m.height-1)*m.width;
        for(let x=0;x<w;x++){
          const tx=Math.max(0,(x+.5)*m.width/w-.5),j=Math.floor(tx),dx=tx-j,k=Math.min(j+1,m.width-1);
          out[y*w+x]=((1-dx)*prob[a+j]+dx*prob[a+k])*(1-dy)+((1-dx)*prob[b+j]+dx*prob[b+k])*dy;
        }
      }
      return out;
    }finally{result.close();}
  }finally{model.close();}
}

// Fit a slowly changing backdrop to each scanline. Reject a studio
// assumption if the edges disagree or contain strong texture.
function background(p,w,h){
  const n=Math.max(2,Math.min(16,w>>5)),bg=new Float32Array(h*6);
  let noise=0,difference=0;
  for(let y=0;y<h;y++){
    const row=y*w;
    for(let s=0;s<2;s++)for(let c=0;c<3;c++){
      const j=6*y+s*3+c;
      for(let x=0;x<n;x++)bg[j]+=p[(row+(s?w-1-x:x))*4+c]/n;
      for(let x=0;x<n;x++)noise+=Math.abs(p[(row+(s?w-1-x:x))*4+c]-bg[j]);
      if(s)difference+=Math.abs(bg[j]-bg[j-3]);
    }
  }
  return {bg,studio:noise/(6*n*h)<4.8&&difference/(3*h)<24};
}
// A segmentation prior can bridge the background between sleeve and belt.
// Only clear pixels connected to a nearly constant backdrop. Preserve
// enclosed highlights and leave transparent inputs and user edits alone.
function clearBackdrop(alpha,p,w,h,bg){
  const rgb=bg.subarray(0,3);
  let same=0;
  for(let i=0;i<bg.length;i++)if(Math.abs(bg[i]-rgb[i%3])<2)same++;
  if(same<bg.length*.98)return;
  const q=new Int32Array(alpha.length),seen=new Uint8Array(alpha.length);
  let start=0,end=0;
  function visit(i){
    if(seen[i])return;
    seen[i]=1;
    for(let c=0;c<3;c++)if(Math.abs(p[4*i+c]-rgb[c])>7)return;
    alpha[i]=0;q[end++]=i;
  }
  for(let y=0;y<h;y++){visit(y*w);visit(y*w+w-1);}
  while(start<end){
    const i=q[start++],x=i%w;
    if(x)visit(i-1);
    if(x<w-1)visit(i+1);
    if(i>=w)visit(i-w);
    if(i<alpha.length-w)visit(i+w);
  }
}
function anchor(alpha,w,h,prior,studio){
  const seen=new Uint8Array(w*h),queue=new Int32Array(w*h);
  let largest=0,selected;
  for(let i=0;i<alpha.length;i++){
    if(seen[i]||alpha[i]<.32)continue;
    let start=0,end=1,score=0;
    queue[0]=i;seen[i]=1;
    function visit(k){
      if(!seen[k]&&alpha[k]>=.32){seen[k]=1;queue[end++]=k;}
    }
    while(start<end){
      const k=queue[start++],x=k%w;
      score+=prior[k]+(studio ? .22 : 0);
      if(x)visit(k-1);
      if(x<w-1)visit(k+1);
      if(k>=w)visit(k-w);
      if(k<alpha.length-w)visit(k+w);
    }
    if(score>largest){largest=score;selected=queue.slice(0,end);}
  }
  if(!selected||largest<w*h*.003)throw Error('Không xác định được người. Thử ảnh rõ hơn hoặc PNG đã tách nền.');
  seen.fill(0);
  let lo=h,hi=0,left=w,right=0;
  for(const i of selected){
    const y=Math.floor(i/w),x=i%w;
    seen[i]=1;
    lo=Math.min(lo,y);hi=Math.max(hi,y);left=Math.min(left,x);right=Math.max(right,x);
  }
  // Keep soft fringes and detached shoes/accessories near the main subject.
  for(let i=0;i<alpha.length;i++){
    if(!alpha[i]||seen[i])continue;
    const y=Math.floor(i/w),x=i%w;
    if(x<left-w*.035||x>right+w*.035||y<lo-h*.045||y>hi+h*.135||
       (prior[i]<.19&&!(studio&&y>hi-.04*h&&x>left&&x<right))){
      alpha[i]=0;
    }
  }
}

// Edge-aware refinement uses colour affinity over a narrow trimap.
// Compare local examples of definite foreground and background, without
// smoothing the interior of sleeves or eyes.
function refine(alpha,p,w,h,studio){
  const copy=alpha.slice(),step=Math.max(1,Math.round(Math.max(w,h)/390));
  const scales=studio?[1,step,step*2,step*4]:[1,step,step*3,step*6,step*10];
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const k=y*w+x,i=k*4,q=copy[k];
    if(q<.002||q>.998)continue;
    let fg=1e6,bg=1e6;
    for(const r of scales)for(let v=-1;v<=1;v++)for(let u=-1;u<=1;u++){
      if(!u&&!v)continue;
      const xx=x+r*u,yy=y+r*v;
      if(xx<0||xx>=w||yy<0||yy>=h)continue;
      const j=yy*w+xx,t=copy[j];
      if(t>.09&&t<.91)continue;
      const a=4*j;
      const d=((p[i]-p[a])**2+(p[i+1]-p[a+1])**2+(p[i+2]-p[a+2])**2)/3+6*r/step;
      if(t>.91)fg=Math.min(fg,d);else bg=Math.min(bg,d);
    }
    if(fg<1e6&&bg<1e6){
      const likelihood=(bg+32)/(fg+bg+64);
      alpha[k]=smooth((q*.46+likelihood*.54-.14)/.72);
    }
  }
}

self.onmessage=async({data:{file,matte}})=>{
  let bitmap;
  try{
    bitmap=await createImageBitmap(file);
    const scale=Math.min(1,2048/Math.max(bitmap.width,bitmap.height));
    const w=Math.max(1,Math.round(bitmap.width*scale)),h=Math.max(1,Math.round(bitmap.height*scale));
    if(Math.min(w,h)<16)throw Error('Ảnh quá nhỏ.');
    const canvas=new OffscreenCanvas(w,h),ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(bitmap,0,0,w,h);
    const image=ctx.getImageData(0,0,w,h),p=image.data;
    let clear=0;
    for(let i=3;i<p.length;i+=4)if(p[i]<100)clear++;
    let method='alpha';
    if(clear<.035*w*h && matte?.method==='BiRefNet-lite' && typeof matte.png==='string' && matte.png.length<6000000){
      const bytes=Uint8Array.from(atob(matte.png),c=>c.charCodeAt(0));
      const header=new DataView(bytes.buffer);
      if(header.getUint32(0)!==0x89504e47||header.getUint32(16)>2048||header.getUint32(20)>2048)throw Error('Invalid matte');
      const mask=await createImageBitmap(new Blob([bytes],{type:'image/png'}));
      try{
        if(Math.abs(mask.width/w-mask.height/h)>.01)throw Error('Wrong matte size');
        ctx.drawImage(mask,0,0,w,h);
        const gray=ctx.getImageData(0,0,w,h).data;
        for(let i=0;i<p.length;i+=4)p[i+3]=Math.min(p[i+3],gray[i]);
        ctx.putImageData(image,0,0);
        method='BiRefNet-lite';
      }finally{mask.close();}
    }else if(clear<.035*w*h){
      const {bg,studio}=background(p,w,h);
      const prior=await personPrior(bitmap,w,h);
      const alpha=new Float32Array(w*h);
      method=studio?'person-studio':'person-scene';
      let people=0;
      for(let y=0;y<h;y++)for(let x=0;x<w;x++){
        const k=y*w+x,j=y*6,t=x/(w-1),q=prior[k];
        if(q>.5)people++;
        if(!studio){alpha[k]=smooth((q-.03)/.62);continue;}
        let d=0;
        for(let c=0;c<3;c++)d+=(p[k*4+c]-bg[j+c]*(1-t)-bg[j+3+c]*t)**2;
        const dist=Math.sqrt(d/3);
        // Require agreement near a soft shadow; retain pale cloth in the core.
        const floor=smooth((y/h-.78)/.13);
        const edge=smooth((dist-5)/13);
        const support=smooth((q-.015)/.4);
        const confident=smooth((q-.39)/.29);
        const contrast=smooth((dist-31-floor*20)/21);
        alpha[k]=Math.max(confident,edge*support,contrast*(1-floor+floor*smooth(q/.18)));
      }
      if(people<w*h*.008)throw Error('Không xác định được người trên nền phức tạp.');
      anchor(alpha,w,h,prior,studio);
      refine(alpha,p,w,h,studio);
      if(studio)clearBackdrop(alpha,p,w,h,bg);
      for(let k=0;k<alpha.length;k++){
        const a=alpha[k];
        if(studio&&a>.12&&a<.98){
          const j=Math.floor(k/w)*6,t=(k%w)/(w-1);
          for(let c=0;c<3;c++){
            const value=p[4*k+c],b=bg[j+c]*(1-t)+bg[j+3+c]*t;
            p[4*k+c]=value+Math.max(-32,Math.min(32,(value-b)*(1-a)/Math.max(.25,a)));
          }
        }
        p[4*k+3]=Math.min(p[4*k+3],Math.round(a*255));
      }
      ctx.putImageData(image,0,0);
    }
    const blob=await canvas.convertToBlob({type:'image/png'});
    self.postMessage({blob,method,width:w,height:h});
  }catch(error){self.postMessage({error:String(error.message||error)});}
  finally{bitmap?.close();}
};
