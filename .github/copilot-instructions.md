# Copilot 지침

이 저장소의 공통 에이전트 지침은 최상위의 [AGENTS.md](../AGENTS.md)에 있고, 기획 원본은 [prd.md](../../docs/prd.md)다.
작업 전에 두 파일을 읽고 따른다. 내용이 다르면 ../../docs/prd.md가 우선한다. 이 파일은 그중 가장 중요한 규칙만 요약한다.

## 핵심 규칙

- Project Ok87: AI 개인 비서 Chrome 확장 프로그램(Manifest V3, Chrome 전용, 압축해제 로드로 설치).
- **JavaScript, HTML, CSS, manifest.json만** 사용한다. 빌드 도구, 프레임워크, npm 패키지, 서버 코드, TypeScript 금지.
- 백그라운드는 서비스 워커(`"type": "module"`). `setInterval`에 의존하지 말고 `chrome.alarms` + 저장된 타임스탬프를 쓴다.
- 모든 데이터는 `chrome.storage.local`에 저장한다. `storage.sync` 금지.
- Gemini와 외부 API 호출은 **서비스 워커에서만** 한다. 콘텐츠 스크립트에 API 키를 노출하지 않는다.
- 확장 프로그램 ID를 하드코딩하지 않는다(`chrome.runtime.getURL()` 사용).
- 사용하지 않는 권한은 manifest에 선언하지 않는다. 최신 API(`sidePanel` 등)는 존재 여부를 확인하고 폴백한다.
- 사용자 데이터를 바꾸는 동작은 **AI 제안 → 코드 검증 → 사용자 확인 → 실행** 순서다.
- 시간 계산과 가격·환율 같은 수치는 코드나 API 값만 쓴다. AI가 숫자를 만들지 않는다.
- 외부 API 실패나 키가 없을 때도 죽지 않고 캐시, 기본값, 고정 대사로 동작한다.
- PRD에 없는 기능, 파일, 의존성은 추가하지 않는다. 모호하면 먼저 묻는다.
- 주석과 UI 문구는 한국어, 식별자는 영어로 쓴다.
- 그림을 넣어 달라고 하면 [skills.md](../../docs/skills.md)의 connect-images 순서를 따른다: 원본 PNG(`../프로젝트ok87들어갈이미지원본/`)를 `../ok87-extras/webp/convert.mjs`로 WebP로 바꿔 `assets/`에 영어 이름(`sit.1.webp` 등)으로 넣고 `config/images.js`에 연결한다. 아이콘과 알림 그림만 PNG.
