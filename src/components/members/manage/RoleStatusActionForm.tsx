"use client";

import type { PickMemberRole } from "@/components/members/manage/TargetMemberPicker";
import {
  ROLE_ACTIONS,
  commonRoleActions,
  type RoleStatusAction,
} from "@/lib/roleTransitions";

type Props = {
  selectedRoles: PickMemberRole[];

  // 부모가 선택된 action을 관리
  value: RoleStatusAction | null;
  onChange: (next: RoleStatusAction | null) => void;
};

function emptyMessage(roles: PickMemberRole[]) {
  if (roles.length === 0) return "변경할 회원을 먼저 선택해 주세요.";
  if (roles.includes("탈퇴")) return "탈퇴한 회원은 변경할 수 없어요. 선택에서 빼 주세요.";
  return "선택한 회원 모두에게 가능한 작업이 없어요. 같은 등급끼리 나눠서 선택해 주세요.";
}

export function RoleStatusActionForm({ selectedRoles, value, onChange }: Props) {
  const available = commonRoleActions(selectedRoles);

  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-4">
      <div className="text-base font-semibold text-zinc-900">등급 / 상태 변경</div>
      <div className="mt-1 break-keep text-xs text-zinc-500">
        선택한 회원 모두에게 가능한 작업만 표시됩니다.
      </div>

      <div className="mt-4 grid gap-2">
        {available.length === 0 ? (
          <div className="break-keep rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-sm text-zinc-600">
            {emptyMessage(selectedRoles)}
          </div>
        ) : (
          available.map((a) => {
            const active = value === a;
            return (
              <button
                key={a}
                type="button"
                aria-pressed={active}
                onClick={() => onChange(active ? null : a)}
                className={`rounded-xl border px-3 py-3 text-center transition ${
                  active ? "border-zinc-900 bg-zinc-50" : "border-zinc-200 bg-white hover:bg-zinc-50"
                }`}
              >
                <div className="font-semibold text-zinc-900">{ROLE_ACTIONS[a].label}</div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
