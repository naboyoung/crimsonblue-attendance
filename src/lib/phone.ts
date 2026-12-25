/**
 * 휴대폰 번호를 "010-1234-5678" 형태로 정리한다. 올바른 번호가 아니면 null.
 * 하이픈·공백은 있어도 없어도 된다. (화면과 서버가 함께 사용)
 */
export function normalizePhone(input: string): string | null {
  const raw = input.trim();
  if (!/^[\d\s.-]+$/.test(raw)) return null;
  const digits = raw.replace(/\D/g, "");
  const match = /^(010)(\d{4})(\d{4})$/.exec(digits) ?? /^(01[16789])(\d{3,4})(\d{4})$/.exec(digits);
  return match ? `${match[1]}-${match[2]}-${match[3]}` : null;
}
