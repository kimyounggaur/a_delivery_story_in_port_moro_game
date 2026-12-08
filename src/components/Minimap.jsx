import { useEffect, useRef } from 'react';
import { drawMap } from '../game/mapDrawing.js';

export default function Minimap({ hud, engine, onOpen }) {
  const ref = useRef(null);
  useEffect(() => { drawMap(ref.current, hud, engine?.world?.mapBuildings, { profile: engine?.mapProfile }); }, [hud, engine]);
  return <button className="minimap-wrap group" onClick={onOpen} aria-label="도시 지도 열기">
    <canvas ref={ref} width="284" height="170" className="minimap-canvas" />
    <span className="map-north">북</span>
    <span className="map-expand"><span>지도 펼치기</span><kbd>M</kbd></span>
    <div className="vital-bars"><span style={{ '--fill': `${hud.health}%` }} className="vital health" /><span style={{ '--fill': `${hud.nitro}%` }} className="vital armor" /></div>
  </button>;
}
