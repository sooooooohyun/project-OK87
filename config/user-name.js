// OK87이 부를 이름: 설정에 넣은 이름 → 없으면 크롬에 로그인한 계정 이름(이메일 @ 앞부분) → 없으면 "사용자님"
// 크롬은 프로필 표시 이름을 확장에 주지 않아서, 계정 이메일의 앞부분을 쓴다 (identity.email 권한).
export async function chromeUserName() {
  try {
    const info = await chrome.identity?.getProfileUserInfo?.({ accountStatus: 'ANY' });
    return info?.email ? info.email.split('@')[0].slice(0, 20) : '';
  } catch { return ''; }
}

export async function userNameOf(settings) {
  const own = String(settings?.userName || '').trim();
  return own || (await chromeUserName()) || '사용자님';
}
