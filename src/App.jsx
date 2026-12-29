import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUpRight, ArrowRight, Briefcase, CarProfile, Check, CheckCircle, Compass, FlagCheckered, GameController, GearSix, Heart, Keyboard, MapPin, MusicNotes, Pause, Play, Plus, Radio, Shield, SpeakerHigh, SpeakerSlash, Star, SteeringWheel, Sun, X, Lightning, PersonSimpleWalk, ArrowCounterClockwise, CaretLeft, CaretRight, ArrowUp, ArrowDown, Hand, Question, Bag, Wrench, BookOpen } from '@phosphor-icons/react';
import GameEngine from './game/Engine.js';
import { readSave, VEHICLES, MISSIONS, money, clockTime } from './game/data.js';
import { getMapProfile } from './game/mapProfiles.js';
import Minimap from './components/Minimap.jsx';
import { GaragePanel, HelpPanel, MapPanel, MissionsPanel, PausePanel, ResultPanel, SettingsPanel } from './components/Panels.jsx';
import { MissionStageIcon } from './components/MissionArt.jsx';
import Rulebook from './components/Rulebook.jsx';
import { GfxBar } from './components/GfxLazy.jsx';
import { readGfx } from './game/gfx/options.js';

const PARCEL_ICON = import.meta.env.BASE_URL + 'remaster/cargo/parcel_icon.png';
const GATE_LABELS = {
  open: '지름길 열림',
  warning: '곧 닫힘 · 큰길',
  closed: '지름길 닫힘 · 큰길',
  opening: '개방 중 · 큰길',
};
const CARGO_LABELS = { stable: '짐 안정', tilting: '짐 기울어짐', strong: '큰 쏠림' };

const INITIAL_HUD = {
  speed: 0, gear: 'N', health: 100, nitro: 100, wanted: 0, escaping: false, escapeProgress: 0, bustedProgress: 0, distance: 0,
  district: { name: '시계시장', street: '트램라인 대로' }, position: { x: 6, z: 210 }, heading: 0, carPosition: { x: 6, z: 210 }, target: null, targetDistance: 0, route: [], police: [], onFoot: false, moving: false, mission: null,
};

function Brand({ small = false }) {
  return <div className={`brand ${small ? 'brand-small' : ''}`}><div className="brand-mark"><span>ㅌ</span><span>↗</span><i /></div><div className="brand-text"><strong>트램라인</strong><span>스토리즈 / 포트 모로</span></div></div>;
}

function Navigation({ panel, onOpen }) {
  return <nav className="main-navigation" aria-label="게임 탐색">{[['explore', '둘러보기', Compass], ['missions', '심부름', Briefcase], ['garage', '차고', CarProfile], ['rulebook', '롤북', BookOpen]].map(([id, name, Icon]) => <button key={id} aria-label={id === 'rulebook' ? '게임 롤북' : undefined} aria-haspopup={id === 'rulebook' ? 'dialog' : undefined} aria-expanded={id === 'rulebook' ? panel === 'rulebook' : undefined} onClick={() => onOpen(id)} className={(id === 'explore' ? !panel || panel === 'map' : panel === id) ? 'active' : ''}><Icon size={16} weight="regular" /><span>{name}</span>{id === 'missions' && <i>{MISSIONS.length}</i>}</button>)}</nav>;
}

function Speedometer({ hud, vehicle }) {
  const boosted = hud.boosting || hud.race?.boost;
  return <section className={`speedometer ${boosted ? 'boost-active' : ''}`} aria-label="차량 상태"><div className="vehicle-label"><span>{hud.onFoot ? '도보' : `${vehicle.maker} ${vehicle.name.toUpperCase()}`}</span>{hud.onFoot ? <PersonSimpleWalk size={16} /> : <CarProfile size={20} />}</div>
    <div className="speed-line"><span className="gear-indicator">{hud.onFoot ? '–' : hud.gear}</span><strong className="speed-number">{String(hud.speed).padStart(3, '0')}</strong><div className="speed-unit"><span>KM/H</span><span>{boosted ? '부스트' : '자동'}</span></div></div>
    <div className="rpm-track">{Array.from({ length: 30 }, (_, i) => <i key={i} className={i < (hud.speed ? Math.min(30, hud.speed / 7.6 + 2) : 2) ? `lit ${i > 24 ? 'redline' : ''}` : ''} />)}</div>
    <div className="nitro-track"><Lightning size={11} weight="fill" /><div><span style={{ transform: `scaleX(${hud.nitro / 100})` }} /></div><kbd>SHIFT</kbd></div>
  </section>;
}

function DrivingFeedback({ hud, reducedMotion }) {
  const { race, delivery } = hud;
  if ((!race && !delivery) || hud.mission?.countdown > 0 || hud.onFoot) return null;
  if (race) {
    const label = race.message || (race.drift === 'charging' ? '드리프트 준비' : race.slip > 0 && race.slip < 1 ? '바람길 충전' : null);
    if (!label && !race.slip) return null;
    return <aside className={`driving-feedback race-feedback ${race.boost || race.drift === 'ready' || race.slip >= 1 ? 'interaction-ready' : ''}`} aria-label="주행 기술">
      <div className="feedback-title" role="status">{race.drift === 'ready' || race.boost ? <Lightning size={19} weight="fill" /> : <ArrowUpRight size={19} />}<strong>{label || '추월 준비'}</strong></div>
      {race.slip > 0 && !race.boost && race.drift !== 'ready' && <div className="slipstream-meter" role="progressbar" aria-label="바람길 충전" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(race.slip * 100)}>{[0, 1].map(i => <span key={i}><i style={{ transform: `scaleX(${Math.min(1, race.slip)})` }} /></span>)}</div>}
    </aside>;
  }
  const { cargo, gate } = delivery;
  return <aside className="driving-feedback delivery-feedback" aria-label="배달 차량 상태">
    <div className={`cargo-feedback cargo-${cargo.state}`} role="status">
      <div className="cargo-lean"><img src={PARCEL_ICON} alt="" style={{ transform: `rotate(${reducedMotion ? 0 : cargo.lean}deg)` }} />{Math.abs(cargo.lean) > 1 && <span aria-hidden="true">{cargo.lean < 0 ? '←' : '→'}</span>}</div>
      <div><strong>{CARGO_LABELS[cargo.state]}</strong><small>큰 쏠림 {cargo.count}회</small></div>
    </div>
    {(gate.advised || gate.committed) && <div role="status" className={`gate-feedback gate-${gate.phase}`}>
      {gate.committed || gate.phase === 'open' ? <ArrowUpRight size={16} /> : <span className="gate-bar" aria-hidden="true" />}
      <strong>{gate.committed ? '지름길 합류' : GATE_LABELS[gate.phase]}</strong>
    </div>}
  </aside>;
}

function TouchButton({ label, input, icon: Icon, engine, className = '' }) {
  const pointer = useRef(null);
  const finish = (event, reason) => {
    if (pointer.current !== event.pointerId) return;
    pointer.current = null;
    engine?.touchInput(input, false, reason);
  };
  return <button className={`touch-button ${className}`} aria-label={label} onPointerDown={event => {
    event.preventDefault();
    if (event.button > 0 || (pointer.current !== null && event.currentTarget.hasPointerCapture(pointer.current))) return;
    pointer.current = event.pointerId;
    event.currentTarget.setPointerCapture(event.pointerId);
    engine?.touchInput(input, true);
  }} onPointerUp={event => finish(event, 'release')} onPointerCancel={event => finish(event, 'cancel')} onLostPointerCapture={event => finish(event, 'cancel')}>{Icon ? <Icon size={25} /> : label}</button>;
}

export default function App() {
  const host = useRef(null), engineRef = useRef(null), panelRef = useRef(null), saveRef = useRef(null);
  const [mapProfile] = useState(() => getMapProfile(window.location.search));
  const [save, setSave] = useState(() => readSave(mapProfile.saveKey)); if (!saveRef.current) saveRef.current = save;
  const [hud, setHud] = useState(INITIAL_HUD);
  const [ready, setReady] = useState(false), [loading, setLoading] = useState({ progress: 3, text: '새로운 이야기를 준비하고 있습니다' });
  const [error, setError] = useState(null), [panel, setPanel] = useState(null), [result, setResult] = useState(null);
  const [notifications, setNotifications] = useState([]), [station, setStation] = useState('항구의 주파수');
  const [welcomeDismissed, setWelcomeDismissed] = useState(false), [radioOpen, setRadioOpen] = useState(false);
  const [showSaved, setShowSaved] = useState(false);
  const timers = useRef(new Set());
  const [gfx] = useState(() => readGfx(window.location.search));      // 그래픽 시험판(?gfx=1). 없으면 null

  const schedule = useCallback((callback, delay) => { const id = setTimeout(() => { callback(); timers.current.delete(id); }, delay); timers.current.add(id); return id; }, []);
  const openPanel = useCallback(next => {
    const current = panelRef.current;
    const resolved = next === 'explore' ? (current ? null : 'map') : next === 'blur' ? (current || 'pause') : current === next || next === 'pause' && current ? null : next;
    panelRef.current = resolved; setPanel(resolved); engineRef.current?.setPaused(!!resolved);
    if (next !== 'blur') engineRef.current?.audio.start();
  }, []);
  const closePanel = useCallback(() => { panelRef.current = null; setPanel(null); engineRef.current?.setPaused(false); }, []);

  useEffect(() => {
    const engine = new GameEngine(host.current, structuredClone(saveRef.current), {
      onLoad: (progress, text) => setLoading({ progress, text }),
      onReady: instance => { engineRef.current = instance; setReady(true); instance.setSettings(instance.save.settings, false); },
      onError: setError,
      onHud: setHud,
      onSave: next => { setSave(next); setShowSaved(true); schedule(() => setShowSaved(false), 1800); },
      onAction: openPanel,
      onMission: () => setResult(null),
      onResult: next => { setResult(next); panelRef.current = 'result'; setPanel('result'); engineRef.current?.setPaused(true); },
      onNotify: notification => {
        setNotifications(current => [...current.slice(-1), notification]);
        schedule(() => setNotifications(current => current.filter(n => n.id !== notification.id)), 4700);
      },
      onRadio: setStation,
    }, mapProfile, { gfx });
    return () => { for (const t of timers.current) clearTimeout(t); engine.dispose(); engineRef.current = null; };
  }, [openPanel, schedule, mapProfile]);

  const startMission = id => { closePanel(); setWelcomeDismissed(true); engineRef.current?.startMission(id); };
  const vehicle = VEHICLES.find(v => v.id === save.vehicle) || VEHICLES[0];
  const engine = engineRef.current;
  const muted = save.settings.volume === 0 && save.settings.music === 0;
  const mute = () => { engine?.audio.start(); engine?.setSettings({ ...save.settings, volume: muted ? .45 : 0, music: muted ? .32 : 0 }); };
  const welcomeVisible = !welcomeDismissed && !hud.moving && !hud.mission && !panel;
  return <main className={`game-shell ${ready ? 'game-ready' : ''} ${panel ? 'panel-open' : ''} ${hud.race || hud.delivery ? 'driving-interactions' : ''}`}>
    <div className="world-canvas" ref={host} />
    <div className="world-vignette" aria-hidden="true" />
    <div className="film-grain" aria-hidden="true" />

    <header className="topbar">
      <button className="brand-button" onClick={() => panel ? closePanel() : openPanel('pause')} aria-label="포트 모로 홈"><Brand /></button>
      <Navigation panel={panel} onOpen={openPanel} />
      <div className="header-right"><div className="cash-balance"><span>보유 금액</span><strong>{money(save.cash)}</strong></div><span className="header-divider" /><button className="icon-button settings-button" onClick={() => openPanel('settings')} aria-label="설정"><GearSix size={21} weight="light" /></button><button className={`avatar-button ${panel === 'pause' ? 'active' : ''}`} onClick={() => openPanel('pause')} aria-label="플레이어 메뉴 열기"><span className="avatar-initials">나</span><i /></button></div>
    </header>

    <div className={`hud-layer ${panel ? 'obscured' : ''}`}>
      <div className="session-strip"><div className="session-mode"><span className="status-dot" /><span>{mapProfile.id === 'b' ? (hud.mission ? '후보 A+B · 심부름' : '후보 A+B · 프리뷰') : mapProfile.id === 'a' ? (hud.mission ? '후보 A · 심부름' : '후보 A · 프리뷰') : (hud.mission ? '심부름 중' : '자유 주행')}</span><i /><span className="session-name">{mapProfile.id === 'b' ? <a href="?map=a" aria-label="후보 A 지도에서 다시 시작">후보 A로 돌아가기</a> : mapProfile.id === 'a' ? <a href="?" aria-label="기존 지도에서 다시 시작">기존 지도 돌아가기</a> : '1인 세션'}</span></div><div className="world-weather"><Sun size={17} /><span>{save.settings.time === 'night' ? '22:16' : save.settings.time === 'day' ? '13:24' : '18:42'}</span><i /><span>27°C</span></div></div>

      {hud.gfx && <GfxBar gfx={hud.gfx} engine={engine} />}
      <div className="upper-left-content">
        <div className={`location-heading ${hud.moving ? 'location-compact' : ''}`}><p className="eyebrow"><span className="line-mark" /> 환영합니다</p><h1>포트 모로<span>.</span></h1><p className="city-tagline">거리마다 이야기가 흐릅니다.</p></div>
        <button className="featured-job" onClick={() => openPanel('missions')}><div className="featured-job-icon"><Briefcase size={21} weight="light" /></div><div><span className="eyebrow">{hud.mission ? '현재 심부름' : '새로운 이야기가 기다립니다'}</span><strong>{hud.mission ? hud.mission.name : '마지막 전차'}</strong><span className="job-small-copy">{hud.mission ? hud.mission.objective : '잃어버린 배송 가방을 되찾으세요.'}</span></div><ArrowUpRight size={19} className="job-open" /><div className="featured-job-bottom"><span>{hud.mission ? '심부름 진행 중' : '이야기 심부름'} <i /></span><span>{money(hud.mission?.reward || 12500)} <small>보상</small></span></div></button>
      </div>

      <div className={`wanted-display ${hud.wanted ? 'wanted-active' : ''}`}><div className="stars">{Array.from({ length: 5 }, (_, i) => <Star key={i} size={21} weight={i < hud.wanted ? 'fill' : 'regular'} className={i < hud.wanted ? 'active' : ''} />)}</div><span>{hud.wanted ? hud.escaping ? '당신을 찾고 있습니다' : '경찰이 추적 중입니다' : '경찰의 주시를 벗어났습니다'}</span>{hud.wanted > 0 && <div className="escape-track"><i style={{ width: `${hud.escapeProgress * 100}%` }} /></div>}{hud.bustedProgress > .1 && <div className="busted-warning">체포까지 {Math.ceil(hud.bustedProgress * 100)}% · 움직이세요!</div>}</div>


      {hud.mission && <div className="active-mission-hud"><div><MissionStageIcon mission={hud.mission} /><span>{hud.mission.id === 'circuit' ? '체크포인트 경주' : '현재 목표'}</span><strong className={hud.mission.remaining < 30 ? 'time-critical' : ''}>{clockTime(hud.mission.remaining)}</strong></div><p>{hud.mission.objective}</p><div className="mission-progress-track">{Array.from({ length: hud.mission.total }, (_, i) => <i key={i} className={i < hud.mission.stage ? 'complete' : i === hud.mission.stage ? 'current' : ''} />)}</div>{hud.targetDistance > 0 && <span className="mission-distance"><MapPin size={12} /> {hud.targetDistance} m 앞</span>}</div>}

      {hud.mission?.countdown > 0 && <div className="countdown-overlay"><span>준비하세요</span><strong>{Math.ceil(hud.mission.countdown)}</strong><p>{hud.mission.name}</p></div>}

      <div className="bottom-left"><div className="current-location"><MapPin size={16} weight="fill" /><div><strong>{hud.district.name}</strong><span>{hud.district.street}</span></div><span className="location-number">모로—01</span></div><Minimap hud={hud} engine={engine} onOpen={() => openPanel('map')} /><div className="player-vitals"><span><Heart size={12} weight="fill" />{Math.round(hud.health)}<i>내구도</i></span><span><Lightning size={12} weight="fill" />{Math.round(hud.nitro)}<i>니트로</i></span><button onClick={() => openPanel('map')}>지도 <kbd>M</kbd></button></div></div>

      {welcomeVisible && <section className="tram-ticket" aria-label="트램라인 스토리즈 시작 메뉴">
        <div className="ticket-stub"><span>포트 모로</span><strong>01</strong><small>종일<br/>자유 이용권</small><i>|||| || ||| ||||| ||</i></div>
        <div className="ticket-body"><span className="ticket-kicker">작은 도시, 나만의 속도.</span><h2>트램라인<br/><em>스토리즈.</em></h2><p>배달차 한 대, 특별한 {MISSIONS.length}가지 심부름, 그리고 길을 잃어도 좋은 항구.</p>
          <div className="ticket-route"><i/><span>시계시장</span><b/><i/><span>스핀들 부두</span><b/><i/></div>
          <div className="ticket-actions"><button onClick={() => {setWelcomeDismissed(true);engine?.audio.start();engine?.renderer.domElement.focus();}}>출근하고 운전하기 <ArrowRight size={20}/></button><button onClick={() => {setWelcomeDismissed(true);openPanel('help');}}>운전 안내</button></div>
        </div><span className="ticket-validation">계획 없이 떠나는 오후 한 번 유효</span>
      </section>}
      {hud.onFoot && <div className="foot-prompt"><kbd>E</kbd><span>{hud.nearCar ? '차에 다시 오르기' : '도시를 걸어보세요 · SHIFT로 달리기'}</span></div>}
      <div className="bottom-right"><DrivingFeedback hud={hud} reducedMotion={save.settings.reducedMotion} /><Speedometer hud={hud} vehicle={vehicle} /><button className="radio-widget" onClick={() => { setRadioOpen(!radioOpen); engine?.audio.start(); }} aria-label="라디오 조작"><div className="radio-icon"><Radio size={20} weight="light" /></div><div><span className="eyebrow">{station === '라디오 끔' ? '도시의 소리 듣기' : '지금 재생 중'}</span><strong>{station}</strong></div><div className={`equalizer ${station === '라디오 끔' ? 'stopped' : ''}`}>{[1, 2, 3, 4].map(i => <i key={i} />)}</div></button>{radioOpen && <div className="radio-popover"><span className="eyebrow">나만의 운전 음악</span>{['항구의 주파수', '가마 라디오 88.4', '라디오 끔'].map((name, index) => <button key={name} onClick={() => { if (!engine) return; engine.audio.station = index; engine.audio.setSettings(save.settings); setStation(name); setRadioOpen(false); }}><span>{index === 2 ? '—' : `0${index + 1}`}</span>{name}{station === name && <Check size={14} />}</button>)}</div>}</div>
      {!panel && <div className="touch-controls"><div className="touch-steering"><TouchButton label="왼쪽 조향" input="a" icon={CaretLeft} engine={engine} /><TouchButton label="오른쪽 조향" input="d" icon={CaretRight} engine={engine} /></div><div className="touch-actions"><button className="touch-button touch-small" aria-label="차량 타기 또는 내리기" onClick={() => engine?.toggleVehicle()}><CarProfile size={21} /></button><TouchButton label="니트로" input="shift" icon={Lightning} engine={engine} className="touch-small" /><TouchButton label="사이드브레이크" input=" " icon={Hand} engine={engine} className="touch-small touch-handbrake" /><TouchButton label="제동" input="s" icon={ArrowDown} engine={engine} className="touch-brake" /><TouchButton label="가속" input="w" icon={ArrowUp} engine={engine} className="touch-accelerate" /></div></div>}
    </div>

      <div className={`notifications ${panel ? 'notifications-over-panel' : ''}`} aria-live="polite">{notifications.map(n => <div className={`toast toast-${n.type}`} key={n.id}><div className="toast-icon">{n.type === 'success' ? <CheckCircle size={22} /> : n.type === 'police' ? <Shield size={22} /> : n.type === 'bonus' ? <Plus size={21} /> : <Compass size={22} />}</div><div><strong>{n.title}</strong><p>{n.message}</p></div></div>)}</div>

    <footer className="control-bar"><div className="control-shortcuts"><span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> 주행</span><span><kbd>SPACE</kbd> 사이드브레이크</span><span><kbd>SHIFT</kbd> 니트로</span><button onClick={() => engine?.toggleVehicle()}><kbd>E</kbd> {hud.onFoot ? '차량 타기' : '차량 내리기'}</button><button onClick={() => engine?.cycleCamera()}><kbd>C</kbd> 카메라</button></div><div className="footer-right"><span className={`saved-status ${showSaved ? 'visible' : ''}`}><Check size={11} /> 저장됨</span><button onClick={mute} aria-label={muted ? '소리 켜기' : '소리 끄기'}>{muted ? <SpeakerSlash size={16} /> : <SpeakerHigh size={16} />}</button><button className="help-button" onClick={() => openPanel('help')}><Keyboard size={16} /><span>조작법</span></button><button onClick={() => openPanel('pause')} className="pause-button" aria-label="게임 일시 정지"><Pause size={13} weight="fill" /><kbd>ESC</kbd></button></div></footer>

    {panel === 'missions' && <MissionsPanel save={save} hud={hud} onStart={startMission} onCancel={() => engine?.abandonMission()} onClose={closePanel} />}
    {panel === 'garage' && <GaragePanel save={save} hud={hud} engine={engine} onClose={closePanel} />}
    {panel === 'map' && <MapPanel hud={hud} engine={engine} onClose={closePanel} onMissions={() => openPanel('missions')} />}
    {panel === 'settings' && <SettingsPanel save={save} engine={engine} gfx={hud.gfx} onClose={closePanel} />}
    {panel === 'help' && <HelpPanel onClose={closePanel} />}
    {panel === 'rulebook' && <Rulebook onClose={closePanel} mapId={mapProfile.id} />}
    {panel === 'pause' && <PausePanel save={save} hud={hud} onClose={closePanel} onNavigate={openPanel} />}
    {panel === 'result' && result && <ResultPanel result={result} onClose={closePanel} onRetry={startMission} onJobs={() => openPanel('missions')} />}

    {!ready && <div className={`loading-screen ${error ? 'load-error' : ''}`}><Brand /><div className="loading-center"><p className="eyebrow">이용권 한 장, 수많은 작은 이야기.</p><h2>{error ? '잠시 길을 벗어났어요.' : '당신의 이야기가 여기서 시작됩니다.'}</h2><p>{error || loading.text}</p>{error ? <button className="primary-button" onClick={() => window.location.reload()}>다시 시도 <ArrowCounterClockwise size={18} /></button> : <><div className="loading-track"><span style={{ transform: `scaleX(${loading.progress / 100})` }} /></div><span className="loading-percent">{loading.progress}%</span></>}</div><span className="loading-bottom">포트 모로 <i /> 트램라인 스토리즈</span></div>}
  </main>;
}
