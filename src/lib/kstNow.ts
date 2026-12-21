/**
 * 한국 시간(KST, Asia/Seoul) 기준 "지금"을 반환한다.
 *
 * 반환값은 로컬 getter(getFullYear/getMonth/getDate/getHours...)가
 * KST 벽시계 값을 돌려주도록 만든 Date다. 서버(Vercel=UTC)든 브라우저든
 * 실행 환경 시간대와 상관없이 "지금이 몇 년 몇 분기/반기인지" 판단할 때 사용한다.
 *
 * ⚠️ 절대 시각(getTime) 비교나 저장용으로 쓰지 말 것 — 달력 계산 전용.
 */
export function kstNow(): Date {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date());

  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value);

  const y = get('year');
  const m = get('month');
  const d = get('day');
  const hh = get('hour');
  const mm = get('minute');
  const ss = get('second');

  // 혹시라도 파싱 실패하면 기존 동작(new Date())으로 안전하게 대체
  if (![y, m, d, hh, mm, ss].every(Number.isFinite)) return new Date();

  return new Date(y, m - 1, d, hh, mm, ss, 0);
}
