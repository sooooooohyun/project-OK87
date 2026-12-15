# CLAUDE.md

## 프로필 이미지 에셋 (미연결)

`프로젝트ok87들어갈이미지원본\프로필`에서 2026-12-13에 수정된 PNG만 WebP로 변환해 `assets/`에 추가했다. 기존 파일을 덮어쓰지 않도록 새 이름을 사용했으며, 아직 `config/images.js` 등 코드에는 연결하지 않았다.

### 파일명 규칙

- 영문 소문자와 밑줄로 역할을 나타내고 `.webp`로 끝낸다.
- `body_*`: 몸·팔 포즈 또는 외형, `face_*`: 표정, `prop_*`: 표정 효과나 머리 장식 레이어.
- `_noarms`는 팔이 없는 얼굴 레이어, 숫자 접미사는 움직임 프레임 순서, `_v2`와 `_alt`는 기존 에셋과 구분하는 대체안이다.

### 추가한 파일과 용도

| 원본 PNG | `assets/` 파일 | 용도 |
|---|---|---|
| `디폴트-팔관련/(팔x)표정(기본).png` | `face_normal_noarms.webp` | 팔 레이어를 포함하지 않은 기본 표정 |
| `디폴트-팔관련/(팔x)표정(기본)_눈감는중.png` | `face_blink_noarms.webp` | 팔 레이어 없는 눈 감는 중 표정 |
| `디폴트-팔관련/(팔x)표정(기본)_눈왼쪽.png` | `face_normal_left_noarms.webp` | 팔 레이어 없이 눈동자가 왼쪽을 보는 기본 표정 |
| `디폴트-팔관련/(팔x)표정(기본)_눈왼쪽(눈감는중).png` | `face_blink_left_noarms.webp` | 팔 레이어 없이 왼쪽을 보며 눈 감는 표정 |
| `디폴트-팔관련/(팔x)표정(기본)_쓰다듬받는중.png` | `face_petted_noarms.webp` | 팔 레이어 없는 쓰다듬받는 표정 |
| `디폴트-팔관련/눈다감음.png` | `face_closed_alt.webp` | 눈을 완전히 감은 기본 표정의 대체안 |
| `디폴트-팔관련/땋은머리 움직임 1(팔내리는중일때,왼쪽).png` | `prop_braid_motion_1.webp` | 팔을 내리는 중 왼쪽 방향의 땋은 머리 움직임 첫 프레임 |
| `디폴트-팔관련/땋은머리 움직임 2(몰라 아무튼움직임있을때_오른쪽).png` | `prop_braid_motion_2.webp` | 움직임이 있을 때 오른쪽 방향의 땋은 머리 프레임 |
| `디폴트-팔관련/팔내리는중.png` | `body_arms_lowering.webp` | 팔을 내리는 동작 포즈 |
| `디폴트-팔관련/팔다내림.png` | `body_arms_down.webp` | 양팔을 내린 포즈 |
| `디폴트들/바디디폴트.png` | `body_default_v2.webp` | 기본 몸 이미지의 새 버전 |
| `디폴트들/바디디폴트_땋은머리.png` | `body_default_braided.webp` | 땋은 머리가 포함된 기본 몸 이미지 |
| `디폴트들/표정(기본)_쓰다듬받는중.png` | `face_petted.webp` | 기본 쓰다듬받는 표정 |
| `표정요소/땀(당황).png` | `prop_sweat.webp` | 당황 표정에 더하는 땀 효과 |
| `표정요소/홍조(호감도 일정이상).png` | `prop_blush.webp` | 호감도가 일정 이상일 때 더하는 홍조 효과 |

## 시메지 걷기 및 목걸이 에셋 (2026-12-15)

새로 추가된 시메지 걷기 PNG와 프로필 목걸이 PNG를 화질 85의 투명 WebP로 변환했다. 현재는 [config/images.js](./config/images.js)에 연결하지 않았으며, 기존 프레임도 덮어쓰지 않았다.

### 걷기 에셋

| 원본 PNG | `assets/` 파일 | 용도 |
|---|---|---|
| `시메지/걷기_왼다리쪽으로 나아가는중(보는기준)_last(눈뜸).png` | `walk_back_last_open.webp` | 다리가 뒤로 가는 걷기 동작의 마지막 단계, 눈 뜨는 프레임 |
| `시메지/걷기_왼다리쪽으로 나아가는중(보는기준)_last(눈감음).png` | `walk_back_last_closed.webp` | 다리가 뒤로 가는 걷기 동작의 마지막 단계, 눈 감는 프레임 |
| `시메지/걷기_왼다리쪽으로 나아가는중(보는기준)_중간(눈뜸).png` | `walk_back_mid_open.webp` | 다리가 뒤로 가는 걷기 동작의 중간 단계, 눈 뜨는 프레임 |
| `시메지/걷기_왼다리쪽으로 나아가는중(보는기준)_중간(눈감음).png` | `walk_back_mid_closed.webp` | 다리가 뒤로 가는 걷기 동작의 중간 단계, 눈 감는 프레임 |
| `시메지/걷기(완전중간)(눈뜸)png.png` | `walk_center_open.webp` | 차렷 자세에 가까운 완전 중간 동작, 눈 뜨는 프레임 |
| `시메지/걷기(완전중간)(눈감음).png` | `walk_center_closed.webp` | 차렷 자세에 가까운 완전 중간 동작, 눈 감는 프레임 |

이 중 다리가 뒤로 가는 걷기 동작은 기존 `walk.1.webp`·`walk.2.webp`·`walkmid.1.webp`·`walkmid.2.webp`와 다른 대체 애니메이션 방향이다. 완전중간 프레임은 정면 또는 반대 다리 전환을 자연스럽게 하는 차렷형 대체 프레임이다.

### 목걸이 에셋

| 원본 PNG | `assets/` 파일 | 용도 |
|---|---|---|
| `프로필/목걸이카드/팔내리는중상태목걸이카드.png` | `prop_necklace_arms_lowering.webp` | 팔을 내리는 동작 위에 겹치는 목걸이 레이어 |
| `프로필/목걸이카드/팔다내린상태목걸이카드.png` | `prop_necklace_arms_down.webp` | 팔을 완전히 내린 동작 위에 겹치는 목걸이 레이어 |
| `프로필/목걸이카드/팔올린상태목걸이카드.png` | `prop_necklace_arms_up.webp` | 팔을 올린 동작 위에 겹치는 목걸이 레이어 |
| `프로필/목걸이카드/공부중 목걸이카드.png` | `prop_necklace_study.webp` | 공부 중 팔 자세 위에 겹치는 목걸이 레이어 |

목걸이는 별도 소품 레이어로 두며, 팔 포즈와 표정 레이어를 덮어쓰지 않는다. 현재는 어느 팔 동작에 매핑할지 결정하지 않았으므로 `config/images.js`의 `PORTRAIT.prop`에는 아직 연결하지 않았다.

### 공부 중 팔 에셋

| 원본 PNG | `assets/` 파일 | 용도 |
|---|---|---|
| `프로필/공부/공부중(팔없는거에붙이는팔).png` | `prop_study_arms.webp` | 팔이 없는 기본 프로필 이미지 위에 붙이는 공부 중 팔 레이어 |

이 팔은 별도 레이어이므로 기본 몸이나 표정 이미지를 덮어쓰지 않는다. 공부 중 자세를 만들 때 팔 없는 표정·몸 레이어와 함께 조합해야 한다. 현재는 `config/images.js`에 연결하지 않았다.

## 학습 로그 반영 (2026-12-14)

학습 로그 `ok87-learning-log-20261214.jsonl`의 두 명령을 로컬 규칙으로 처리하도록 수정했다.

- `background/local-intents.js`
  - 경로: `C:\Users\64230\OneDrive\Desktop\project OK87\Ok87-test\background\local-intents.js`
  - 위치: `2170~2176행`
  - 추가 내용:
    - “휴식 권유”, “휴식 알림”, “스트레칭 권유”가 포함된 문장에서 끄기·켜기 의도를 인식한다.
    - “물마시기”, “수분 보충 알림·권유”가 포함된 문장에서 끄기·켜기 의도를 인식한다.
    - 인식한 동작을 `set:trigger:rest:on/off` 또는 `set:trigger:water:on/off`로 전달한다.

- `background/device-actions.js`
  - 경로: `C:\Users\64230\OneDrive\Desktop\project OK87\Ok87-test\background\device-actions.js`
  - 위치: `107~119행`
  - 추가 내용:
    - `set:trigger` 동작을 처리한다.
    - 휴식 권유를 끄면 `triggers.rest.on`과 `notify.rest`를 `false`로 저장한다.
    - 물 마시기 알림을 끄면 `triggers.water.on`과 `notify.water`를 `false`로 저장한다.
    - 켜기 동작은 해당 설정을 `true`로 저장한다.

- `background/intent-model/intent-model.js`
  - 경로: `C:\Users\64230\OneDrive\Desktop\project OK87\Ok87-test\background\intent-model\intent-model.js`
  - 위치: `101행`
  - 추가 내용:
    - `set:trigger` 동작을 화면 설정 의도(`display`)로 분류한다.
