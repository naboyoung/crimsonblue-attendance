/**
 * 회원 등급/상태 변경 규칙 (화면과 서버가 함께 사용)
 * 규칙을 바꿀 때는 여기만 수정하면 된다.
 *
 * - 정회원 → 준회원은 운영 정책상 없는 변경이다. (준회원 → 정회원만 가능)
 * - 탈퇴한 회원은 변경할 수 없다.
 */
export type MemberRole = "운영진" | "정회원" | "준회원" | "OB" | "휴면" | "탈퇴";

export const ROLE_ACTIONS = {
  PROMOTE_TO_STAFF: { label: "운영진 등록", from: ["정회원", "OB"], to: "운영진" },
  DEMOTE_FROM_STAFF: { label: "운영진 해제", from: ["운영진"], to: "정회원" },
  UNSET_ASSOCIATE_TO_REGULAR: { label: "준회원 해제", from: ["준회원"], to: "정회원" },
  SET_OB: { label: "OB 전환", from: ["정회원"], to: "OB" },
  UNSET_OB_TO_REGULAR: { label: "OB 해제(정회원 전환)", from: ["OB"], to: "정회원" },
  UNSET_DORMANT_TO_REGULAR: { label: "휴면 해제", from: ["휴면"], to: "정회원" },
  SET_DORMANT: {
    label: "휴면 처리",
    from: ["운영진", "정회원", "준회원", "OB"],
    to: "휴면",
  },
  SET_WITHDRAWN: {
    label: "탈퇴 처리",
    from: ["운영진", "정회원", "준회원", "OB", "휴면"],
    to: "탈퇴",
  },
} as const satisfies Record<
  string,
  { label: string; from: readonly MemberRole[]; to: MemberRole }
>;

export type RoleStatusAction = keyof typeof ROLE_ACTIONS;

export function isRoleStatusAction(action: string): action is RoleStatusAction {
  return Object.hasOwn(ROLE_ACTIONS, action);
}

export function canApplyRoleAction(action: RoleStatusAction, role: string): boolean {
  return (ROLE_ACTIONS[action].from as readonly string[]).includes(role);
}

/** 선택한 회원 "모두"에게 가능한 작업만 반환 */
export function commonRoleActions(roles: readonly string[]): RoleStatusAction[] {
  if (roles.length === 0) return [];
  return (Object.keys(ROLE_ACTIONS) as RoleStatusAction[]).filter((action) =>
    roles.every((role) => canApplyRoleAction(action, role))
  );
}
