import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useThree,useFrame } from '@react-three/fiber';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

RectAreaLightUniformsLib.init();

// The real-time lights for what is not baked (the MetaHuman, the plants), the
// same lights the room was baked with (blender/room_build.py set_lights,
// room_bake.py lights), in the bake's units (the room's lightmaps carry Cycles
// irradiance): an area light of P watts over A m2 has radiance P / (pi A), a
// point lamp of P watts intensity P / (4 pi), an emitting surface its emission.
// The film's warm key from behind the camera (it also casts his shadow), the
// blue night from the roof, the projection's glow, the lamps and the LED strip.
const KEY = { color: [1.0, 0.76, 0.52], watts: 10, size: 1.2 };
const MOON = { color: [0.33, 0.48, 1.0], watts: 11, size: 1.4 };
const LAMPS = [['FloorLamp_Light', 15], ['ShelfLamp_Light', 3]];
const LAMP_COLOR = new THREE.Color(1.0, 0.7, 0.42);

// mean linear colour of a texture's image
function meanColor(tex) {
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  const g = c.getContext('2d');
  g.drawImage(tex.image, 0, 0, 16, 16);
  const d = g.getImageData(0, 0, 16, 16).data;
  const m = new THREE.Color(0, 0, 0), px = new THREE.Color();
  for (let i = 0; i < d.length; i += 4) m.add(px.setRGB(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255, THREE.SRGBColorSpace));
  return m.multiplyScalar(1 / 256);
}

export default function Lights({ room,cinematic=false }) {
  const { gl, scene, camera } = useThree();
  const realism=new URLSearchParams(location.search).get('look')==='blender';
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    scene.environment = env;
    scene.environmentIntensity = 0.012;
    return () => { scene.environment = null; env.dispose(); };
  }, [gl, scene]);

  const lights = useMemo(() => {
    const at = (name) => room.getObjectByName(name)?.getWorldPosition(new THREE.Vector3());
    const out = [];
    const area = ({ color, watts, size }, from, to) => {
      const a = new THREE.RectAreaLight(new THREE.Color(...color), watts / (Math.PI * size * size), size, size);
      a.userData.cue=from==='MoonLight'?'moon':'room';
      a.position.copy(at(from));
      a.lookAt(at(to));
      out.push(a);
    };
    area(realism?{...KEY,watts:11.5,size:1.55}:KEY, 'KeyLight', 'KeyLight_Target');
    area(MOON, 'MoonLight', 'MoonLight_Target');
    // the projection: an area light over the screen, its emission's mean
    const screen = room.getObjectByName('Screen');
    if (screen) {
      let mat = null;
      screen.traverse((o) => { if (!mat && o.isMesh) mat = o.material; });
      const box = new THREE.Box3().setFromObject(screen);
      const size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3());
      // Room starts drawing before this component mounts. Its first frame
      // can already dim the screen material to zero; use the authored value
      // or 0/0 will put NaNs in the real-time light's color.
      const source=mat.userData.astraProjectionBase??mat.emissiveIntensity;
      const glow = mat.emissive.clone().multiplyScalar(source);
      if (mat.emissiveMap?.image) glow.multiply(meanColor(mat.emissiveMap));
      const lum = Math.max(glow.r, glow.g, glow.b);
      if(Number.isFinite(lum)&&lum>1e-6&&size.x>0&&size.y>0){
        const a = new THREE.RectAreaLight(glow.multiplyScalar(1/lum),lum,size.x,size.y);
        a.userData.cue="screen";
        a.position.set(mid.x,mid.y,box.max.z+.01);
        a.lookAt(mid.x,mid.y,1);
        out.push(a);
      }
    }
    for (const [name, watts] of LAMPS) {
      const p = new THREE.PointLight(LAMP_COLOR, watts / (4 * Math.PI), 0, 2);
      p.position.copy(at(name) || new THREE.Vector3());
      out.push(p);
    }
    const led = at('Sideboard_LED');
    if (led) {
      const p = new THREE.PointLight('#ff9a55', 0.8, 2.5, 2);
      p.position.copy(led);
      out.push(p);
    }
    // the key's shadow: a spot from the key towards the chair, for his shadow on the room
    const s = new THREE.SpotLight(new THREE.Color(...KEY.color), 0.45, 0, 0.55, 0.8, 2);
    s.position.copy(at('KeyLight'));
    s.target.position.copy(at('KeyLight_Target'));
    s.castShadow = true;
    s.shadow.mapSize.set(2048, 2048);
    s.shadow.bias = -0.0003;
    s.shadow.normalBias = 0.02;
    s.shadow.radius = 6;
    out.push(s, s.target);
    if(cinematic){
      const fill=new THREE.PointLight(0xc0d4ff,2.8,4.5,2);
      fill.userData.cue='follow';fill.position.set(-.6,1.93,2.25);out.push(fill);
      const bounce=new THREE.PointLight(0xb7c9e6,1.05,3.8,2);
      bounce.userData.cue='bounce';out.push(bounce);
      const ambient=new THREE.HemisphereLight(0xa9c5ed,0x443b34,.60);
      ambient.userData.cue='ambient';out.push(ambient);
    }
    for(const light of out)if(light.isLight)light.userData.intensity=light.intensity;
    return out;
  }, [room]);
  useFrame(()=>{
    if(!cinematic)return;
    const c=window.astra?.cinema??{main:0,screen:0};
    for(const l of lights){
      if(!l.isLight)continue;
      const base=l.userData.intensity;
      const kind=l.userData.cue;
      if(kind==='follow'){
        const head=window.astra?.rig?.bones.head;
        if(head){head.getWorldPosition(l.position);l.position.add(new THREE.Vector3(-.72,.28,.31));}
        l.intensity=base*(1-.82*c.main);
      }else if(kind==='bounce'){
        // Broad soft return suggested by the actual doorway fill in Blender.
        // Positioned on the facing side so switch hand and face read together.
        const head=window.astra?.rig?.bones.head;
        if(head){
          const h=head.getWorldPosition(new THREE.Vector3());
          l.position.copy(h).lerp(camera.position,.60);
          l.position.y+=.36;
        }
        l.intensity=base*(1-c.main+(window.astra?.tour?.disposed===false?.31*c.main:0));
      }else if(kind==='ambient')l.intensity=base*(1-.74*c.main);
      else if(kind==='moon')l.intensity=base*(.53+.47*c.main);
      else if(kind==='screen')l.intensity=base*c.screen;
      else l.intensity=base*(.07+.93*c.main);
    }
  },.25);
  return lights.map((l, i) => <primitive key={i} object={l} />);
}
