import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useLoader, useThree } from '@react-three/fiber';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// room.glb from rooms/astra/blender (room_build.py, then room_bake.py), Y-up:
// the projection wall at z = -3 facing +Z, the open front toward +Z. Empties
// mark the seat (SitAnchor, BackAnchor) and the lamps (FloorLamp_Light,
// ShelfLamp_Light).
//
// The room's light is baked (Cycles, lightmaps.json): the room is drawn first,
// in a scene of its own without lights, each surface its albedo times its
// lightmap. Then the main scene (the MetaHuman, the real-time lights, the
// plants, which bake poorly, and the lounge chair, whose leather and lacquer need
// the lights' highlights; its lightmap holds the indirect light only) draws over
// it, depth shared; shadow-only copies of the room's main surfaces there catch
// the MetaHuman's shadow.
const CATCH = /^(Walls|Floor|Rug|SideTableWood|Sideboard|Astra_Entry|Astra_Skirting)/;

export default function Room({ onReady,cinematic=false }) {
  const query = new URLSearchParams(location.search);
  const realism = !query.has('look') || query.get('look') === 'blender';
  const base = realism ? './realism/' : './';
  const gltf = useLoader(GLTFLoader, base+'room.glb');
  const manifest = JSON.parse(useLoader(THREE.FileLoader, base+'lightmaps.json'));
  const names = Object.keys(manifest);
  const maps = useLoader(THREE.TextureLoader, names.map(n=>base+manifest[n].file)
    .concat(realism ? names.map(n=>base+manifest[n].dark.file) : []));
  const { scene } = useThree();
  const baked = useMemo(() => new THREE.Scene(), []);
  const live = useMemo(() => new THREE.Group(), []);
  const levels=useRef({wall:[],screens:[]});

  useEffect(() => {
    const room = gltf.scene;
    baked.add(room);
    baked.background = new THREE.Color('#050506');     // (the lit scene has none: a colour background would clear the room)
    const lm = Object.fromEntries(names.map((n, i) => {
      const t = maps[i];
      t.flipY = false;                                   // glTF UV convention
      t.colorSpace = THREE.SRGBColorSpace;
      t.channel = 1;
      return [n, t];
    }));
    room.updateMatrixWorld(true);
    const dark = new Map(),practicals=[];
    const bound = [];
    room.traverse(o=>{
      if(!o.isMesh||(!realism))return;
      for(const m of Array.isArray(o.material)?o.material:[o.material]){
        if(!m?.emissive||o.name==='Screen'||o.parent?.name==='Screen')continue;
        if(!m.emissiveMap&&m.emissiveIntensity>.001&&m.emissive.getHex()!==0&&!practicals.some(k=>k.m===m)){
          practicals.push({m,intensity:m.emissiveIntensity});
        }
      }
    });
    if(realism)names.forEach((name,i)=>{
      const tex=maps[i+names.length];
      tex.flipY=false;tex.colorSpace=THREE.SRGBColorSpace;
      dark.set(name,tex);
    });
    const reflections=[];
    if(realism){
      const v=(n)=>room.getObjectByName(n)?.getWorldPosition(new THREE.Vector3());
      const key=new THREE.RectAreaLight(new THREE.Color(1,.83,.68),.52,1.56,1.17);
      key.position.copy(v('KeyLight'));
      key.lookAt(v('KeyLight_Target')); reflections.push({lamp:key,w:.52,off:.025});
      const practical=new THREE.RectAreaLight(new THREE.Color(1,.66,.37),.80,.32,.23);
      practical.position.copy(v('ShelfLamp_Light')).add(new THREE.Vector3(-.14,-.07,0));
      practical.lookAt(1.7,.58,0);reflections.push({lamp:practical,w:.80,off:0});
      reflections.forEach(({lamp})=>baked.add(lamp));
    }
    const toLive = [];
    room.traverse((o) => {
      if (o.userData.live) toLive.push(o);
      const name = o.userData.lightmap;
      if (!name) return;
      const uv = o.userData.lightmap_uv ?? 1;
      o.traverse((m) => {
        if (!m.isMesh) return;
        let tex = lm[name];
        let channel = uv;
        // r170 only declares uv through uv3 in built-in shader programs.
        // This asset's baked map alone uses TEXCOORD_5; keep its actual UVs.
        if (uv > 3) {
          const bakedUv = m.geometry.getAttribute('texcoord_' + uv);
          if (!bakedUv) return;
          m.geometry = m.geometry.clone();
          m.geometry.setAttribute('uv3', bakedUv);
          channel = 3;
        }
        if (tex.channel !== channel) { tex = tex.clone(); tex.channel = channel; }
        m.material = m.material.clone();
        m.material.lightMap = tex;
        m.material.lightMapIntensity = manifest[name].scale * Math.PI * (realism ? .268 : .115);
        if(realism){
          const material=m.material;
          let n=m;while(n&&n!==room&&!n.userData.live)n=n.parent;
          const specularOnly=!n?.userData.live;
          const state={value:cinematic?0:1},night={value:dark.get(name)};
          const gain={value:manifest[name].dark.scale*Math.PI*.204};
          material.onBeforeCompile=(shader)=>{
            shader.uniforms.astraNight=night;shader.uniforms.astraNightGain=gain;shader.uniforms.astraSwitch=state;
            shader.fragmentShader=shader.fragmentShader
              .replace('#include <lightmap_pars_fragment>', '#include <lightmap_pars_fragment>\nuniform sampler2D astraNight; uniform float astraNightGain; uniform float astraSwitch;')
              .replace('#include <lights_fragment_maps>',THREE.ShaderChunk.lights_fragment_maps.replace(
                  'irradiance += lightMapIrradiance;',
                  'irradiance += mix(texture2D(astraNight, vLightMapUv).rgb * astraNightGain, lightMapIrradiance, astraSwitch);'
                ));
            if(specularOnly)shader.fragmentShader=shader.fragmentShader.replace(
              '#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse = vec3(0.0);');
          };
          material.customProgramCacheKey=()=> specularOnly?'astra-dual-static-reflect':'astra-dual-live';
          bound.push(state);
        }
      });
    });
    // real-time objects (plants, the chair): a copy in the lit scene, where they stand; the
    // original hidden but left in the room (the physics and the seat anchors read the room)
    for (const o of toLive) {
      let p = o.parent;
      while (p && !p.userData.live) p = p.parent;
      if (p) continue;                                   // copied with a live ancestor
      const c = o.clone();                               // with its children (a multi-material mesh is a group)
      c.matrixAutoUpdate = false;
      c.matrix.copy(o.matrixWorld);
      live.add(c);
      o.visible = false;
    }
    // (no cast shadows: their baked neighbours cast none either, a lone plant shadow floats)
    live.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = true; } });
    // the MetaHuman's shadow on the room
    const shadowMat = new THREE.ShadowMaterial({ opacity: 0.3, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    room.traverse((o) => {
      if (!o.isMesh) return;
      let p = o;
      while (p && p !== room && !CATCH.test(p.name)) p = p.parent;
      if (!p || p === room) return;
      const c = new THREE.Mesh(o.geometry, shadowMat);
      c.matrixAutoUpdate = false;
      c.matrix.copy(o.matrixWorld);
      c.receiveShadow = true;
      live.add(c);
    });
    scene.add(live);
    if(cinematic){
      const seen=new Set(),wall=[],screens=[],screen=room.getObjectByName('Screen');
      for(const group of [room,live])group.traverse(o=>{
        if(!o.isMesh)return;
        for(const m of Array.isArray(o.material)?o.material:[o.material]){
          if(seen.has(m))continue;seen.add(m);
          if(m.lightMap)wall.push({m,intensity:m.lightMapIntensity});
        }
      });
      screen?.traverse(o=>{
        if(!o.isMesh)return;
        for(const m of Array.isArray(o.material)?o.material:[o.material]){
          m.userData.astraProjectionBase??=m.emissiveIntensity;
          screens.push({m,emissive:m.userData.astraProjectionBase,color:m.color?.clone()});
        }
      });
      levels.current={wall,screens,bound,practicals,reflections};
    }
    onReady(room);
    return () => { scene.remove(live); baked.remove(room); reflections.forEach(({lamp})=>baked.remove(lamp)); };
  }, [gltf]);   // eslint-disable-line react-hooks/exhaustive-deps

  // the room first, then the lit scene over it
  useFrame(({ gl, camera }) => {
    if(cinematic){
      const c=window.astra?.cinema??{main:0,screen:0,exposure:.62};
      gl.toneMappingExposure=realism?.83+.17*c.main:c.exposure;
      if(realism){
        const blend=.91*c.main+.09*c.screen;
        for(const {lamp,w,off} of levels.current.reflections??[])lamp.intensity=off+(w-off)*c.main;
        for(const state of levels.current.bound??[])state.value=blend;
        for(const {m,intensity} of levels.current.practicals??[])m.emissiveIntensity=intensity*(.01+.99*c.main);
      }else for(const {m,intensity} of levels.current.wall)m.lightMapIntensity=intensity*(.22+.78*c.main);
      for(const {m,emissive,color} of levels.current.screens){
        if(emissive!==undefined)m.emissiveIntensity=emissive*c.screen;
        if(color)m.color.copy(color).multiplyScalar(.045+.955*c.screen);
      }
    }
    baked.environment = scene.environment;            // the same faint reflections (Lights.jsx)
    baked.environmentIntensity = realism ? .010+.020*(window.astra?.cinema?.main??1) : scene.environmentIntensity;
    gl.autoClear = false;
    gl.clear();
    gl.render(baked, camera);
    gl.render(scene, camera);
  }, 1);
  return null;
}
