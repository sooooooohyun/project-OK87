// 나중에 읽기 저장소 (패널과 서비스 워커의 우클릭 메뉴가 같이 씀)
export async function addReadLater(url, title) {
  if (!/^https?:/.test(url || '')) return false;
  const { readLater = [] } = await chrome.storage.local.get('readLater');
  if (readLater.some((x) => x.url === url)) return true;
  readLater.unshift({ id: crypto.randomUUID(), url, title: String(title || url).slice(0, 200), createdAt: Date.now() });
  await chrome.storage.local.set({ readLater: readLater.slice(0, 200) });
  return true;
}

