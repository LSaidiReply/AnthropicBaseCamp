import { DefaultLoadingManager } from 'three';
if (window.astraLocalAsset) DefaultLoadingManager.setURLModifier(window.astraLocalAsset);
import { createRoot } from 'react-dom/client';
import App from './App.jsx';

createRoot(document.getElementById('root')).render(<App />);
