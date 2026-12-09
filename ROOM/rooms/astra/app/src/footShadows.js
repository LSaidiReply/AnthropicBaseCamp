import * as THREE from 'three';

export function createFootShadows(scene,performer){
 const geometry=new THREE.PlaneGeometry(1,1);
 const items=[];
 for(const side of ['l','r'])for(const part of ['foot','ball']){
  const material=new THREE.ShaderMaterial({
   transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,
   uniforms:{strength:{value:0}},
   vertexShader:'varying vec2 p;void main(){p=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
   fragmentShader:'varying vec2 p;uniform float strength;void main(){float r=dot(p,p);gl_FragColor=vec4(.019,.016,.014,strength*exp(-3.8*r)*(1.-smoothstep(.72,1.03,r)));}',
  });
  const o=new THREE.Mesh(geometry,material);
  o.name='Astra_FootContact_'+side+'_'+part;o.rotation.x=-Math.PI/2;o.renderOrder=1;
  scene.add(o);items.push({o,side,part});
 }
 const ss=THREE.MathUtils.smoothstep;
 return {
  update(){for(const {o,side,part} of items){
   const {at,d}=performer.soleLow(side,[part]);
   if(!at){o.visible=false;continue;}
   const gap=Math.max(0,d),amt=(part==='foot'?.35:.26)*(1-ss(gap,.004,.046));
   o.visible=amt>.006;if(!o.visible)continue;
   o.position.set(at.x,performer.floorAt(at.x,at.z)+.0018,at.z);
   const blur=1+gap*8;
   o.scale.set((part==='foot'?.118:.066)*blur,(part==='foot'?.143:.076)*blur,1);
   o.material.uniforms.strength.value=amt;
  }},
  dispose(){for(const {o} of items){o.removeFromParent();o.material.dispose();}geometry.dispose();}
 };
}
