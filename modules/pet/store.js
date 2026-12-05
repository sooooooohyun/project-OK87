// 캐릭터 호감도·배고픔·간식 (서비스 워커가 저장하고, 패널·시메지는 읽기만 한다)
// 저장: 'pet' = { affection, snacks, lastFedAt, petDate, petCount, rewarded: [키], hungryAlertAt }
// 숫자 계산은 전부 코드가 한다 (AI 안 씀).
import {
  PET_HUNGRY_HOURS, PET_START_SNACKS, PET_MAX_SNACKS, PET_DAILY_PET_MAX,
  AFFECTION, AFFECTION_LEVELS
} from '../../config/defaults.js';
import { todayStr } from '../date-utils.js';

const REWARDED_MAX = 400;

export async function loadPet() {
  const { pet } = await chrome.storage.local.get('pet');
  return {
    affection: 0, snacks: PET_START_SNACKS, lastFedAt: Date.now(),
    petDate: '', petCount: 0, rewarded: [], hungryAlertAt: 0,
    ...(pet || {})
  };
}

async function savePet(pet) {
  await chrome.storage.local.set({ pet });
}

// 처음 설치했을 때 한 번 저장해 둔다 (그래야 시간이 지나면 배고파진다)
export async function ensurePet() {
  const { pet } = await chrome.storage.local.get('pet');
  if (!pet) await savePet(await loadPet());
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
export async function reward(kind, key) {
  const pet = await loadPet();
  if (pet.rewarded.includes(key)) return null;
  pet.rewarded = [...pet.rewarded, key].slice(-REWARDED_MAX);
  pet.snacks = Math.min(PET_MAX_SNACKS, pet.snacks + 1);
  const levelUp = addAffection(pet, AFFECTION[kind] || 1);
  await savePet(pet);
  return { levelUp };
}

// 쓰다듬기: 하루 PET_DAILY_PET_MAX번까지만 호감도가 오른다
export async function petOnce() {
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

// 밥 주기. 돌려줌: { result: 'fed' | 'full' | 'noSnack', levelUp }
export async function feed() {
  const pet = await loadPet();
  if (hungerOf(pet) < 20) return { result: 'full' };
  if (pet.snacks < 1) return { result: 'noSnack' };
  pet.snacks -= 1;
  pet.lastFedAt = Date.now();
  pet.hungryAlertAt = 0;
  const levelUp = addAffection(pet, AFFECTION.feed);
  await savePet(pet);
  return { result: 'fed', levelUp };
}

// 배고프다고 말할 때인지 (한 번 말하면 4시간 동안 다시 안 함)
export async function shouldAlertHungry(threshold) {
  const pet = await loadPet();
  if (hungerOf(pet) < threshold) return false;
  if (Date.now() - (pet.hungryAlertAt || 0) < 4 * 3600000) return false;
  pet.hungryAlertAt = Date.now();
  await savePet(pet);
  return true;
}
