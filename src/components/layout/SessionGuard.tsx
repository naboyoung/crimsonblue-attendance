"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

function isPublicPath(pathname: string) {
  return (
    pathname === "/login" || pathname === "/my" || pathname.startsWith("/my/")
  );
}

/**
 * 열려 있던 화면의 세션이 끝났으면 로그인으로 보낸다.
 * 미들웨어는 서버 요청만 검사하므로, 브라우저에 캐시된 화면으로 이동하거나
 * 앱을 다시 열 때는 여기서 세션을 확인한다. (데이터 보호는 미들웨어가 담당)
 */
export default function SessionGuard() {
  const pathname = usePathname();

  useEffect(() => {
    if (isPublicPath(pathname)) return;

    let cancelled = false;

    const check = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const res = await fetch("/api/auth/me", { cache: "no-store" });
        if (cancelled || res.status !== 401) return;
        const next = window.location.pathname + window.location.search;
        // 전체 새로고침으로 이동해 캐시된 화면까지 비운다
        window.location.replace(`/login?next=${encodeURIComponent(next)}`);
      } catch {
        // 네트워크 오류는 로그아웃으로 취급하지 않는다
      }
    };

    void check();
    document.addEventListener("visibilitychange", check);
    window.addEventListener("pageshow", check);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("pageshow", check);
    };
  }, [pathname]);

  return null;
}
