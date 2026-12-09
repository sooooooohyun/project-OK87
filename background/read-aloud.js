// 페이지 읽어 주기: 크롬 내장 음성(chrome.tts)으로 소리를 내고, 페이지 쪽(content/readaloud.js)이 문장·막대를 맡는다.
// 콘텐츠 스크립트는 필요할 때만 넣는다 (평소 페이지 무게 0).

// 지금 탭(또는 주어진 탭)에서 읽기 시작 / 멈춤. cmd: 'start' | 'toggle' | 'stop'
export async function readAloud(cmd = 'start', tab = null) {
  if (!tab) [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (cmd === 'stop' && chrome.tts && (!tab?.id || !/^https?:|^file:/.test(tab.url || ''))) { chrome.tts.stop(); return { ok: true, reply: '읽기를 멈췄어요.' }; }
  if (!tab?.id || !/^https?:|^file:/.test(tab.url || '')) return { ok: false, reply: '여기서는 읽어 줄 수 없어요. 일반 웹페이지에서 해 주세요.' };
  if (!chrome.tts) return { ok: false, reply: '이 크롬에서는 읽어 주기를 쓸 수 없어요.' };
  try {
    const [r] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => Boolean(window.__ok87ra) });
    if (!r?.result) {
      if (cmd === 'stop') { chrome.tts.stop(); return { ok: true, reply: '읽기를 멈췄어요.' }; }
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content/readaloud.js'] });
    }
    return (await chrome.tabs.sendMessage(tab.id, { type: 'RA_CMD', cmd })) || { ok: false, reply: '읽기를 시작하지 못했어요.' };
  } catch (err) {
    console.warn('[Ok87] 읽어 주기 실패:', err);
    return { ok: false, reply: '이 페이지에서는 읽어 줄 수 없어요. 새로고침(F5) 후 다시 해 주세요.' };
  }
}

// 페이지 쪽에서 오는 TTS_* 메시지
export async function ttsMessage(msg, sender) {
  if (!chrome.tts) return { ok: false, reply: '이 크롬에서는 읽어 주기를 쓸 수 없어요.' };
  switch (msg.type) {
    case 'TTS_SPEAK': {
      const tabId = sender.tab?.id;
      const seq = msg.seq;
      const opts = {
        rate: Math.min(2, Math.max(0.5, Number(msg.rate) || 1)),
        lang: String(msg.lang || 'ko-KR').slice(0, 12),
        enqueue: false,
        onEvent: (e) => {
          if (tabId == null) return;
          const ev = e.type === 'end' ? 'end' : e.type === 'error' ? 'error' : '';
          if (ev) chrome.tabs.sendMessage(tabId, { type: 'RA_EVENT', seq, ev }).catch(() => {});
        }
      };
      if (msg.voiceName) opts.voiceName = String(msg.voiceName).slice(0, 120);
      try {
        chrome.tts.speak(String(msg.text || '').slice(0, 400), opts);
        return { ok: true };
      } catch (err) {
        return { ok: false, reply: '읽기를 시작하지 못했어요.' };
      }
    }
    case 'TTS_CTRL':
      if (msg.op === 'stop') chrome.tts.stop();
      return { ok: true };
    case 'TTS_STATE':
      return { ok: true, speaking: await chrome.tts.isSpeaking() };
    case 'TTS_VOICES': {
      const voices = await chrome.tts.getVoices();
      return { ok: true, voices: voices.map((v) => ({ voiceName: v.voiceName, lang: v.lang, remote: Boolean(v.remote) })) };
    }
  }
  return { ok: false };
}
