// 모듈 등록 목록. 새 모듈은 import 한 줄 + 배열에 한 줄만 추가한다.
import todo from './todo/todo.js';
import schedule from './schedule/schedule.js';
import limiter from './limiter/limiter.js';
import weather from './weather/weather.js';
import pomodoro from './pomodoro/pomodoro.js';
import memo from './memo/memo.js';
import packing from './packing/packing.js';
import tabs from './tabs/tabs.js';
import bookmarks from './bookmarks/bookmarks.js';
import sessions from './sessions/sessions.js';
import readlater from './readlater/readlater.js';
import exchange from './exchange/exchange.js';
import dictionary from './dictionary/dictionary.js';
import downloads from './downloads/downloads.js';
import habits from './habits/habits.js';

// 패널에 그려지는 순서. alwaysVisible: false인 모듈은 평소 숨겨져 있다가
// 대화(intent)나 패널의 🧰 버튼으로 열 때만 나타난다.
export const MODULES = [
  weather, pomodoro, todo, habits, schedule, packing, limiter, memo,
  tabs, bookmarks, sessions, readlater, exchange, dictionary, downloads
];
