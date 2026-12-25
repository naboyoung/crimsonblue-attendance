# 크림슨블루 출석·회원 관리

클라이밍 크루 **크림슨블루** 운영진이 출석 체크, 출석 점수 계산, 회원 관리를 휴대폰으로 처리하는 모바일 웹앱(PWA)입니다.
기획·디자인·개발·배포·운영을 1인으로 진행했고, 2026년 1월부터 실제 크루 운영에 쓰이고 있습니다.

| 지표 | 값 |
| --- | --- |
| 실사용자 | 크루 운영진 14명 |
| 관리 대상 | 크루원 100여 명 |
| 운영 기간 | 2026.01 ~ 현재 |
| 누적 출석 기록 | 1,420건 (2026.12 기준) |
| 개발 | 첫 커밋 → 운영 배포 8일, 이후 운영하며 개선 (커밋 65개) |

## 주요 기능

- **출석 등록** — 회차·모임유형·암장·출석자 입력, 회원 이름 자동완성, 등록 전 확인 모달
- **출석 점수 자동 계산** — `(등급, 모임유형, 사전등록, 출석유형)` 조합을 `ScoreRule` 시트에서 조회해 저장 시점에 점수 기록
- **출석 현황** — 회차별 / 회원별 보기, 분기 커트라인(OB는 반기) 대비 현황
- **회원 관리** — 조회·필터, 등급 전환(운영진·정회원·준회원·OB), 휴면(사유 필수)·탈퇴, 신입 등록, 변경 이력(before/after) 기록
- **홈** — 일정 메모 달력(롱프레스 편집), 역할별 회원 현황, 분기 출석 TOP3
- **크루원 자기 조회** — 이름 + 전화번호 뒷자리로 본인 출석 조회, `AdminConfig` 시트로 공개 여부 제어

## 아키텍처

```mermaid
flowchart TD
  A[운영진 모바일 웹] --> M
  B[크루원 자기 조회 /my] --> M
  M[middleware.ts<br/>HMAC 세션 쿠키 검증] --> R[Route Handlers<br/>src/app/api/** · 19개]
  R --> S[Service Layer<br/>attendance · calendarMemo · settingsStore · myAuthLock]
  S --> G[googleSheets.ts<br/>서비스 계정 JWT · read / append / updateRowByKey]
  G --> D[(Google Sheets<br/>탭 8개)]
```

API 라우트 → 서비스 → 시트 접근 레이어를 분리해, 저장소를 바꾸더라도 서비스 코드는 유지되도록 구성했습니다.

### 데이터 (Google Sheets)

| 시트 | 용도 |
| --- | --- |
| `Members` | 회원 마스터 |
| `AttendanceHistory` | 출석 기록 (행 단위 append, 점수 포함) |
| `ScoreRule` | 출석 점수 룩업 테이블 — 운영진이 직접 수정 |
| `AdminConfig` | 기능 ON/OFF — 운영진이 직접 수정 |
| `MemberInfoHistory` | 회원정보 변경 이력 |
| `CalendarMemo` | 일정 메모 (소프트 삭제) |
| `GymList` | 암장 목록 |
| `Settings` | 관리자 비밀번호 해시 등 |
| `MyAuthLock` | 크루원 자기 조회 실패 횟수·잠금 |

### 인증

- **운영진**: 비밀번호 bcrypt 해시를 `Settings` 시트에 저장 → 로그인 시 `issuedAt.nonce.HMAC-SHA256` 토큰을 HttpOnly 쿠키(7일)로 발급 → 미들웨어가 모든 요청에서 서명·만료 검증
- **크루원**: 이름 + 전화번호 뒷자리 확인 후 10분짜리 서명 토큰 발급 (같은 이름으로 3회 틀리면 15분 잠금)

## 기술 선택과 트레이드오프

기준: **개발자가 없어도 운영진이 계속 쓰고 고칠 수 있어야 한다.**

| 선택 | 이유 | 대가 |
| --- | --- | --- |
| Google Sheets를 DB로 | 운영진이 이미 시트로 일함 · 데이터를 직접 확인·수정 가능 · 비용 0 | 트랜잭션·인덱스·동시성 제어 없음 |
| 규칙·설정을 시트로 분리 | 점수 규칙, 기능 ON/OFF를 코드 수정 없이 운영진이 변경 | 시트 컬럼 순서와 코드가 1:1로 묶임 |
| Next.js Route Handlers | 화면과 API를 한 레포로 배포, 서비스 계정 키는 서버에만 | 요청마다 Sheets API 호출 |
| 자체 HMAC 세션 + bcrypt | 운영진 공용 계정 하나라 OAuth는 과함 | 개인별 권한 구분 없음 |

### 알고 있는 한계

- 요청마다 시트 전체를 읽음 → 규모가 커지면 규칙·회원 캐시 필요
- 다건 append에 원자성 없음 → 트랜잭션이 되는 RDB(MySQL 등)로 이전 시 해결
- 출석자를 이름으로 매칭 → 동명이인 대응을 위해 member_id 선택 UI 필요

## AI 개발 워크플로

[`CLAUDE.md`](./CLAUDE.md)에 코드 구조, 시트 스키마, 인증 방식, 기술 부채를 정리해 두고 Claude Code와 함께 개발합니다.
세션이 바뀌어도 같은 맥락에서 작업하며, 코드가 바뀌면 문서도 함께 갱신합니다.

## 로컬 실행

```bash
npm install
npm run dev   # http://localhost:3000
```

`.env.local`에 필요한 환경변수:

```
AUTH_SECRET=                         # 운영진 세션 토큰 HMAC 시크릿
ADMIN_PASSWORD=                      # 최초 1회 부트스트랩용 비밀번호
MY_AUTH_SECRET=                      # 크루원 자기 조회 토큰 시크릿
GOOGLE_SERVICE_ACCOUNT_EMAIL=
GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY=  # 개행은 \n 으로 이스케이프
GOOGLE_SHEETS_ID=
```

## 기술 스택

Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS v4 · Radix UI · Google Sheets API (`@googleapis/sheets`) · bcryptjs · Vercel
