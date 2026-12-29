import CourierPreview from './CourierPreview.jsx';
import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, ArrowRight, X, FlagCheckered, Briefcase, Package, Check, Lock, MapPin, CaretRight, CarProfile, Wrench, SpeakerHigh, MusicNotes, Sun, Moon, GameController, SteeringWheel, Compass, Gauge, Sparkle, Clock, CheckCircle, ArrowCounterClockwise, Minus, Plus, Crosshair, Keyboard, Diamond, Trophy, Buildings, PaintBrush, ShieldCheck, Path, WarningCircle } from '@phosphor-icons/react';
import { MISSIONS, VEHICLES, PAINTS, money, clockTime } from '../game/data.js';
import { drawMap, mapCanvasToWorld } from '../game/mapDrawing.js';
import { MissionArt, MissionMarkerGuide, ParcelIcon } from './MissionArt.jsx';
import { GfxRow } from './GfxLazy.jsx';

const ICONS = { bag: Briefcase, flag: FlagCheckered, package: Package };
const Key = ({ children }) => <kbd>{children}</kbd>;

export function PanelFrame({ eyebrow, title, subtitle, onClose, children, className = '', actions }) {
  const ref = useRef(null);
  useEffect(() => {
    const previous = document.activeElement;
    const element = ref.current;
    const close = element?.querySelector('[data-close]'); close?.focus();
    const trap = event => {
      if (event.key !== 'Tab') return;
      const items = [...element.querySelectorAll('button:not(:disabled),input,select,[tabindex="0"]')].filter(n => n.offsetParent !== null);
      if (!items.length) return;
      const first = items[0], last = items.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    element?.addEventListener('keydown', trap);
    return () => { element?.removeEventListener('keydown', trap); previous?.focus?.(); };
  }, []);
  return <div className="panel-backdrop" onPointerDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section ref={ref} role="dialog" aria-modal="true" aria-label={title} className={`game-panel ${className}`}>
      <div className="panel-header"><div><p className="eyebrow"><span className="tiny-diamond" />{eyebrow}</p><h2>{title}<span>.</span></h2>{subtitle && <p className="panel-subtitle">{subtitle}</p>}</div><div className="panel-header-actions">{actions}<button className="icon-button close-button" data-close onClick={onClose} aria-label={`${title} 닫기`}><X size={20} /></button></div></div>
      {children}
    </section>
  </div>;
}

export function MissionsPanel({ save, hud, onStart, onCancel, onClose }) {
  const [filter, setFilter] = useState('all');
  const [selected, setSelected] = useState('getaway');
  const mission = MISSIONS.find(m => m.id === selected);
  const list = MISSIONS.filter(m => filter === 'all' || m.category === filter);
  return <PanelFrame eyebrow="이름을 알려 보세요" title="다음 이야기를 찾아보세요" subtitle="기회의 도시, 흥미로운 사람들." onClose={onClose} className="missions-panel">
    <div className="panel-tabs" role="tablist" aria-label="심부름 분류">{[['all', '전체'], ['story', '이야기'], ['racing', '경주'], ['delivery', '배달']].map(([id, label]) => <button role="tab" aria-selected={filter === id} key={id} className={filter === id ? 'selected' : ''} onClick={() => { setFilter(id); const first = MISSIONS.find(m => id === 'all' || m.category === id); if (first) setSelected(first.id); }}>{label}{id === 'all' && <span>{String(MISSIONS.length).padStart(2, '0')}</span>}</button>)}</div>
    <div className="mission-browser">
      <div className="mission-list">{list.map((m, i) => { const MissionIcon = ICONS[m.icon]; return <button key={m.id} className={`mission-option ${selected === m.id ? 'active' : ''}`} onClick={() => setSelected(m.id)}>
        <span className="mission-num">0{MISSIONS.indexOf(m) + 1}</span><div className="mission-option-icon">{m.id === 'delivery' ? <ParcelIcon /> : <MissionIcon size={23} weight="light" />}</div><div><span className="eyebrow">{m.type}</span><h3>{m.name}</h3><p>{m.location}</p></div><span className="mission-option-end">{save.completed.includes(m.id) ? <CheckCircle size={18} weight="fill" /> : <ArrowUpRight size={19} />}</span>
      </button>; })}<div className="jobs-note"><ShieldCheck size={18} /><p>매 심부름 전에 차량을 수리합니다.<br />언제나 최상의 상태로 출발하세요.</p></div></div>
      <div className={`mission-detail detail-${mission.id}`}>
        <MissionArt mission={mission} />
        <div className="mission-detail-content"><p className="eyebrow">{mission.contact} <span> / </span> {mission.type}</p><h3>{mission.name}</h3><p className="detail-copy">{mission.description}</p>
          <div className="mission-rewards"><div><span>보상</span><strong>{money(mission.reward)}<small> + 시간 보너스</small></strong></div><div><span>제한 시간</span><strong>{clockTime(mission.time)}</strong></div></div>
          {mission.id === 'circuit' && <p className="mission-driving-tip"><SteeringWheel size={17} /><span>앞차 뒤에서 바람길을 모으고, 코너 출구에서 사이드브레이크를 놓아 가속하세요.</span></p>}
          {mission.id === 'delivery' && <p className="mission-driving-tip"><Package size={17} /><span>신문을 실으면 코너 전에 속도를 줄이세요. 부두 지름길은 열렸을 때 이용하세요.</span></p>}
          {save.bestTimes[mission.id] && <div className="personal-best"><Trophy size={15} /> 개인 최고 기록 <strong>{clockTime(save.bestTimes[mission.id])}</strong></div>}
          {hud.mission ? <div className="active-job-message"><span><FlagCheckered size={16} /> {hud.mission.name} 진행 중입니다.</span><button className="text-button" onClick={onCancel}>현재 심부름 취소 <X size={13} /></button></div> : <button className="primary-button w-full" onClick={() => onStart(mission.id)}>시작하기 <ArrowRight size={19} /></button>}
        </div>
      </div>
    </div>
    <div className="panel-footer"><span><span className="status-dot" /> {save.completed.length} / {MISSIONS.length}개 심부름 완료</span><span>보유 금액 <strong>{money(save.cash)}</strong></span></div>
  </PanelFrame>;
}

export function GaragePanel({ save, hud, engine, onClose }) {
  const [selected, setSelected] = useState(save.vehicle);
  const vehicle = VEHICLES.find(v => v.id === selected);
  const owned = save.owned.includes(vehicle.id), active = save.vehicle === vehicle.id;
  return <PanelFrame eyebrow="케스트럴 배달 공작소" title="나만의 차로 꾸미기" subtitle="좋은 취향, 조금 아쉬운 속도 제한." onClose={onClose} className="garage-panel" actions={<span className="balance-pill">{money(save.cash)}</span>}>
    <div className="garage-layout">
      <div className="garage-showcase"><div className="garage-vehicle-heading"><span className="eyebrow">{vehicle.maker} <span>/</span> {vehicle.type}</span><h3>{vehicle.name}</h3><span className="garage-class">{active ? '현재 운행 중' : owned ? '보유 차량' : '구매 가능'}</span></div>
        <div className="garage-art"><span className="garage-art-text">{vehicle.maker}</span><CourierPreview vehicleId={vehicle.id} color={active ? save.paint : vehicle.color} /><div className="garage-floor" /></div>
        <p className="garage-description">{vehicle.description}</p>
        <div className="vehicle-selector">{VEHICLES.map(v => <button key={v.id} className={selected === v.id ? 'selected' : ''} onClick={() => setSelected(v.id)}><CarProfile size={22} weight="light" /><span>{v.name}</span>{save.owned.includes(v.id) ? <Check size={13} /> : <Lock size={12} />}</button>)}</div>
      </div>
      <div className="garage-controls"><div className="specs-title"><span className="eyebrow">차량 성능</span><Gauge size={19} /></div>
        {[['최고 속도', `${vehicle.speed + save.upgrade * 12} km/h`, vehicle.speed / 2.7], ['가속', vehicle.acceleration + ' / 100', vehicle.acceleration], ['조향성', vehicle.handling + ' / 100', vehicle.handling]].map(([name, text, value]) => <div className="car-spec" key={name}><div><span>{name}</span><strong>{text}</strong></div><span className="spec-track"><i style={{ width: `${Math.min(value, 100)}%` }} /></span></div>)}
        <div className="paint-section"><div className="specs-title"><span className="eyebrow">도장 색상</span><span>{PAINTS.find(p => p.value === save.paint)?.name || '사용자 지정'}</span></div><div className="paint-swatches">{PAINTS.map(p => <button key={p.value} title={p.name} aria-label={`${p.name} 도장`} aria-pressed={save.paint === p.value} disabled={!active} style={{ '--paint': p.value }} className={save.paint === p.value ? 'active' : ''} onClick={() => engine?.setPaint(p.value)}>{save.paint === p.value && <Check size={15} />}</button>)}</div><p>새 색상, 같은 개성. 언제나 무료입니다.</p></div>
        {active ? <><button className="garage-upgrade" disabled={save.upgrade >= 3} onClick={() => engine?.upgradeVehicle()}><div className="upgrade-icon"><Wrench size={20} /></div><div><strong>{save.upgrade >= 3 ? '최고 튜닝 완료' : `${save.upgrade + 1}단계 성능 향상`}</strong><span>{save.upgrade >= 3 ? '최고 성능이 설치되었습니다' : '엔진 튜닝 · 출력 +7.5%'}</span></div><b>{save.upgrade >= 3 ? <Check size={19} /> : money((save.upgrade + 1) * 4000)}</b></button><button className="secondary-button w-full" onClick={() => engine?.repair()}><Wrench size={16} /> 차량 수리 <span>{hud.health >= 99 ? '최상 상태' : '500원'}</span></button></> : <button className="primary-button w-full" onClick={() => engine?.setVehicle(vehicle.id)}>{owned ? '차량 선택' : `${money(vehicle.price)}에 구매`} <ArrowRight size={18} /></button>}
      </div>
    </div>
    <div className="panel-footer"><span><span className="status-dot" /> {save.owned.length}대 차량 보유 중</span><span>당신의 도시, 당신의 방식.</span></div>
  </PanelFrame>;
}

const additiveMapSelections = [
  ['all', '전체 A+B'], ['coast', '해안 곡선로'], ['hill', '언덕 계단길'], ['diagonal', '부분 대각로'],
];

function AdditiveMapSelector({ profile }) {
  return <section aria-label="후보 B 확장 기능" style={{ padding: '8px 24px 14px', flexShrink: 0 }}>
    <p className="eyebrow">확장 구역 비교 · 후보 A 유지</p>
    <div className="segmented-control" role="group" aria-label="후보 B 개별 기능 보기" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(104px, 1fr))', marginTop: 7 }}>
      {additiveMapSelections.map(([id, name]) => <button type="button" key={id} className={profile.feature === id ? 'selected' : ''} aria-pressed={profile.feature === id}
        onClick={() => { if (profile.feature !== id) window.location.assign('?map=b&feature=' + id); }}>{name}</button>)}
    </div>
    <p className="map-help" style={{ margin: '5px 0 0' }}>구역을 바꾸면 별도 검증 세션으로 다시 시작합니다. 확장 목적지는 지도 아래에서 선택하세요.</p>
  </section>;
}

function AdditiveMapWaypoints({ profile, hud, engine }) {
  return <section aria-label="후보 B 확장 목적지" style={{ padding: '16px 24px', borderTop: '1px solid #dea7a029', flexShrink: 0 }}>
    <p className="eyebrow">확장 목적지 · {profile.feature === 'all' ? '전체' : '선택 구역'}</p>
    {!hud.onFoot && <p className="map-help" style={{ margin: '5px 0' }}>도보 전용 목적지는 차량에서 내린 후 선택할 수 있습니다.</p>}
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 210px), 1fr))', gap: '16px' }}>
      {profile.bFeatures.map(feature => <div key={feature.key} style={{ marginTop: 12 }}>
        <p className="eyebrow">{feature.label}</p>
        <div className="location-list" style={{ display: 'flex', flexDirection: 'column' }}>
          {feature.waypoints.map(point => <button type="button" key={point.label} disabled={point.walk && !hud.onFoot}
            style={point.walk && !hud.onFoot ? { opacity: .45, cursor: 'not-allowed' } : undefined}
            onClick={() => engine?.setWaypoint(point.x, point.z)}>
            <MapPin size={18} /><span>{point.label}</span><ArrowUpRight size={15} />
          </button>)}
        </div>
      </div>)}
    </div>
    <button type="button" className="text-button" style={{ marginTop: 12 }} onClick={() => window.location.assign('?map=a')}><ArrowCounterClockwise size={15} /> 후보 A로 돌아가기</button>
  </section>;
}

export function MapPanel({ hud, engine, onClose, onMissions }) {
  const canvas = useRef(null); const [zoom, setZoom] = useState(1);
  const profile = engine?.mapProfile;
  const additive = profile?.id === 'b';
  const candidate = profile?.id === 'a' || additive;
  useEffect(() => {
    drawMap(canvas.current, hud, engine?.world?.mapBuildings, { expanded: true, zoom, profile: engine?.mapProfile });
  }, [hud, engine, zoom]);
  const waypoint = event => {
    const { width, height } = canvas.current;
    const rect = canvas.current.getBoundingClientRect();
    const fit = getComputedStyle(canvas.current).objectFit;
    const ratio = fit === 'cover' ? Math.max(rect.width / width, rect.height / height) : Math.min(rect.width / width, rect.height / height);
    const left = rect.left + (rect.width - width * ratio) / 2, top = rect.top + (rect.height - height * ratio) / 2;
    const x = (event.clientX - left) / ratio, y = (event.clientY - top) / ratio;
    if (x < 0 || y < 0 || x > width || y > height) return;
    const point = mapCanvasToWorld(canvas.current, hud, x, y, { expanded: true, zoom, profile });
    engine?.setWaypoint(point.x, point.z);
  };
  return <PanelFrame eyebrow="포트 모로 / 안쪽 항구" title="도시를 누벼 보세요" onClose={onClose} className="map-panel" actions={<span className="map-status"><span className="status-dot" /> {additive ? '후보 A+B 지도' : candidate ? '후보 A 지도' : '실시간 지도'}</span>}>
    {additive && <AdditiveMapSelector profile={profile} />}
    <div className="full-map-layout"><div className="full-map"><canvas ref={canvas} width="900" height="640" style={additive ? { objectFit: 'contain' } : undefined} onClick={waypoint} aria-label="도시 지도. 거리를 눌러 목적지를 정하세요." /><span className="full-map-north">북 <span>↑</span></span><div className="map-zoom"><button onClick={() => setZoom(z => Math.min(2, z + .25))} aria-label="지도 확대"><Plus size={17} /></button><button onClick={() => setZoom(z => Math.max(.75, z - .25))} aria-label="지도 축소"><Minus size={17} /></button><button onClick={() => setZoom(1)} aria-label="지도 확대 및 축소 초기화"><Crosshair size={17} /></button></div><div className="map-coordinates">{Math.abs(hud.position.x).toFixed(2)}° {hud.position.x > 0 ? '동' : '서'}<span>/</span>{Math.abs(hud.position.z).toFixed(2)}° {hud.position.z > 0 ? '남' : '북'}</div></div>
      <aside className="map-sidebar"><span className="eyebrow">현재 위치</span><h3>{hud.district.name.toLowerCase()}</h3><p>{hud.district.street}</p><div className="map-location-line"><MapPin size={17} /><span>{hud.target ? (candidate && hud.routeUnavailable ? '연결 경로를 찾을 수 없습니다' : `목적지까지 ${hud.targetDistance}m`) : '목적지를 선택하지 않았습니다'}</span></div><p className="map-help">{additive ? '후보 A에 추가된 검증용 구역입니다. 기존 도로망·심부름은 그대로, 해안 곡선로·언덕·부분 대각로를 비교합니다.' : candidate ? '후보 A 미리보기 · 굵은 대로부터 좁은 골목까지 폭에 맞춰 표시됩니다. 초록색 샛길은 걸어서 이동할 때만 이용할 수 있습니다.' : '지도에서 거리를 눌러 경로를 만들거나 아래에서 목적지를 고르세요.'}</p>
        <div className="location-list">{[['중심가', 6, -120, Buildings], ['스핀들 부두', -474, 0, Sun], ['종공 언덕', -234, -360, Diamond], ['인쇄공장 거리', 246, 120, PaintBrush]].map(([name, x, z, Icon]) => <button key={name} onClick={() => engine?.setWaypoint(x, z)}><Icon size={18} /><span>{name}</span><ArrowUpRight size={15} /></button>)}</div>
        {hud.target && !hud.mission && <button className="text-button" onClick={() => engine?.clearWaypoint()}><X size={14} /> 목적지 지우기</button>}
        <button className="secondary-button w-full map-jobs-button" onClick={onMissions}><Briefcase size={17} /> 심부름 찾기 <ArrowRight size={16} /></button><div className="map-legend" style={candidate ? { flexWrap: 'wrap', justifyContent: 'flex-start', rowGap: 7 } : undefined}><span><i className="legend-player" /> 나</span><span><i className="legend-job" /> 심부름</span><span><i className="legend-route" style={candidate && hud.onFoot ? { background: '#28695b', borderTop: '2px dashed #b5cbb8' } : undefined} /> {candidate && hud.onFoot ? '도보 경로' : '경로'}</span>{candidate && <><span><i className="legend-route" style={{ background: '#618576', borderTop: '2px dashed #b5cbb8' }} /> 도보 전용 샛길</span><span><i className="legend-job" style={{ background: '#d4b99a', transform: 'none' }} /> 광장·회차 마당</span></>}{hud.delivery?.shortcutRoute?.length > 1 && <span><i className="legend-shortcut" /> 지름길</span>}</div>
      </aside>
    </div>
    {additive && <AdditiveMapWaypoints profile={profile} hud={hud} engine={engine} />}
    <div className="panel-footer"><span><MapPin size={13} /> 거리를 눌러 목적지 설정</span><span><Key>M</Key> 도시로 돌아가기</span></div>
  </PanelFrame>;
}

export function SettingsPanel({ save, engine, gfx, onClose }) {
  const settings = save.settings;
  const change = (key, value) => engine?.setSettings({ ...settings, [key]: value });
  return <PanelFrame eyebrow="당신에게 맞게" title="플레이 환경" subtitle="편한 오후를 즐겨 보세요." onClose={onClose} className="settings-panel">
    <div className="settings-body"><div className="settings-group"><h3><SpeakerHigh size={19} /> 소리와 분위기</h3>
      <label className="setting-row"><span>차량과 도시 소리<small>엔진, 사이렌, 그리고 그 사이의 모든 소리.</small></span><div className="range-control"><input aria-label="효과음 음량" type="range" min="0" max="1" step="0.05" value={settings.volume} onChange={e => change('volume', +e.target.value)} /><output>{Math.round(settings.volume * 100)}%</output></div></label>
      <label className="setting-row"><span>라디오 음량<small>운전에 어울리는 편안한 선율.</small></span><div className="range-control"><input aria-label="음악 음량" type="range" min="0" max="1" step="0.05" value={settings.music} onChange={e => change('music', +e.target.value)} /><output>{Math.round(settings.music * 100)}%</output></div></label>
      <div className="setting-row"><span>시간대<small>같은 도시, 다른 느낌.</small></span><div className="segmented-control">{[['golden', '노을'], ['day', '낮'], ['night', '밤']].map(([id, label]) => <button key={id} className={settings.time === id ? 'selected' : ''} aria-pressed={settings.time === id} onClick={() => change('time', id)}>{label}</button>)}</div></div>
    </div><div className="settings-group"><h3><GameController size={19} /> 성능과 조작</h3>
      <div className="setting-row"><span>그래픽 품질<small>선명함과 성능의 균형을 맞추세요.</small></span><div className="segmented-control">{['performance', 'balanced', 'ultra'].map(id => <button key={id} className={settings.quality === id ? 'selected' : ''} aria-pressed={settings.quality === id} onClick={() => change('quality', id)}>{{ performance: '성능', balanced: '균형', ultra: '최고' }[id]}</button>)}</div></div>
      {gfx && <GfxRow gfx={gfx} engine={engine} />}
      <label className="setting-row"><span>조향 감도<small>원하는 코너링 감각을 찾아보세요.</small></span><div className="range-control"><input aria-label="조향 감도" type="range" min="0.6" max="1.6" step="0.1" value={settings.sensitivity} onChange={e => change('sensitivity', +e.target.value)} /><output>{settings.sensitivity.toFixed(1)}×</output></div></label>
      <div className="setting-row"><span>카메라 움직임 줄이기<small>충격 흔들림과 부스트 확대를 끕니다.</small></span><button role="switch" aria-checked={settings.reducedMotion} aria-label="카메라 움직임 줄이기" className={`toggle-switch ${settings.reducedMotion ? 'on' : ''}`} onClick={() => change('reducedMotion', !settings.reducedMotion)}><i /></button></div>
    </div></div><div className="panel-footer"><span><CheckCircle size={14} /> 설정은 자동으로 저장됩니다</span><span> 열린 도로를 위해 만들었습니다</span></div>
  </PanelFrame>;
}

export function HelpPanel({ onClose }) {
  return <PanelFrame eyebrow="간단한 길 안내" title="거리를 내 것처럼" subtitle="길을 찾는 데 필요한 모든 것." onClose={onClose} className="help-panel">
    <div className="controls-grid"><div><h3><SteeringWheel size={20} /> 운전대를 잡고</h3>{[['W / ↑', '가속'], ['S / ↓', '제동 / 후진'], ['A D / ← →', '조향'], ['SPACE', '사이드브레이크와 드리프트'], ['SHIFT', '니트로 부스트'], ['C', '카메라 변경'], ['H', '경적'], ['R', '차량 복구']].map(([key, text]) => <div className="control-row" key={key}><span>{text}</span><Key>{key}</Key></div>)}</div><div><h3><Compass size={20} /> 도로 너머</h3>{[['E', '차량 타기 / 내리기'], ['W A S D', '도시 걷기'], ['SHIFT', '달리기'], ['M', '도시 지도와 목적지'], ['J / ENTER', '심부름과 임무'], ['G', '내 차고'], ['Q', '라디오 채널 변경'], ['ESC / P', '일시 정지 / 계속하기']].map(([key, text]) => <div className="control-row" key={key}><span>{text}</span><Key>{key}</Key></div>)}</div></div>
    <div className="tips-strip"><div><FlagCheckered size={22} /><p><strong>거리 경주로 시작해 보세요.</strong> 연두색 경로를 따라 모든 체크포인트를 통과하세요.</p></div><div><ShieldCheck size={22} /><p><strong>경찰을 쉽게 상대하지 마세요.</strong> 건물 뒤에서 시야를 끊고 13초 동안 숨어 있으세요.</p></div></div><div className="controller-note"><GameController size={20} /><span>컨트롤러를 연결했나요? 왼쪽 스틱 조향, RT 가속, LT 제동, A 부스트, B 드리프트.</span></div>
    <div className="driving-help">
      <h3><SteeringWheel size={19} /> 코너에서 배우는 주행</h3>
      <div><strong>바람길 추월</strong><p>순환로 질주에서 앞차 뒤를 따라가세요. 추월 준비가 표시되면 빈 차선으로 조향하세요.</p></div>
      <div><strong>드리프트 탈출</strong><p>코너 방향으로 조향하며 사이드브레이크를 누릅니다. 가속에서 손을 떼고 관성으로 돌다가 놓기 표시가 보일 때 손을 놓으세요.</p></div>
      <div><strong>신문 배달길</strong><p>짐이 쏠리면 코너 전에 감속하세요. 열린 부두 지름길이나 큰길로 인계 지점에 가세요.</p></div>
    </div>
    <MissionMarkerGuide />
    <div className="panel-footer"><span><span className="status-dot" /> 모바일 터치 조작 지원</span><span> 진행 상황 자동 저장</span></div>
  </PanelFrame>;
}

export function PausePanel({ save, hud, onClose, onNavigate }) {
  return <PanelFrame eyebrow="잠시 쉬어 가세요" title="도시는 기다려요" subtitle="다음 이야기는 바로 모퉁이 너머에 있습니다." onClose={onClose} className="pause-panel">
    <div className="pause-location"><MapPin size={19} /><div><strong>{hud.district.name}</strong><span>{hud.district.street}</span></div><span className="pause-time">18:42</span></div>
    <button className="primary-button w-full" onClick={onClose}>거리로 돌아가기 <ArrowRight size={19} /></button>
    <div className="pause-menu">{[['map', '지도 둘러보기', Compass], ['missions', '심부름 찾기', Briefcase], ['garage', '차고 방문', CarProfile], ['settings', '설정', Wrench], ['help', '조작법과 팁', Keyboard]].map(([id, label, Icon]) => <button key={id} onClick={() => onNavigate(id)}><Icon size={21} weight="light" /><span>{label}</span><CaretRight size={16} /></button>)}</div>
    <div className="pause-stats"><div><span>보유 금액</span><strong>{money(save.cash)}</strong></div><div><span>완료한 심부름</span><strong>{String(save.completed.length).padStart(2, '0')}</strong></div><div><span>주행 거리</span><strong>{(hud.distance / 1000).toFixed(1)} <small>km</small></strong></div></div>
    <div className="pause-save"><CheckCircle size={13} /> 진행 상황이 이 브라우저에 저장됩니다.</div>
  </PanelFrame>;
}

export function ResultPanel({ result, onClose, onRetry, onJobs }) {
  return <PanelFrame eyebrow={result.success ? '또 하나의 이야기 완성' : '모든 이야기에는 우회로가 있습니다'} title={result.success ? '잘 해냈습니다' : '이번에는 아쉽네요'} onClose={onClose} className={`result-panel ${result.success ? 'success-result' : ''}`}>
    <div className="result-icon">{result.success ? <Trophy size={53} weight="light" /> : <FlagCheckered size={53} weight="light" />}</div><p className="result-job">{result.name}</p>
    {result.success ? <><p className="result-amount">+{money(result.reward)}</p><p className="result-copy">조금 더 여유롭고, 조금 더 유명해졌습니다.</p><div className="result-stats"><div><span>완주 시간</span><strong>{clockTime(result.time)}</strong></div><div><span>시간 보너스</span><strong>{money(result.bonus)}</strong></div>{result.record && <div className="record-badge"><Trophy size={16} /> 개인 최고 기록</div>}</div>{typeof result.cargoSummary === 'string' && <div className="result-cargo"><ParcelIcon /><p>{result.cargoSummary}</p></div>}</> : <p className="result-copy">{result.reason}</p>}
    <button className="primary-button w-full" onClick={result.success ? onClose : () => onRetry(result.id)}>{result.success ? '도시로 돌아가기' : '다시 도전하기'}<ArrowRight size={18} /></button><button className="text-button result-other" onClick={onJobs}>다른 심부름 찾기 <ArrowUpRight size={15} /></button>
  </PanelFrame>;
}
