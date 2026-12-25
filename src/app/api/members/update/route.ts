import { NextResponse } from "next/server";
import { getSheetsClient } from "@/lib/server/sheetsClient";
import { MIN_QUARTER_SCORE, MIN_HALF_SCORE_OB } from "@/lib/attendanceRules";
import {
  ROLE_ACTIONS,
  canApplyRoleAction,
  isRoleStatusAction,
  type MemberRole,
} from "@/lib/roleTransitions";
import { normalizePhone } from "@/lib/phone";

const SHEET_ID = process.env.GOOGLE_SHEETS_ID;

const MEMBERS_SHEET = "Members";
const ATTENDANCE_SHEET = "AttendanceHistory";
const MEMBER_INFO_HISTORY_SHEET = "MemberInfoHistory";

type MemberRow = Record<string, string>;

function normalizeBool(v: string) {
  const s = String(v ?? "").trim().toLowerCase();
  return s === "true" || s === "1" || s === "yes" || s === "y" || s === "활동";
}

async function getValues(rangeA1: string) {
  const sheets = getSheetsClient();
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SHEET_ID!,
    range: rangeA1,
  });
  return (res.data.values ?? []) as (string | number)[][];
}

async function readSheetAsRows(sheetName: string, range = "A1:Z") {
  const values = await getValues(`${sheetName}!${range}`);
  if (values.length === 0) return { headers: [], rows: [] as MemberRow[] };

  const headers = values[0].map((h) => String(h ?? "").trim());
  const rows: MemberRow[] = [];

  for (let i = 1; i < values.length; i += 1) {
    const rowVals = values[i];
    const obj: MemberRow = {};
    for (let c = 0; c < headers.length; c += 1) {
      const key = headers[c];
      if (!key) continue;
      obj[key] = String(rowVals?.[c] ?? "").trim();
    }
    rows.push(obj);
  }
  return { headers, rows };
}

function pad2(n: number) {
  return String(n).padStart(2, "0");
}

function lastDayOfMonth(y: number, m1: number) {
  // m1: 1-12
  return new Date(Date.UTC(y, m1, 0)).getUTCDate();
}

function getKSTDateParts() {
  const d = new Date();
  const parts = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(d);

  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { y: Number(get("year")), m: Number(get("month")), d: Number(get("day")) };
}

function rangeForQuarterKST() {
  const { y, m } = getKSTDateParts();
  const startMonth = Math.floor((m - 1) / 3) * 3 + 1; // 1,4,7,10
  const endMonth = startMonth + 2;
  return {
    start: `${y}-${pad2(startMonth)}-01`,
    end: `${y}-${pad2(endMonth)}-${pad2(lastDayOfMonth(y, endMonth))}`,
  };
}

function rangeForHalfKST() {
  const { y, m } = getKSTDateParts();
  const startMonth = m <= 6 ? 1 : 7;
  const endMonth = m <= 6 ? 6 : 12;
  return {
    start: `${y}-${pad2(startMonth)}-01`,
    end: `${y}-${pad2(endMonth)}-${pad2(lastDayOfMonth(y, endMonth))}`,
  };
}

function inRangeISO(dateISO: string, startISO: string, endISO: string) {
  return dateISO >= startISO && dateISO <= endISO;
}

function toISODateFromDot(dateRaw: string) {
  // 기대 입력: "2025. 12. 16" 또는 "2025.12.16"
  const s = String(dateRaw ?? "").trim();
  if (!s) return "";

  const compact = s.replace(/\s+/g, "");
  // "2026-10-24" / "2026.10.24" / "2026/10/24" / "2026. 10. 24" 모두 허용
  const parts = compact.split(/[.\-/]/).filter(Boolean);
  if (parts.length < 3) return "";

  const y = Number(parts[0]);
  const m = Number(parts[1]);
  const d = Number(parts[2]);

  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return "";
  if (m < 1 || m > 12 || d < 1 || d > 31) return "";

  return `${y}-${pad2(m)}-${pad2(d)}`;
}

/** =========================================
 * ✅ 컬럼 인덱스 → A1 컬럼 문자(A~Z)
 *  - 현재 range가 A1:Z라서 A~Z만 처리
 * ========================================= */
function colIndexToA1(colIndex: number) {
  // 0->A, 1->B ... 25->Z
  if (colIndex < 0 || colIndex > 25) {
    throw new Error("현재 구현은 A~Z까지만 지원합니다.(A1:Z 범위 기준)");
  }
  return String.fromCharCode("A".charCodeAt(0) + colIndex);
}

/** =========================================
 * ✅ 여러 회원의 여러 칸을 "한 번의 요청"으로 업데이트 (전부 반영 or 전부 실패)
 *  - 대상 행/컬럼을 먼저 전부 찾고, 하나라도 없으면 아무것도 쓰지 않고 에러
 *  - Sheets values.batchUpdate는 요청 하나가 통째로 적용/실패한다
 *  - 롤백용으로 변경 전 값을 함께 돌려준다
 * ========================================= */
type CellWrite = { range: string; values: string[][] };

function buildMemberCellWrites(
  headers: string[],
  rows: MemberRow[],
  patches: { memberId: string; patch: Record<string, string> }[],
): { writes: CellWrite[]; rollback: CellWrite[] } {
  if (headers.indexOf("member_id") < 0) throw new Error("Members 시트에 member_id 컬럼이 없습니다.");

  const writes: CellWrite[] = [];
  const rollback: CellWrite[] = [];

  for (const { memberId, patch } of patches) {
    const rowIndex = rows.findIndex((r) => (r["member_id"] ?? "").trim() === memberId.trim());
    if (rowIndex < 0) throw new Error(`member_id=${memberId} 를 찾을 수 없습니다.`);
    const sheetRowNumber = rowIndex + 2; // header=1행

    for (const [key, value] of Object.entries(patch)) {
      const col = headers.indexOf(key);
      if (col < 0) throw new Error(`Members 시트에 '${key}' 컬럼이 없습니다.`);
      const range = `${MEMBERS_SHEET}!${colIndexToA1(col)}${sheetRowNumber}`;
      writes.push({ range, values: [[String(value ?? "")]] });
      rollback.push({ range, values: [[String(rows[rowIndex]?.[key] ?? "")]] });
    }
  }

  return { writes, rollback };
}

async function batchWrite(data: CellWrite[]) {
  if (data.length === 0) return;
  const sheets = getSheetsClient();
  await sheets.spreadsheets.values.batchUpdate({
    spreadsheetId: SHEET_ID!,
    requestBody: { valueInputOption: "RAW", data },
  });
}

/**
 * Members 변경 + 이력 기록을 "전부 성공했을 때만" 남긴다.
 * 1) Members 일괄 변경 (한 요청)
 * 2) 이력 append
 * 3) 2)가 실패하면 1)을 변경 전 값으로 되돌림
 */
async function applyMembersWithHistory(
  headers: string[],
  rows: MemberRow[],
  patches: { memberId: string; patch: Record<string, string> }[],
  historyRows: (string | number)[][],
): Promise<{ ok: true } | { ok: false; message: string; rollbackFailed?: boolean }> {
  let built: { writes: CellWrite[]; rollback: CellWrite[] };
  try {
    built = buildMemberCellWrites(headers, rows, patches);
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "변경 대상을 확인하지 못했습니다." };
  }

  try {
    await batchWrite(built.writes);
  } catch (e) {
    console.error("[members/update] Members 일괄 변경 실패", e);
    return { ok: false, message: "회원 정보 변경 중 오류가 발생해 아무것도 반영되지 않았습니다." };
  }

  try {
    await appendRows(MEMBER_INFO_HISTORY_SHEET, historyRows);
  } catch (e) {
    console.error("[members/update] 이력 기록 실패 → 롤백 시도", e);
    try {
      await batchWrite(built.rollback);
      return { ok: false, message: "변경 이력 기록에 실패해 변경 내용을 모두 되돌렸습니다." };
    } catch (e2) {
      console.error("[members/update] 롤백 실패", e2);
      return {
        ok: false,
        rollbackFailed: true,
        message: "변경 이력 기록에 실패했고, 되돌리기도 실패했습니다. Members 시트에서 대상 회원의 값을 직접 확인해 주세요.",
      };
    }
  }

  return { ok: true };
}

/** =========================================
 * ✅ KST 시간 문자열 / history_id / appendRows
 * ========================================= */
function nowKSTString() {
  // "YYYY-MM-DD HH:mm:ss" (KST)
  const d = new Date();
  const parts = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(d);

  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}:${get("second")}`;
}

function makeHistoryId() {
  // 예: H20251221-113012-4821
  const stamp = nowKSTString().replace(/[-:\s]/g, ""); // YYYYMMDDHHmmss
  const rnd = Math.floor(Math.random() * 10000)
    .toString()
    .padStart(4, "0");
  return `H${stamp}-${rnd}`;
}

async function appendRows(sheetName: string, rows: (string | number)[][]) {
  const sheets = getSheetsClient();
  await sheets.spreadsheets.values.append({
    spreadsheetId: SHEET_ID!,
    range: `${sheetName}!A1`,
    valueInputOption: "RAW",
    insertDataOption: "INSERT_ROWS",
    requestBody: { values: rows },
  });
}

/** ======================================================
 * ✅ GET: (기존 조회 로직)
 * ====================================================== */
export async function GET(req: Request) {
  try {
    const url = new URL(req.url);

    const name = (url.searchParams.get("name") ?? "").trim();
    const rolesParam = (url.searchParams.get("roles") ?? "").trim(); // 단일 role
    const attendanceUnder = (url.searchParams.get("attendance_under") ?? "").trim(); // quarter|half

    // 1) Members 로드
    const { rows: members } = await readSheetAsRows(MEMBERS_SHEET, "A1:Z");

    // 2) 기본 필터: name / roles
    let filtered = members;

    if (name) {
      filtered = filtered.filter((m) => (m["name"] ?? "").includes(name));
    }

    if (rolesParam) {
      filtered = filtered.filter((m) => (m["role"] ?? "").trim() === rolesParam);
    }

    // 3) 출석 미달 필터(있을 때만 total_score 계산)
    let totalScoreByMember: Map<string, number> | null = null;

    if (attendanceUnder === "quarter" || attendanceUnder === "half") {
      // 활동 대상자만 (운영진/정회원/준회원 + is_active=true)
      const activeCandidates = filtered.filter((m) => {
        const role = ((m["role"] ?? "").trim() as MemberRole) || "";
        const active = normalizeBool(m["is_active"] ?? "");
        if (!active) return false;
        return role === "운영진" || role === "정회원" || role === "준회원" || role === "OB";
      });

      // 기간 결정(KST 기준)
      const { start, end } =
        attendanceUnder === "quarter" ? rangeForQuarterKST() : rangeForHalfKST();

      // AttendanceHistory 로드
      const { rows: attendanceRows } = await readSheetAsRows(ATTENDANCE_SHEET, "A1:Z");

      // member_id별 score 합산
      const sumByMember = new Map<string, number>();
      for (const r of attendanceRows) {
        const memberId = (r["member_id"] ?? "").trim();
        if (!memberId) continue;

        const dateISO = toISODateFromDot((r["date"] ?? "").trim());
        if (!dateISO) continue;
        if (!inRangeISO(dateISO, start, end)) continue;

        const score = Number((r["score"] ?? "0").trim());
        if (!Number.isFinite(score)) continue;

        sumByMember.set(memberId, (sumByMember.get(memberId) ?? 0) + score);
      }

      totalScoreByMember = sumByMember;

      // 기준 비교(미달자만)
      filtered = activeCandidates.filter((m) => {
        const role = ((m["role"] ?? "").trim() as MemberRole) || "";
        const memberId = (m["member_id"] ?? "").trim();
        const total = sumByMember.get(memberId) ?? 0;

        if (attendanceUnder === "quarter") {
          // 운영진/정회원/준회원: 분기 MIN_QUARTER_SCORE점 미달자
          if (!(role === "운영진" || role === "정회원" || role === "준회원")) return false;
          return total < MIN_QUARTER_SCORE;
        }

        // half: OB 반기 MIN_HALF_SCORE_OB점 미달자
        if (role !== "OB") return false;
        return total < MIN_HALF_SCORE_OB;
      });
    }

    // 4) 응답(조회/관리 UI에서 공통으로 쓸 필드 + total_score 선택적)
    const result = filtered
      .map((m) => {
        const member_id = (m["member_id"] ?? "").trim();

        const out: {
          member_id: string;
          name: string;
          role: string;

          phone_number: string;
          school: string;
          level: string;

          total_score?: number;
        } = {
          member_id,
          name: (m["name"] ?? "").trim(),
          role: (m["role"] ?? "").trim(),

          phone_number: (m["phone_number"] ?? "").trim(),
          school: (m["school"] ?? "").trim(),
          level: (m["level"] ?? "").trim(),
        };

        if (totalScoreByMember) {
          out.total_score = totalScoreByMember.get(member_id) ?? 0;
        }

        return out;
      })
      .filter((m) => m.member_id && m.name && m.role);

    return NextResponse.json({ ok: true, members: result });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Unknown error";
    return NextResponse.json({ ok: false, message: msg }, { status: 500 });
  }
}

/** ======================================================
 * ✅ POST: 회원관리 변경사항 반영 + MemberInfoHistory 로그 남기기
 *
 * ✅ 프론트(ApplyConfirmModal) body:
 * - ROLE_STATUS:
 *   { kind:"ROLE_STATUS", action, targetMemberIds:[], changedBy }
 * - PROFILE_EDIT:
 *   { kind:"PROFILE_EDIT", action, targetMemberIds:[], payload:{ newValue }, changedBy }
 * ====================================================== */
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    if (!body) {
      return NextResponse.json({ ok: false, message: "Invalid JSON" }, { status: 400 });
    }

    const mode = (body.kind ?? body.mode) as "ROLE_STATUS" | "PROFILE_EDIT"; // ✅ kind 우선
    const action = String(body.action ?? "").trim();
    const changedBy = String(body.changedBy ?? "").trim();

    const targetMemberIds = Array.isArray(body.targetMemberIds)
      ? (body.targetMemberIds as string[]).map((v) => String(v ?? "").trim()).filter(Boolean)
      : [];

    const afterValue =
      mode === "PROFILE_EDIT" ? String(body.payload?.newValue ?? "").trim() : "";
    const note = String(body.note ?? "").trim();

    if (!mode) {
      return NextResponse.json({ ok: false, message: "mode(kind)가 없습니다." }, { status: 400 });
    }
    if (!action) {
      return NextResponse.json({ ok: false, message: "action이 없습니다." }, { status: 400 });
    }
    if (!changedBy) {
      return NextResponse.json(
        { ok: false, message: "changedBy(운영진 이름)가 없습니다." },
        { status: 400 }
      );
    }
    if (!Array.isArray(targetMemberIds) || targetMemberIds.length === 0) {
      return NextResponse.json(
        { ok: false, message: "targetMemberIds가 없습니다." },
        { status: 400 }
      );
    }

    // ✅ Members 1번 로드해서 before_value + name 확보
    const { headers: memberHeaders, rows: members } = await readSheetAsRows(MEMBERS_SHEET, "A1:Z");
    const memberMap = new Map<string, MemberRow>();
    for (const m of members) {
      const id = String(m["member_id"] ?? "").trim();
      if (id) memberMap.set(id, m);
    }

    // ✅ 변경자는 활동 중인 운영진만 허용
    const isStaff = members.some(
      (m) =>
        String(m["name"] ?? "").trim() === changedBy &&
        String(m["role"] ?? "").trim() === "운영진" &&
        normalizeBool(m["is_active"] ?? "")
    );
    if (!isStaff) {
      return NextResponse.json(
        { ok: false, message: `'${changedBy}'은(는) 운영진 명단에 없는 이름입니다. 운영진 본인 이름을 정확히 입력해 주세요.` },
        { status: 403 }
      );
    }

    // ✅ 대상이 모두 존재하는지 먼저 확인 (하나라도 없으면 아무것도 반영하지 않음)
    const missingIds = targetMemberIds.filter((id) => !memberMap.has(id));
    if (missingIds.length > 0) {
      return NextResponse.json(
        {
          ok: false,
          message: `다음 회원을 찾을 수 없어 아무것도 반영하지 않았습니다: ${missingIds.join(", ")}\n목록을 새로고침한 뒤 다시 등록해 주세요.`,
        },
        { status: 400 }
      );
    }

    const changedAt = nowKSTString();
    const targetNames = targetMemberIds.map((id) => String(memberMap.get(id)?.["name"] ?? id).trim());

    const failResponse = (r: { message: string; rollbackFailed?: boolean }) =>
      NextResponse.json(
        {
          ok: false,
          rollbackFailed: !!r.rollbackFailed,
          failedNames: targetNames,
          message: r.rollbackFailed
            ? `${r.message}\n대상: ${targetNames.join(", ")}`
            : `${r.message}\n대상(${targetNames.length}명): ${targetNames.join(", ")}\n다시 등록해 주세요.`,
        },
        { status: 500 }
      );

    // ✅ ROLE_STATUS: role 업데이트 + History append (전부 성공했을 때만 남음)
    if (mode === "ROLE_STATUS") {
      if (!isRoleStatusAction(action)) {
        return NextResponse.json(
          { ok: false, message: `지원하지 않는 action: ${action}` },
          { status: 400 }
        );
      }
      const nextRole = ROLE_ACTIONS[action].to;

      // ✅ 현재 등급에서 불가능한 변경이 한 명이라도 있으면 아무것도 반영하지 않음
      const invalid = targetMemberIds
        .map((id) => memberMap.get(id))
        .filter((m) => !canApplyRoleAction(action, String(m?.["role"] ?? "").trim()));
      if (invalid.length > 0) {
        const names = invalid.map((m) => `${m?.["name"]}(${m?.["role"] || "등급 없음"})`).join(", ");
        return NextResponse.json(
          {
            ok: false,
            message: `'${ROLE_ACTIONS[action].label}'을(를) 적용할 수 없는 회원이 있어 아무것도 반영하지 않았습니다.\n${names}\n회원을 다시 선택해 주세요.`,
          },
          { status: 409 }
        );
      }

      const patches: { memberId: string; patch: Record<string, string> }[] = [];
      const historyRows: (string | number)[][] = [];

      for (const memberId of targetMemberIds) {
        const row = memberMap.get(memberId);
        const name = String(row?.["name"] ?? "").trim();
        const beforeRole = String(row?.["role"] ?? "").trim();

        patches.push({ memberId, patch: { role: nextRole, last_updated_at: changedAt } });

        // history_id | member_id | name | action_type | action_detail | before_value | after_value | changed_by | changed_at | note
        historyRows.push([
          makeHistoryId(),
          memberId,
          name,
          "ROLE_STATUS",
          action,
          beforeRole,
          nextRole,
          changedBy,
          changedAt,
          note,
        ]);
      }

      const result = await applyMembersWithHistory(memberHeaders, members, patches, historyRows);
      if (!result.ok) return failResponse(result);
      return NextResponse.json({ ok: true });
    }

    // ✅ PROFILE_EDIT: 특정 필드 업데이트 + History append (전부 성공했을 때만 남음)
    if (mode === "PROFILE_EDIT") {
      if (targetMemberIds.length !== 1) {
        return NextResponse.json(
          { ok: false, message: "개인정보 수정은 1명만 선택할 수 있습니다." },
          { status: 400 }
        );
      }
      if (!afterValue) {
        return NextResponse.json(
          { ok: false, message: "변경값(payload.newValue)이 비어있습니다." },
          { status: 400 }
        );
      }

      const actionToField: Record<string, "phone_number" | "region" | "level" | null> = {
        UPDATE_PHONE: "phone_number",
        UPDATE_REGION: "region",
        UPDATE_LEVEL: "level",
      };

      const field = actionToField[action];
      if (!field) {
        return NextResponse.json(
          { ok: false, message: `지원하지 않는 action: ${action}` },
          { status: 400 }
        );
      }

      const newValue = field === "phone_number" ? normalizePhone(afterValue) : afterValue;
      if (!newValue) {
        return NextResponse.json(
          { ok: false, message: "휴대폰 번호 형식이 올바르지 않습니다. (예: 010-1234-5678)" },
          { status: 400 }
        );
      }

      const memberId = targetMemberIds[0];
      const row = memberMap.get(memberId);
      const name = String(row?.["name"] ?? "").trim();
      const before = String(row?.[field] ?? "").trim();

      const result = await applyMembersWithHistory(
        memberHeaders,
        members,
        [{ memberId, patch: { [field]: newValue, last_updated_at: changedAt } }],
        [[makeHistoryId(), memberId, name, "PROFILE_EDIT", action, before, newValue, changedBy, changedAt, ""]]
      );
      if (!result.ok) return failResponse(result);
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json(
      { ok: false, message: "지원하지 않는 mode(kind)" },
      { status: 400 }
    );
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Unknown error";
    return NextResponse.json(
      { ok: false, message: `처리 중 오류가 발생해 반영하지 못했습니다: ${msg}\n다시 등록해 주세요.` },
      { status: 500 }
    );
  }
}
