// 캐릭터 호감도·배고픔·간식 (서비스 워커가 저장하고, 패널·시메지는 읽기만 한다)
// 저장: 'pet' = { affection, coins, lastFedAt, petDate, petCount, rewarded: [키], hungryAlertAt }
//       'snackDrops' = [{ id, x, y, at, emoji }]  화면에 던져 놓은 간식 (x, y는 화면 너비·높이 비율 0~1)
// 밥 주기: 모은 돈(coins)으로 간식을 사서 화면에 놓으면, 시메지가 배고플 때 알아서 먹으러 간다.
// 호감도·배고픔·돈은 사용자에게 숫자로 보여 주지 않는다 (표정·대사로만).
// 숫자 계산은 전부 코드가 한다 (AI 안 씀).
import {
  PET_HUNGRY_HOURS, PET_EAT_HUNGER, PET_START_COINS, PET_MAX_COINS, COIN, SNACK_PRICE,
  SNACK_MAX_ON_SCREEN, SNACK_EMOJIS, PET_DAILY_PET_MAX, AFFECTION, AFFECTION_LEVELS
} from '../../config/defaults.js';
import { todayStr } from '../date-utils.js';

const REWARDED_MAX = 400;

export async function loadPet() {
  const { pet } = await chrome.storage.local.get('pet');
  const p = {
    affection: 0, coins: PET_START_COINS, lastFedAt: Date.now(),
    petDate: '', petCount: 0, rewarded: [], hungryAlertAt: 0,
    ...(pet || {})
  };
  // 예전 방식(간식 개수)에서 넘어오면 간식 개수만큼 돈으로 바꿔 준다
  if (pet && pet.coins === undefined && typeof pet.snacks === 'number') p.coins = pet.snacks * SNACK_PRICE;
  delete p.snacks;
  return p;
}

// 저장 값을 읽고-고치고-쓰는 함수는 겹치지 않게 한 줄로 세운다
let chain = Promise.resolve();
function queued(fn) {
  const next = chain.then(fn);
  chain = next.catch(() => {});
  return next;
}

async function savePet(pet) {
  await chrome.storage.local.set({ pet });
}

// 처음 설치했을 때 한 번 저장해 둔다 (그래야 시간이 지나면 배고파진다)
export async function ensurePet() {
  const { pet } = await chrome.storage.local.get('pet');
  if (!pet || pet.coins === undefined) await savePet(await loadPet());
}

// 배고픔 0~100 (밥 먹은 지 오래될수록 오른다)
export function hungerOf(pet, now = Date.now()) {
  const h = ((now - (pet.lastFedAt || now)) / (PET_HUNGRY_HOURS * 3600000)) * 100;
  return Math.max(0, Math.min(100, Math.round(h)));
}

// 호감도 단계: { index, name, next } (next: 다음 단계까지 필요한 호감도, 마지막이면 null)
export function levelOf(affection) {
  let index = 0;
  AFFECTION_LEVELS.forEach((l, i) => { if (affection >= l.min) index = i; });
  const nextLevel = AFFECTION_LEVELS[index + 1];
  return { index, name: AFFECTION_LEVELS[index].name, next: nextLevel ? nextLevel.min - affection : null };
}

function addAffection(pet, n) {
  const before = levelOf(pet.affection).index;
  pet.affection = Math.max(0, (pet.affection || 0) + n);
  const after = levelOf(pet.affection);
  return after.index > before ? after.name : null; // 단계가 오르면 새 단계 이름
}

// 할 일 완료·습관 체크 보상. 같은 키는 한 번만 (껐다 켰다 해도 다시 안 줌)
// kind: 'todo' | 'habit'. 돌려줌: { levelUp } 또는 null(이미 받음)
export function reward(kind, key) { return queued(() => rewardNow(kind, key)); }
async function rewardNow(kind, key) {
  const pet = await loadPet();
  if (pet.rewarded.includes(key)) return null;
  pet.rewarded = [...pet.rewarded, key].slice(-REWARDED_MAX);
  pet.coins = Math.min(PET_MAX_COINS, pet.coins + (COIN[kind] || 1));
  const levelUp = addAffection(pet, AFFECTION[kind] || 1);
  await savePet(pet);
  return { levelUp };
}

// 쓰다듬기: 하루 PET_DAILY_PET_MAX번까지만 호감도가 오른다
export function petOnce() { return queued(petOnceNow); }
async function petOnceNow() {
  const pet = await loadPet();
  const today = todayStr();
  if (pet.petDate !== today) { pet.petDate = today; pet.petCount = 0; }
  let levelUp = null;
  if (pet.petCount < PET_DAILY_PET_MAX) {
    pet.petCount += 1;
    levelUp = addAffection(pet, AFFECTION.pet);
  }
  await savePet(pet);
  return { level: levelOf(pet.affection), levelUp };
}

// ---- 간식 던져 놓기 ----
export async function loadDrops() {
  const { snackDrops } = await chrome.storage.local.get('snackDrops');
  return Array.isArray(snackDrops) ? snackDrops : [];
}

// 간식을 사서 화면 (x, y) 비율 위치에 놓는다. x를 안 주면 아무 데나.
// 돌려줌: { result: 'dropped' | 'poor' | 'tooMany', hungry }
export function dropSnack(x, y) { return queued(() => dropSnackNow(x, y)); }
async function dropSnackNow(x, y) {
  const pet = await loadPet();
  const drops = await loadDrops();
  const hungry = hungerOf(pet) >= PET_EAT_HUNGER;
  if (drops.length >= SNACK_MAX_ON_SCREEN) return { result: 'tooMany', hungry };
  if (pet.coins < SNACK_PRICE) return { result: 'poor', hungry };
  pet.coins -= SNACK_PRICE;
  const clamp = (v, d) => (typeof v === 'number' && v >= 0 && v <= 1 ? v : d);
  drops.push({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    x: clamp(x, 0.1 + Math.random() * 0.8),
    y: clamp(y, 0.3),
    at: Date.now(),
    emoji: SNACK_EMOJIS[Math.floor(Math.random() * SNACK_EMOJIS.length)]
  });
  await chrome.storage.local.set({ pet, snackDrops: drops });
  return { result: 'dropped', hungry };
}

// 시메지가 간식에 닿았을 때. 배고플 때만 먹는다 (배부르면 그대로 둠).
// 돌려줌: { result: 'ate' | 'full' | 'gone', levelUp }
export function eatSnack(id) { return queued(() => eatSnackNow(id)); }
async function eatSnackNow(id) {
  const pet = await loadPet();
  const drops = await loadDrops();
  if (!drops.some((d) => d.id === id)) return { result: 'gone' };
  if (hungerOf(pet) < PET_EAT_HUNGER) return { result: 'full' };
  pet.lastFedAt = Date.now();
  pet.hungryAlertAt = 0;
  const levelUp = addAffection(pet, AFFECTION.feed);
  await chrome.storage.local.set({ pet, snackDrops: drops.filter((d) => d.id !== id) });
  return { result: 'ate', levelUp };
}

// 배고프다고 말할 때인지 (한 번 말하면 4시간 동안 다시 안 함)
// 이미 화면에 간식이 놓여 있으면 조르지 않는다 (먹으러 가면 되니까)
export function shouldAlertHungry(threshold) { return queued(() => shouldAlertNow(threshold)); }
async function shouldAlertNow(threshold) {
  const pet = await loadPet();
  if (hungerOf(pet) < threshold) return false;
  if ((await loadDrops()).length) return false;
  if (Date.now() - (pet.hungryAlertAt || 0) < 4 * 3600000) return false;
  pet.hungryAlertAt = Date.now();
  await savePet(pet);
  return true;
}
