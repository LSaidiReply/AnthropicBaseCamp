import { Suspense, useState } from 'react';
import * as THREE from 'three';
import { Canvas } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import Room from './Room.jsx';
import Lights from './Lights.jsx';
import RoomIgnis from './RoomIgnis.jsx';
import AstraCamera from './AstraCamera.jsx';

// The reference's seated wide shot (13-14 s): the camera fitted to it by its
// vanishing points (blender/room_build.py HERO, the HeroCamera/HeroTarget empties).
const HERO = { position: [-0.61, 0.95, 1.09], target: [0.625, 1.04, -3.755], fov: 63 };
const Q = new URLSearchParams(location.search);
const CAM = Q.get('cam')?.split(',').map(Number);          // ?cam=px,py,pz,tx,ty,tz[,fov] for checking a pose
const FILM = Q.get('cinema')!=='off';
const FOLLOW = FILM && !CAM && Q.get('camera')!=='fixed';
const requestedTime = Number(Q.get('t'));
const START = Number.isFinite(requestedTime) ? Math.max(0, requestedTime) : 0;
const VIEW = CAM?.length >= 6 ? { position: CAM.slice(0, 3), target: CAM.slice(3, 6), fov: CAM[6] || HERO.fov } : HERO;
const PHASE_LABEL = {
  loading: 'Loading', enter: 'Entering', switch: 'At the switch', lights: 'Lights on',
  'walking to the chair': 'Walking to the chair', 'sitting down': 'Sitting down',
  'seated, watching the screen': 'Projection',
};

export default function App() {
  const [room, setRoom] = useState(null);
  const [phase, setPhase] = useState('loading');
  const [screenFocused, setScreenFocused] = useState(false);
  const screen = room?.getObjectByName('Screen');
  return (
    <>
      <Canvas frameloop={Q.has("capture")?"never":"always"} shadows dpr={[1, 2]} gl={{ antialias: true }}
        camera={{ position: VIEW.position, fov: VIEW.fov, near: 0.05, far: 60 }}
        onCreated={({ gl }) => { gl.toneMapping = THREE.AgXToneMapping; gl.toneMappingExposure = 1.0; }}>
        <Suspense fallback={null}>
          <Room onReady={setRoom} cinematic={FILM} />
          {room && <Lights room={room} cinematic={FILM} />}
          {room && <RoomIgnis room={room} start={START} onPhase={setPhase} />}
        </Suspense>
        <OrbitControls target={VIEW.target} makeDefault enableDamping />
        <AstraCamera follow={FOLLOW} screen={screen} screenFocused={screenFocused} />
      </Canvas>
      <div className="ui">
        <span role="status">{PHASE_LABEL[phase] ?? phase}</span>
        <button type="button" disabled={!screen || phase==='loading'} onClick={() => setScreenFocused(focused => !focused)}>
          {screenFocused ? 'Return to room' : 'Focus screen'}
        </button>
      </div>
    </>
  );
}
