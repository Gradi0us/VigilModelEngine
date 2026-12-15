// Work from the original pixels. Never run inference on a texture already projected onto a mesh.
self.exports={};
importScripts('./runtime/vision.js');
const {HandLandmarker,FilesetResolver}=self.exports;
self.onmessage=async({data:{file,bounds,width,height}})=>{
  let detector,source;
  try{
    const base=new URL('./',self.location.href).href;
    const fileset=await FilesetResolver.forVisionTasks(base+'runtime');
    try{
      detector=await HandLandmarker.createFromOptions(fileset,{
        baseOptions:{modelAssetPath:base+'hand_landmarker.task',delegate:'GPU'},
        runningMode:'IMAGE',numHands:2,minHandDetectionConfidence:.27,minHandPresenceConfidence:.37
      });
    }catch{
      detector=await HandLandmarker.createFromOptions(fileset,{
        baseOptions:{modelAssetPath:base+'hand_landmarker.task',delegate:'CPU'},
        runningMode:'IMAGE',numHands:2,minHandDetectionConfidence:.27,minHandPresenceConfidence:.37
      });
    }
    source=await createImageBitmap(file);
    const n=448,c=new OffscreenCanvas(n,n),ctx=c.getContext('2d',{willReadFrequently:true});
    const hands={};
    for(const side of [-1,1]){
      const id=side>0?'right':'left';
      const X=(bounds.x+bounds.w*.5+side*Math.min(.155*bounds.h,.39*bounds.w))/width*source.width;
      const H=bounds.h/height*source.height;
      for(const [span,level,flip] of [[.205,.5],[.31,.49],[.145,.51],[.19,.502,true],[.29,.48,true]]){
        const size=span*H,Y=bounds.y/height*source.height+level*H;
        ctx.fillStyle='#888';ctx.fillRect(0,0,n,n);
        ctx.save();
        if(flip)ctx.setTransform(-1,0,0,-1,n,n);
        ctx.drawImage(source,X-size*.5,Y-size*.5,size,size,0,0,n,n);
        ctx.restore();
        const result=detector.detect(c);
        for(const points of result.landmarks){
          const p=points.map(q=>[(X+(q.x-.5)*size*(flip?-1:1))/source.width,(Y+(q.y-.5)*size*(flip?-1:1))/source.height,q.z*span]);
          const length=Math.hypot((p[12][0]-p[0][0])*width,(p[12][1]-p[0][1])*height)/bounds.h;
          const across=Math.hypot((p[5][0]-p[17][0])*width,(p[5][1]-p[17][1])*height)/bounds.h;
          const dy=(p[9][1]-p[0][1])*height/bounds.h;
          const t=(p[0][1]*height-bounds.y)/bounds.h;
          if(length>.034&&length<.142&&across>.006&&across<.071&&dy>.008&&t>.34&&t<.56&&
            p.every(q=>q.every(Number.isFinite)&&q[0]>=0&&q[0]<=1&&q[1]>=0&&q[1]<=1)){
            hands[id]=p;
            break;
          }
        }
        if(hands[id])break;
      }
    }
    self.postMessage(hands);
  }catch(e){self.postMessage({error:String(e)});}
  finally{detector?.close();source?.close();}
};
