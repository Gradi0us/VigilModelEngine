import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { analyzePixels, applyReferenceTexture } from '../analysis.ts';

function figure(transparent = false, armWidth = 0) {
  const width = 120, height = 200, data = new Uint8ClampedArray(width * height * 4);
  function rect(x, y, w, h, color) {
    for (let yy=y; yy<y+h; yy++) for (let xx=x; xx<x+w; xx++) data.set(color, (yy*width+xx)*4);
  }
  rect(0,0,width,height,[211,216,218,transparent?0:255]);
  rect(52,12,16,9,[48,33,29,255]);
  rect(53,21,14,17,[208,162,134,255]);
  rect(42,38,36,58,[110,101,73,255]);
  rect(42-armWidth,45,36+2*armWidth,6,[125,113,84,255]);
  rect(40,86,40,90,[110,101,73,255]);
  rect(38,177,3,3,[10,12,14,255]);
  return {width,height,data};
}
test('retains connected subjects on transparent and uniform backgrounds, drops detached pixels', () => {
  for (const alpha of [true,false]) {
    const a=analyzePixels(figure(alpha));
    assert.deepEqual(a.bounds,{x:40,y:12,w:40,h:164});
    assert.equal(a.mask[178*120+39],0);
    assert.equal(a.colors.cloth,'#6e6549');
    assert.equal(a.colors.skin,'#d0a286');
    assert.ok(a.faceBounds.y >= 12 && a.faceBounds.y < 30);
  }
});
test('arm spread leaves waist width and height stable', () => {
  const a=analyzePixels(figure()), b=analyzePixels(figure(false,15));
  assert.equal(a.proportions.waistWidth,b.proportions.waistWidth);
  assert.equal(a.bounds.h,b.bounds.h);
});
test('empty image returns an actionable error', () => {
  const im=figure(); im.data.fill(0);
  assert.throws(() => analyzePixels(im), /Không tìm/);
});
test('bakes source facial features into the marked mesh only', () => {
  const im=figure();
  for(let y=24;y<28;y++) for(let x=56;x<59;x++) im.data.set([35,41,42,255],(y*im.width+x)*4);
  const a=analyzePixels(im), group=new THREE.Group();
  const material=new THREE.MeshStandardMaterial();
  const head=new THREE.Mesh(new THREE.SphereGeometry(1,16,10),material), cloth=new THREE.Mesh(new THREE.BoxGeometry(),material);
  head.userData.referenceRegion='face'; group.add(cloth,head);
  applyReferenceTexture(group,a);
  const pixels=head.material.map.image.data;
  assert.ok(pixels.some((v,i)=>i%4===0&&v<100));
  assert.equal(cloth.material.map,null);
  assert.equal(head.material.map.image.width,256);
});
