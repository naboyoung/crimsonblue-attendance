"use client";

import { useMemo, useState } from "react";
import { ROLE_ACTIONS, isRoleStatusAction, type RoleStatusAction } from "@/lib/roleTransitions";

export type ConfirmTarget = {
  member_id: string;
  name: string;
  role: string;
};

type Mode = "ROLE_STATUS" | "PROFILE_EDIT";

type ProfileEditAction = "UPDATE_PHONE" | "UPDATE_REGION" | "UPDATE_LEVEL";

export type ApplyConfirmModalProps = {
  onClose: () => void;

  mode: Mode;
  targets: ConfirmTarget[];

  actionLabel: string;
  action: RoleStatusAction | ProfileEditAction | null;

  beforeValue?: string;
  afterValue?: string;

  onApplied?: () => void;
  /** 그사이 회원 등급이 바뀌어 거절됐을 때 (목록 새로고침용) */
  onOutdated?: () => void;
};

export function ApplyConfirmModal(props: ApplyConfirmModalProps) {
  const {
    onClose,
    mode,
    targets,
    actionLabel,
    action,
    beforeValue,
    afterValue,
    onApplied,
    onOutdated,
  } = props;

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [changedBy, setChangedBy] = useState("");
  const [dormantReason, setDormantReason] = useState("");

  const firstName = targets[0]?.name ?? "";
  const nextRole =
    mode === "ROLE_STATUS" && action && isRoleStatusAction(action)
      ? ROLE_ACTIONS[action].to
      : null;

  const canConfirm = useMemo(() => {
    if (submitting) return false;
    if (!changedBy.trim()) return false;
    if (targets.length === 0) return false;

    if (mode === "PROFILE_EDIT") {
      return targets.length === 1 && !!afterValue?.trim();
    }
    if (action === "SET_DORMANT" && !dormantReason.trim()) return false;
    return true;
  }, [
    submitting,
    changedBy,
    targets.length,
    mode,
    afterValue,
    action,
    dormantReason,
  ]);

  const onConfirm = async () => {
    try {
      setSubmitting(true);
      setErrorMsg(null);

      const memberIds = targets.map((t) => t.member_id);

      const body =
        mode === "ROLE_STATUS"
          ? {
              kind: "ROLE_STATUS",
              action,
              targetMemberIds: memberIds,
              changedBy: changedBy.trim(),
              note: action === "SET_DORMANT" ? dormantReason.trim() : "",
            }
          : {
              kind: "PROFILE_EDIT",
              action,
              targetMemberIds: memberIds,
              payload: { newValue: afterValue?.trim() },
              changedBy: changedBy.trim(),
            };

      const res = await fetch("/api/members/update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      const data = await res.json().catch(() => ({}));

      if (res.status === 409) {
        window.alert(data?.message ?? "회원 등급이 그사이 바뀌었습니다. 다시 선택해 주세요.");
        onOutdated?.();
        onClose();
        return;
      }

      if (!res.ok || !data?.ok) {
        throw new Error(data?.message ?? `요청 처리 실패 (${res.status})\n다시 등록해 주세요.`);
      }

      onApplied?.();
      onClose();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "알 수 없는 오류가 발생했습니다.";
      setErrorMsg(msg);
      // ✅ 실패 시 알림창으로 즉시 안내 (아무것도 반영되지 않았으니 다시 등록하도록)
      window.alert(`반영되지 않았습니다.\n\n${msg}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end bg-black/40">
      <div className="w-full rounded-t-2xl bg-white p-5 pb-[calc(20px+env(safe-area-inset-bottom))]">
        {/* Header */}
        <div className="text-lg font-bold text-zinc-900">
          {mode === "PROFILE_EDIT" ? "회원정보 수정" : "등급 / 상태 변경"}
        </div>

        <div className="mt-1 text-sm text-zinc-600">
          상세 작업:{" "}
          <span className="font-medium text-zinc-900">{actionLabel}</span>
        </div>

        {/* Targets */}
        <div className="mt-4">
          <div className="text-xs text-zinc-500">
            대상 회원{mode === "ROLE_STATUS" && ` ${targets.length}명`}
          </div>
          {nextRole ? (
            <ul className="mt-1 max-h-48 divide-y divide-zinc-100 overflow-y-auto rounded-xl border border-zinc-200 px-3">
              {targets.map((t) => (
                <li
                  key={t.member_id}
                  className="flex items-center justify-between gap-3 py-2 text-sm"
                >
                  <span className="min-w-0 truncate font-medium text-zinc-900">{t.name}</span>
                  <span className="shrink-0 text-zinc-500">
                    {t.role} → <span className="font-semibold text-zinc-900">{nextRole}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="mt-1 text-sm text-zinc-900">{firstName}</div>
          )}
        </div>

        {/* Before / After */}
        {mode === "PROFILE_EDIT" && (
          <div className="mt-4 rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-sm">
            <div className="text-zinc-500">이전 값</div>
            <div className="font-medium text-zinc-900">
              {beforeValue || "-"}
            </div>

            <div className="mt-2 text-zinc-500">변경 값</div>
            <div className="font-medium text-zinc-900">{afterValue}</div>
          </div>
        )}

        {/* 휴면 사유 입력 */}
        {action === "SET_DORMANT" && (
          <div className="mt-5">
            <div className="text-xs text-zinc-500">
              휴면 사유 <span className="text-red-400">*</span>
            </div>
            <input
              value={dormantReason}
              onChange={(e) => setDormantReason(e.target.value)}
              placeholder="사유를 입력해주세요"
              className="mt-1 w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-zinc-300"
            />
          </div>
        )}

        {/* ✅ 운영진 이름 입력 (버튼 위) */}
        <div className="mt-5">
          <div className="text-xs text-zinc-500">
            운영진 이름 <span className="text-red-400">*</span>
          </div>
          <input
            value={changedBy}
            onChange={(e) => setChangedBy(e.target.value)}
            placeholder="운영진 이름을 정확히 입력해주세요"
            className="mt-1 w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-zinc-300"
          />
          <div className="mt-1 text-[11px] text-zinc-400">
            * 운영진 본인 확인을 위해 이름 입력이 필요합니다.
          </div>
        </div>

        {errorMsg && (
          <div className="mt-3 whitespace-pre-line rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {errorMsg}
          </div>
        )}

        {/* Actions */}
        <div className="mt-6 grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-xl border border-zinc-200 py-3 text-sm"
          >
            취소
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={!canConfirm}
            className="rounded-xl bg-zinc-900 py-3 text-sm font-semibold text-white disabled:bg-zinc-300"
          >
            {submitting ? "처리 중..." : "확인"}
          </button>
        </div>
      </div>
    </div>
  );
}
