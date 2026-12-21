import { readSheetObjects, upsertRowByCompositeKey } from '@/lib/server/googleSheets';

/**
 * 크루원 자기 조회(/my) 로그인 시도 횟수 제한
 *
 * - 같은 이름으로 MAX_FAILS번 연속 틀리면 LOCK_MINUTES분 동안 잠금
 * - 마지막 실패 후 LOCK_MINUTES분이 지나면 실패 횟수는 자동 초기화
 * - 성공하면 실패 횟수 초기화
 * - 기록은 MyAuthLock 시트 (name, fail_count, locked_until, updated_at)
 *   운영진이 잠금을 바로 풀어주려면 해당 행의 fail_count를 0, locked_until을 비우면 된다.
 *
 * ⚠️ 시트 읽기/쓰기에 실패해도 조회 기능 자체는 막지 않는다(가용성 우선).
 */

export const MAX_FAILS = 3;
export const LOCK_MINUTES = 15;

const SHEET = 'MyAuthLock';
const LOCK_MS = LOCK_MINUTES * 60 * 1000;

type LockRow = { name?: string; fail_count?: string; locked_until?: string; updated_at?: string };

type LockState = { failCount: number; lockedUntilMs: number | null };

function parseMs(v?: string): number | null {
  const t = Date.parse(String(v ?? '').trim());
  return Number.isFinite(t) ? t : null;
}

async function readState(name: string): Promise<LockState> {
  const rows = (await readSheetObjects(SHEET)) as LockRow[];
  const row = rows.find((r) => String(r.name ?? '').trim() === name);
  if (!row) return { failCount: 0, lockedUntilMs: null };

  const now = Date.now();
  const lockedUntilMs = parseMs(row.locked_until);
  const lastFailMs = parseMs(row.updated_at);
  let failCount = Number(String(row.fail_count ?? '0').trim()) || 0;

  // 잠금이 끝났거나, 마지막 실패 후 LOCK_MINUTES가 지났으면 새로 시작
  if (lockedUntilMs !== null && lockedUntilMs <= now) failCount = 0;
  if (lockedUntilMs === null && lastFailMs !== null && now - lastFailMs > LOCK_MS) failCount = 0;

  return { failCount, lockedUntilMs: lockedUntilMs !== null && lockedUntilMs > now ? lockedUntilMs : null };
}

async function writeState(name: string, failCount: number, lockedUntilMs: number | null) {
  await upsertRowByCompositeKey(SHEET, [{ column: 'name', value: name }], {
    fail_count: String(failCount),
    locked_until: lockedUntilMs ? new Date(lockedUntilMs).toISOString() : '',
    // updated_at = 마지막 기록 시각(ISO, UTC). 실패 횟수 자동 초기화 판정에 사용
    updated_at: new Date().toISOString(),
  });
}

/** 잠겨 있으면 남은 분(올림)을, 아니면 null */
export async function getLockRemainingMinutes(name: string): Promise<number | null> {
  try {
    const s = await readState(name);
    if (!s.lockedUntilMs) return null;
    return Math.max(1, Math.ceil((s.lockedUntilMs - Date.now()) / 60000));
  } catch (e) {
    console.error('[myAuthLock] read failed', e);
    return null;
  }
}

/**
 * 실패 1회 기록. 반환:
 * - locked: 이번 실패로 잠겼는지
 * - remaining: 잠기기 전까지 남은 시도 횟수
 */
export async function recordFailure(name: string): Promise<{ locked: boolean; remaining: number }> {
  try {
    const s = await readState(name);
    const next = s.failCount + 1;
    if (next >= MAX_FAILS) {
      await writeState(name, next, Date.now() + LOCK_MS);
      return { locked: true, remaining: 0 };
    }
    await writeState(name, next, null);
    return { locked: false, remaining: MAX_FAILS - next };
  } catch (e) {
    console.error('[myAuthLock] write failed', e);
    return { locked: false, remaining: MAX_FAILS };
  }
}

/** 성공 시 초기화 (기록이 있을 때만 씀) */
export async function resetFailures(name: string) {
  try {
    const s = await readState(name);
    if (s.failCount === 0 && !s.lockedUntilMs) return;
    await writeState(name, 0, null);
  } catch (e) {
    console.error('[myAuthLock] reset failed', e);
  }
}

