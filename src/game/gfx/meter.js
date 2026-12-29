// 무게 재기와 동적 해상도. 그림에는 들어가지 않는 숫자라서, gfx 코드 가운데 여기서만 실제 시계(performance.now)를 쓴다.
const KEEP = 120, AWAY = 1000;      // 최근 120장을 기억한다. 1초 넘게 빈 것은 다른 탭에 다녀온 것으로 보고 세지 않는다

export class Meter {
  constructor(now = () => performance.now()) { this.now = now; this.reset(); this.calls = 0; this.triangles = 0; }

  reset() { this.last = null; this.times = []; }

  // 한 장을 그릴 때마다 부른다. 앞 장과의 간격(ms)을 돌려주고, 셀 수 없으면 null. 일시 정지 중에 그린 것은 세지 않는다.
  frame({ calls, triangles }, paused = false) {
    const time = this.now(), gap = this.last === null ? null : time - this.last;
    this.last = paused ? null : time; this.calls = calls; this.triangles = triangles;
    if (paused || gap === null || gap > AWAY) return null;
    this.times.push(gap); if (this.times.length > KEEP) this.times.shift();
    return gap;
  }

  // { ms 평균, slow 느린 쪽 5%, calls 그리기 호출, triangles 삼각형 }
  read() {
    const { calls, triangles } = this, n = this.times.length;
    if (!n) return { ms: null, slow: null, calls, triangles };
    const sorted = [...this.times].sort((a, b) => a - b);
    return { ms: sorted.reduce((sum, t) => sum + t, 0) / n, slow: sorted[Math.min(n - 1, Math.floor(n * .95))], calls, triangles };
  }
}

// 동적 해상도: 느리면 장면 버퍼를 조금 작게 그리고(맨 끝 단계가 화면 크기로 늘린다), 여유가 생기면 되돌린다.
// - 2초 평균이 36 ms를 넘으면 0.1 내린다(0.6까지). 25 ms 아래가 4초 이어지면 0.1 올린다(1.0까지).
// - 내렸는데 빨라지지 않으면 화면 크기가 아니라 다른 것이 느린 것이다. 흐리게만 만들 뿐이므로 되돌리고 20초 쉰다.
// - 올리자마자 다시 느려지면, 다음에는 두 배 오래 지켜본 뒤에 올린다(오르내림이 눈에 띄지 않게).
const WINDOW = 2000, SLOW = 36, CALM = 25, STEP = .1, MIN = .6, REST = 20000, HELPED = .95, LONGEST = 64000;
const round = value => Math.round(value * 10) / 10;

export class DynamicScale {
  constructor() { this.value = 1; this.patience = 4000; this.reset(); }

  reset() { this.total = 0; this.frames = 0; this.calm = 0; this.rest = 0; this.trial = null; this.sinceRaise = Infinity; }

  // 앞 장과의 간격을 받는다. 배율이 바뀌면 true.
  push(gap) {
    this.total += gap; this.frames++;
    if (this.total < WINDOW) return false;
    const span = this.total, average = span / this.frames, before = this.value;
    this.total = 0; this.frames = 0; this.rest = Math.max(0, this.rest - span); this.sinceRaise += span;
    if (this.trial !== null) {                          // 방금 내린 것이 도움이 됐나
      const helped = average < this.trial * HELPED; this.trial = null;
      if (!helped) { this.value = round(before + STEP); this.rest = REST; this.calm = 0; return true; }
    }
    if (average > SLOW) {
      this.calm = 0;
      if (this.rest > 0 || before <= MIN) return false;
      if (this.sinceRaise < 10000) this.patience = Math.min(LONGEST, this.patience * 2);
      this.trial = average; this.value = round(before - STEP); return true;
    }
    this.calm = average < CALM ? this.calm + span : 0;
    if (this.calm < this.patience || before >= 1) return false;
    this.calm = 0; this.sinceRaise = 0; this.value = round(before + STEP); return true;
  }
}
