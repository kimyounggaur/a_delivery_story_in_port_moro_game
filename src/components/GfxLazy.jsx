// 그래픽 시험판의 화면 부품. 주소에 gfx=1이 있을 때만 그려지고, 그때 비로소 GfxSwitch.jsx를 내려받는다.
import { Suspense, lazy } from 'react';

const part = name => lazy(() => import('./GfxSwitch.jsx').then(module => ({ default: module[name] })));
const Bar = part('GfxBar'), Row = part('GfxRow');
export const GfxBar = props => <Suspense fallback={null}><Bar {...props} /></Suspense>;
export const GfxRow = props => <Suspense fallback={null}><Row {...props} /></Suspense>;
