import { useState } from 'react';
import { ArrowUpRight, Minus, Plus } from '@phosphor-icons/react';
import { withoutGfx } from '../game/gfx/options.js';
import { LEVEL_NAMES } from '../game/gfx/levels.js';
import '../gfx.css';

const ms = value => (value === null ? '–' : Math.round(value));
const million = value => (value / 1e6).toFixed(2) + 'M';
// 마우스나 손가락으로 누른 뒤에는 초점을 게임에 돌려준다. 그대로 두면 다음에 누른 SPACE(사이드브레이크)가 이 단추를 또 누른다.
const press = action => event => { if (event.detail > 0) event.currentTarget.blur(); action(); };

// 달리는 화면의 단추 줄: 낮추기 · 지금 단계와 무게 · 올리기. 가운데를 누르면 무게가 숨는다.
export function GfxBar({ gfx, engine }) {
  const [open, setOpen] = useState(true);
  const set = level => () => engine?.gfx?.setLevel(level);
  return <section className={`gfx-bar ${gfx.preparing ? 'gfx-preparing' : ''}`} aria-label="그래픽 단계 (시험판)">
    <button aria-label="그래픽 단계 낮추기" disabled={gfx.level <= 0} onClick={press(set(gfx.level - 1))}><Minus size={16} weight="bold" /></button>
    <button className="gfx-now" aria-label={`그래픽 LEVEL ${gfx.level} ${gfx.name}. 누르면 무게 표시를 ${open ? '숨깁니다' : '보입니다'}`} aria-expanded={open} onClick={press(() => setOpen(!open))}>
      <strong><b>L{gfx.level}</b> {gfx.name}</strong>
      {!gfx.supported ? <small>이 기기에서는 0만 됩니다</small> : gfx.preparing ? <small>준비하고 있습니다</small> : open && <>
        <small>{ms(gfx.ms)} ms · 느릴 때 {ms(gfx.slow)}</small>
        <small>{gfx.calls}회 · {million(gfx.triangles)}{gfx.scale !== null && ` · ×${gfx.scale.toFixed(1)}`}</small>
      </>}
    </button>
    <button aria-label="그래픽 단계 올리기" disabled={gfx.level >= gfx.last || !gfx.supported} onClick={press(set(gfx.level + 1))}><Plus size={16} weight="bold" /></button>
  </section>;
}

// 설정 창의 한 줄: 0~9를 바로 고른다
export function GfxRow({ gfx, engine }) {
  return <div className="setting-row gfx-row"><span>그래픽 LEVEL <em>시험판</em><small>{gfx.supported ? `0은 기존 화면 그대로 · 고른 단계 ${gfx.level} ${gfx.name}` : '이 기기에서는 0만 됩니다.'}</small></span>
    <div className="gfx-choice">
      <div className="segmented-control gfx-levels">{LEVEL_NAMES.map((name, level) => <button key={level} title={name} aria-label={`LEVEL ${level} ${name}`} aria-pressed={gfx.level === level} disabled={level > 0 && !gfx.supported} className={gfx.level === level ? 'selected' : ''} onClick={() => engine?.gfx?.setLevel(level)}>{level}</button>)}</div>
      <a href={withoutGfx(window.location.search)}>시험판 끄고 기존 화면으로 <ArrowUpRight size={12} /></a>
    </div>
  </div>;
}
