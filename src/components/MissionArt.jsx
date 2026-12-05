import { FlagCheckered, ShieldCheck, Package } from '@phosphor-icons/react';
import { missionMarkerKind } from '../game/missionVisuals.js';
import '../missionRemaster.css';

const url = path => import.meta.env.BASE_URL + 'remaster/' + path;

const MISSION_ART = {
  getaway: { path: 'tram/courier_satchel.png', label: '가죽 배송 가방' },
  circuit: { path: 'markers/race_flag.png', label: '순환로 경주 깃발' },
  delivery: { path: 'cargo/press_parcel.png', label: '모로일보 밀봉 초판 상자' },
};

const MARKER_ICONS = {
  pickup: 'markers/pickup_icon.png',
  dropoff: 'markers/dropoff_icon.png',
};

function MarkerIcon({ kind }) {
  if (MARKER_ICONS[kind]) {
    return <img className="remaster-marker-icon" src={url(MARKER_ICONS[kind])} alt="" aria-hidden="true" />;
  }
  return kind === 'race' ? <FlagCheckered size={23} aria-hidden="true" /> : <ShieldCheck size={23} aria-hidden="true" />;
}

export function MissionStageIcon({ mission }) {
  return <MarkerIcon kind={missionMarkerKind(mission)} />;
}

export function ParcelIcon() {
  return <img className="remaster-parcel-icon" src={url('cargo/parcel_icon.png')} alt="" aria-hidden="true" />;
}

export function MissionArt({ mission }) {
  const art = MISSION_ART[mission.id] ?? mission.art;
  return <div className="mission-art remaster-mission-art">
    {art ? <img src={url(art.path)} alt={art.label} decoding="async" /> : <Package size={50} />}
    <span className="art-label">{mission.difficulty}</span>
  </div>;
}

export function MissionMarkerGuide() {
  const steps = [
    { kind: 'pickup', label: '수령', text: '초록색 원형 표식. 지정된 구역에 도착해 물품을 받으세요.' },
    { kind: 'dropoff', label: '인계', text: '벽돌색 사각 표식. 다음 목적지에 도착해 배달을 완료하세요.' },
    { kind: 'race', label: '경주', text: '체크무늬 깃발 사이의 표시된 구역을 통과하세요.' },
  ];
  return <section className="remaster-marker-guide" aria-label="미션 표식 안내">
    <h3>미션 표식 읽기</h3>
    <div className="remaster-marker-grid">
      {steps.map(step => <div className="remaster-marker-step" key={step.kind}>
        <span className="remaster-marker-guide-icon"><MarkerIcon kind={step.kind} /></span>
        <div><strong>{step.label}</strong><p>{step.text}</p></div>
      </div>)}
    </div>
  </section>;
}
