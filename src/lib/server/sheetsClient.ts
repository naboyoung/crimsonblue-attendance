import { auth, sheets, type sheets_v4 } from '@googleapis/sheets';

let client: sheets_v4.Sheets | null = null;

/**
 * Google Sheets 클라이언트 (서버 인스턴스당 하나만 만들어 재사용)
 * - 인증 토큰은 JWT 객체 안에 보관되고 만료되면 자동 갱신된다.
 *   요청마다 새로 만들면 매번 토큰을 다시 발급받게 되므로 이 함수를 통해서만 사용할 것.
 */
export function getSheetsClient(): sheets_v4.Sheets {
  if (client) return client;

  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  const privateKey = process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY;

  if (!process.env.GOOGLE_SHEETS_ID) throw new Error('GOOGLE_SHEETS_ID가 없습니다.');
  if (!email) throw new Error('GOOGLE_SERVICE_ACCOUNT_EMAIL이 없습니다.');
  if (!privateKey) throw new Error('GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY가 없습니다.');

  const jwt = new auth.JWT({
    email,
    key: privateKey.replace(/\\n/g, '\n'),
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });

  client = sheets({ version: 'v4', auth: jwt });
  return client;
}
