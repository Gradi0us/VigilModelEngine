// Isolate the classic MediaPipe runtime from Three's ES module worker.
self.exports = {};
importScripts('./runtime/vision.js');
const { FaceLandmarker, FilesetResolver } = self.exports;
self.onmessage = async ({data:{file, box, width, height}}) => {
  let detector, bitmap;
  try {
    const base = new URL('./',self.location.href).href;
    const fileset = await FilesetResolver.forVisionTasks(base+'runtime');
    try {
      detector = await FaceLandmarker.createFromOptions(fileset, {
        baseOptions:{modelAssetPath:base+'face_landmarker.task',delegate:'GPU'},
        runningMode:'IMAGE', numFaces:1, minFaceDetectionConfidence:.42,
        minFacePresenceConfidence:.52
      });
    } catch {
      detector = await FaceLandmarker.createFromOptions(fileset, {
        baseOptions:{modelAssetPath:base+'face_landmarker.task',delegate:'CPU'},
        runningMode:'IMAGE', numFaces:1, minFaceDetectionConfidence:.42,
        minFacePresenceConfidence:.52
      });
    }
    bitmap = await createImageBitmap(file);
    const closeUp=!box;
    const scale=closeUp ? 1 : bitmap.height/height;
    const cx=closeUp ? bitmap.width/2 : (box.x+box.w/2)*bitmap.width/width;
    const cy=closeUp ? bitmap.height*.46 : (box.y+box.h/2)*scale;
    // Re-read the original file, never the resized segmentation bitmap.
    for (const size of (closeUp ? [1,.7,1.35] : [2.1,3.2,1.55])) {
      const span = Math.round(closeUp ? Math.max(bitmap.width,bitmap.height)*size : Math.max(box.h*size, height*.15)*scale);
      const left = Math.round(cx-span/2), top=Math.round(cy-span/2);
      const n=Math.min(1024,Math.max(768,span));
      const canvas=new OffscreenCanvas(n,n);
      const ctx=canvas.getContext('2d',{willReadFrequently:true});
      ctx.imageSmoothingQuality='high';
      ctx.drawImage(bitmap,left,top,span,span,0,0,n,n);
      const points = detector.detect(canvas).faceLandmarks[0];
      if(!points || points.length<478) continue;
      const eyeDistance = Math.hypot(points[33].x-points[263].x,points[33].y-points[263].y);
      const headHeight = points[152].y-points[10].y;
      if (!(headHeight>.12 && headHeight<.94 && eyeDistance>.28*headHeight &&
            eyeDistance<.96*headHeight && points[1].y>points[168].y &&
            points[1].y<points[152].y && Math.abs(points[1].x-.5)<.29)) continue;
      const pixels=ctx.getImageData(0,0,n,n);
      const indices=FaceLandmarker.FACE_LANDMARKS_TESSELATION.map(edge=>edge.start);
      const rim=FaceLandmarker.FACE_LANDMARKS_FACE_OVAL.map(edge=>edge.start);
      postMessage({points,indices,rim,pixels,span,left,top,closeUp,sourceHeight:bitmap.height},[pixels.data.buffer]);
      return;
    }
    postMessage({error:'No reliable face detected'});
  } catch(e) { postMessage({error:String(e)}); }
  finally { detector?.close(); bitmap?.close(); }
};
