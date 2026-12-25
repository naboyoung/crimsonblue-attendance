"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, CheckSquare, Users, MoreHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";

type NavItem = {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
};

const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "홈", icon: Home },
  { href: "/attendance", label: "출석", icon: CheckSquare },
  { href: "/members", label: "회원", icon: Users },
  { href: "/more", label: "더보기", icon: MoreHorizontal },
];

const DURATION_MS = 300;
const MOTION =
  "duration-300 ease-[cubic-bezier(0.33,1,0.68,1)] motion-reduce:transition-none";

const useIsomorphicLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect;

function isActive(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(href + "/");
}

/** 아래로 스크롤하면 true(축소), 위로 올리거나 맨 위면 false */
function useCompactOnScroll(threshold = 8) {
  const [compact, setCompact] = useState(false);

  useEffect(() => {
    let last = window.scrollY;

    const onScroll = () => {
      // iOS 바운스로 범위를 벗어난 값은 잘라낸다
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const y = Math.min(Math.max(window.scrollY, 0), Math.max(max, 0));

      if (y < threshold) setCompact(false);
      else if (Math.abs(y - last) < threshold) return;
      else setCompact(y > last);
      last = y;
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [threshold]);

  return compact;
}

/**
 * 플로팅 하단 메뉴
 * - 선택된 탭만 라벨 표시, 검정 배경(pill)이 선택된 탭으로 미끄러져 이동
 * - 아래로 스크롤하면 축소
 * - z-40: 모달/시트(z-50)가 메뉴를 덮도록 한 단계 아래에 둔다
 */
export default function BottomNav() {
  const pathname = usePathname();
  const compact = useCompactOnScroll();

  const listRef = useRef<HTMLUListElement>(null);
  const pillRef = useRef<HTMLLIElement>(null);
  const prevRef = useRef<{ x: number; w: number } | null>(null);

  // 로그인 전 화면과 크루원 조회 화면에서는 숨긴다
  const hidden = pathname === "/login" || pathname.startsWith("/my");
  const activeIndex = NAV_ITEMS.findIndex((item) => isActive(pathname, item.href));

  // 라벨이 펼쳐지는 동안 탭 폭이 계속 변하므로 목표 위치를 매 프레임 다시 잰다
  useIsomorphicLayoutEffect(() => {
    const list = listRef.current;
    const pill = pillRef.current;
    if (!list || !pill) {
      prevRef.current = null;
      return;
    }

    const from = prevRef.current;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const start = performance.now();
    let frame = 0;

    const tick = (now: number) => {
      const tab = list.querySelector<HTMLElement>('[data-active="true"]');
      if (!tab) {
        pill.style.opacity = "0";
        prevRef.current = null;
        return;
      }

      const t =
        !from || reduced ? 1 : Math.min(Math.max((now - start) / DURATION_MS, 0), 1);
      const eased = 1 - (1 - t) ** 3;
      const x = from ? from.x + (tab.offsetLeft - from.x) * eased : tab.offsetLeft;
      const w = from ? from.w + (tab.offsetWidth - from.w) * eased : tab.offsetWidth;

      pill.style.opacity = "1";
      pill.style.transform = `translateX(${x}px)`;
      pill.style.width = `${w}px`;
      prevRef.current = { x, w };

      if (now - start < DURATION_MS + 50) frame = requestAnimationFrame(tick);
    };

    tick(start);
    return () => cancelAnimationFrame(frame);
  }, [activeIndex, compact, hidden]);

  if (hidden) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(10px+env(safe-area-inset-bottom))] z-40 flex justify-center">
      <nav
        aria-label="하단 메뉴"
        className={cn(
          "pointer-events-auto rounded-full border border-zinc-200 bg-white/95 shadow-[0_8px_24px_rgba(0,0,0,0.12)] backdrop-blur transition-[width,padding]",
          MOTION,
          compact ? "w-[232px] p-[3px]" : "w-[272px] p-[5px]"
        )}
      >
        <ul ref={listRef} className="relative flex items-center justify-between">
          <li
            ref={pillRef}
            data-pill
            aria-hidden
            className="pointer-events-none absolute inset-y-0 left-0 rounded-full bg-zinc-900 opacity-0"
          />

          {NAV_ITEMS.map((item, index) => {
            const active = index === activeIndex;
            const expanded = active && !compact;
            const Icon = item.icon;

            return (
              <li key={item.href} data-active={active} className="z-10">
                <Link
                  href={item.href}
                  aria-label={item.label}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex items-center justify-center rounded-full transition-[height,padding,color] [-webkit-tap-highlight-color:transparent] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900",
                    MOTION,
                    compact ? "h-9 px-4" : "h-11 px-3.5",
                    active ? "text-white" : "text-zinc-500 hover:text-zinc-900"
                  )}
                >
                  <Icon className="h-5 w-5 shrink-0" />
                  <span
                    aria-hidden
                    className={cn(
                      "grid transition-[grid-template-columns,opacity]",
                      MOTION,
                      expanded ? "grid-cols-[1fr] opacity-100" : "grid-cols-[0fr] opacity-0"
                    )}
                  >
                    <span className="min-w-0 overflow-hidden">
                      <span className="block whitespace-nowrap pl-1.5 text-xs font-semibold">
                        {item.label}
                      </span>
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}
