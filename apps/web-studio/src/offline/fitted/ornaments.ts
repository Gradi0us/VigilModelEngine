import * as THREE from 'three';
import {mix,neckProfile} from './measure';
import type {Builder} from './builder';
import {rigid} from '../geometry/rig';
import type {Point} from '../geometry/surfaces';

export function fittedOrnaments(b:Builder){
  const {f,spec,cord,oval,piece,xyz,h,metal,trim,jade,dark,hips,chest,sheet,ivory}=b;
  const d=spec?.details;
  const B=f.belt,c=f.shift(B),x=f.offset,w=f.waist;
  const tie=rigid('sash_tie');
  function ring(name:string,p:Point,r:number,anchor=chest){
    piece(name,new THREE.TorusGeometry(h*r,h*.0026,8,24).translate(...xyz(p)),jade,anchor,false);
  }
  if(f.style.trousers||!d)return;
  if(d.necklace&&d.necklace!=='none'){
    const {socket}=neckProfile(f.chin,f.faceHeight);
    const top=f.chin+.021;
    const end=Math.max(.226,top+.033);
    for(const s of [-1,1]){
      cord('neck_cord_'+s,[[x+s*socket,top,-.004],
        [x+s*(socket+.002),mix(top,end,.25),.023],
        [x+s*.014,mix(top,end,.61),.052],[x,end,.07]],.00082,dark,chest);
    }
    ring('neck_jade',[x,end+.006,.071],.007);
    oval('neck_pearl',[x,end+.006,.074],[.004,.005,.003],jade,chest,10,false);
    if(d?.necklace==='drop') oval('neck_drop',[x,end+.019,.071],[.002,.004,.002],metal,chest,10,false);
  }
  const rules=spec?.garmentGraph?.decisions;
  const tieVote=rules?.waistTie;
  const knot=tieVote&&tieVote.confidence>=.58?tieVote.value==='knot':d.belt==='knotted';
  if(f.style.sleeve==='flared'||!knot)return;
  for(const s of [-1,1]){
    const label=s>0?'L':'R';
    cord('waist_loop_'+label,[[c-s*w,B-.009,.035],[c-s*w*.65,B-.01,.063],
      [c,B,.076],[c+s*w*.7,B+.009,.064],[c+s*w,B+.014,.034]],.0034,ivory,hips,true);
    // A hanging tie alone does not imply two jade rings. Require
    // explicit jewellery evidence before placing raised discs.
    const pendant=rules?.pendantSide;
    const onSide=pendant?pendant.confidence>=.58&&['both',s>0?'right':'left'].includes(pendant.value):
      d.hanging==='both'||d.hanging===(s===1?'viewer_right':'viewer_left');
    if(d.ornament==='stone'&&onSide){
      const xt=c+s*w*.865;
      cord('jade_cord_'+label,[[c,B,.08],[xt,B+.022,.068],[xt,B+.049,.081],[xt,B+.104,.082]],.002,dark,tie);
      for(const k of [0,1]){
        ring(k?'sash_disc_'+label:'sash_top_'+label,[xt+k*.003*s,B+.056+k*.029,.086],.0076,tie);
      }
      oval('sash_stone_'+label,[xt,B+.114,.088],[.004,.007,.004],jade,tie,10,false);
      sheet('sash_ribbon_'+label,5,18,(u,v)=>[xt+.006*v*s+(u-.5)*.014,B+.117+v*.103,.088+.005*Math.sin(5*v)],ivory,tie,.001);
    }
  }
  oval('waist_knot',[c,B,.078],[.009,.006,.005],ivory,hips,10);
}
