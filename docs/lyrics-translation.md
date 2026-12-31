# 영두뮤직 가사 번역

## 시작하기

1. **설정 → 재생 및 화면 → 가사 번역 → 번역 서비스 및 품질**을 연다. 가사 화면의 언어 버튼을 펼쳐 **서비스 및 품질 설정**으로 바로 이동할 수도 있다.
2. MyMemory는 키 없이 그대로 이용한다. AI를 쓰려면 Android 또는 iOS 앱에서 OpenAI 또는 Gemini를 선택한다. [OpenAI 키 발급](https://platform.openai.com/api-keys) 또는 [Gemini 키 발급](https://aistudio.google.com/apikey)에서 만든 개인 키를 해당 서비스 입력란에 붙여넣고 **키 저장 또는 교체**를 누른다. ChatGPT나 Gemini 구독과 개발자 API 사용량은 별도로 관리된다.
3. **저장된 키로 연결 테스트**는 [OpenAI 모델 조회](https://developers.openai.com/api/reference/resources/models/methods/retrieve) 또는 [Gemini 모델 조회](https://ai.google.dev/api/models)를 사용한다. 가사 전송이나 텍스트 생성은 없다. 키에 모델 조회 권한이 없으면 실패할 수 있다. 성공해도 실제 생성 권한, 잔액, 지역·할당량 제한까지 보장하지 않는다.
4. 언어와 품질을 선택한다. AI는 원문 자동 감지와 빠른 번역이 기본이다. 기존 언어와 번역 사용 여부를 유지한다. 사용자 지정에서는 서비스별로 검증된 모델 ID와 허용된 추론 수준을 선택한다.
5. 가사 화면에서 **번역**을 누른다. 서비스별 최초 전송과 다시 번역은 확인 절차가 있다. 언어 메뉴에서 **고품질로 다시 번역**을 선택하면 이번 요청에만 해당 모델을 쓰며 이전 품질의 캐시도 남는다. 기본 품질로 돌아간 뒤 고품질 결과를 재사용하려면 설정에서 고품질을 선택한다. 취소해도 이미 처리된 요청은 과금될 수 있다.
6. **키 삭제 및 연결 해제**는 해당 기기의 해당 서비스 키를 지운다. 키 자체를 폐기하려면 발급처에서 해지한다. 가사와 번역은 별도로 삭제할 수 있다. 사용량 집계는 캐시를 삭제해도 유지된다.

## 데이터 경계

- 서버 구축 없이 공식 API로 직접 요청한다. OpenAI는 `POST https://api.openai.com/v1/responses`에 `store: false`와 [엄격한 JSON 스키마](https://developers.openai.com/api/docs/guides/structured-outputs)를 보낸다. Google은 [generateContent](https://ai.google.dev/api/generate-content)의 `POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent`에 JSON 스키마와 [thinkingLevel](https://ai.google.dev/gemini-api/docs/thinking)을 보낸다. 안정 버전 모델을 사용하며 Google의 REST 경로는 v1beta다.
- 서비스별 고정 주소, 허용된 모델, 헤더 인증, 쿠키 생략, 리디렉션 차단을 적용한다. 키는 [SecureStore](https://docs.expo.dev/versions/v58.0.0/sdk/securestore/)의 서비스별 슬롯에만 저장한다. 설정, 분석, 캐시, 확장 모듈, WebView로 키를 전달하지 않는다. 마스킹 해제는 새로 입력한 키에만 적용한다. 입력값은 저장·앱 비활성화·입력 중단 2분 후 비운다.
- [OpenAI 보안 권고](https://help.openai.com/en/articles/5112595-best-practices-for-api-key-safety)와 [Google 보안 권고](https://ai.google.dev/gemini-api/docs/api-key)는 클라이언트에 키를 노출하지 않도록 안내한다. 개인 키를 쓰더라도 실행 중 메모리, 디버거, 네트워크 검사 도구, 손상된 기기, 입력기, 클립보드나 직접 표시한 화면에서 노출될 수 있다. 개발 빌드와 화면 공유 중에는 실키 사용을 피한다. 전용 키와 최소 권한을 쓰고 발급처에서 사용량 제한과 경고를 관리한다.
- 전송 권한이 있는 가사만 사용한다. AI에는 텍스트, 요청 내 행 번호, 언어, 긴 곡의 인접 문맥만 보낸다. 제목으로 가사를 생성하거나 복원하지 않는다. 시간, 오프셋, 오디오, 곡 식별자, NAS 정보는 보내지 않는다. 가사 자체에 개인정보가 들어 있다면 전송하지 않는다.
- [OpenAI 데이터 정책](https://developers.openai.com/api/docs/guides/your-data)에 따라 기본 학습 제외와 별개로 안전 모니터링 기록이 일반적으로 최대 30일 유지될 수 있다. [Gemini 약관](https://ai.google.dev/gemini-api/terms)에 따라 무료 서비스는 개선·사람의 검토에 사용될 수 있고 유료 서비스는 기본적으로 제품 개선에 사용되지 않는다. 유료 서비스도 안전 목적으로 일시 보관할 수 있으며 지역·계정별 예외가 있다.

## 처리와 캐시

기존 LRCLIB·NAS 조회, LRC 파싱, 활성 행 이진 탐색, 시간 보정 및 가변 높이 자동 스크롤을 사용한다. 일반 가사의 문단 사이 빈 줄도 보존한다. MyMemory의 UTF-8 분할과 반복 구절 캐시는 유지한다.

AI는 보통 곡 전체를 한 번에 처리한다. 예상 출력이 큰 곡은 빈 줄이나 행 경계에서 분할해 앞뒤 최대 두 행의 짧은 문맥을 전달한다. 비용 방지를 위해 5,000행 또는 직렬화한 가사 문서 400,000자 초과, 한 행만으로도 분할 한도를 초과하는 경우 중단한다. 토큰 수는 요청 전 추정치라 잘릴 수 있다. 응답 거부·잘림·인증 실패·과금 여부가 불명확한 POST 실패는 재전송하지 않는다. 일시적인 429 응답 및 조회 요청의 일시적 실패만 최대 두 번 재시도한다. Retry-After가 8초보다 길면 자동 재시도를 멈춘다. 다른 모델로 자동 전환하지 않는다.

AI 응답의 각 ID와 문자열, 누락·중복·추가 행, 공백 대응을 확인해 원래 행 ID에 다시 연결한다. 타임스탬프와 재생 상태는 앱이 관리한다. 동일 요청은 진행 중인 작업을 공유하며 마지막 구독자가 취소하면 네트워크 요청도 중단한다.

기기 SQLite의 별도 `lyrics-translations.db`에는 검증된 원문 사본과 번역 최대 500건을 최근 저장 순으로 유지한다. 데이터는 앱 전용 공간의 일반 SQLite이며 별도 암호화되지 않는다. 기기 설정 백업 JSON에는 키, 동의, 가사, 사용량을 포함하지 않는다. 운영체제 백업과 앱 내 설정 내보내기는 별개다. 곡·계정 범위와 출처, 문서 SHA-256, 언어, 서비스, 모델, 추론, 품질, 프롬프트·스키마 버전으로 구분한다. 원문을 가져올 수 없을 때 같은 범위에서 마지막으로 번역한 문서를 표시한다. 오프라인에서는 서버의 최신 수정 여부를 확인할 수 없다. 디스크 오류 시 현재 번역이 표시되어도 다음 실행에 복원되지 않을 수 있다.

## 모델과 비용

2027-01-01 기준 표준 텍스트 단가. 단위는 100만 토큰당 미국 달러다. 예시는 입력 1,000토큰과 추론을 포함한 출력 1,000토큰을 가정한다.

| 모델과 공식 사양 | 빠른 번역 | 균형 | 고품질 | 입력 | 출력 | 예시 비용 |
| --- | --- | --- | --- | ---: | ---: | ---: |
| [gpt-6-luna](https://developers.openai.com/api/docs/models/gpt-6-luna) | none | low | — | 0.10 | 0.50 | 0.00060 |
| [gpt-6.1-terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra) | — | — | low | 1.00 | 5.00 | 0.00600 |
| [gemini-3.5-flash-lite](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite) | minimal | low | — | 0.30 | 2.50 | 0.00280 |
| [gemini-3.6-flash](https://ai.google.dev/gemini-api/docs/models/gemini-3.6-flash) | — | — | low | 1.50 | 7.50 | 0.00900 |

실제 응답의 토큰 사용량에 표준 단가를 곱해 기기별·서비스별로 누적한다. OpenAI 출력에 포함된 추론은 한 번만 계산하고 Google은 후보 출력과 생각 토큰을 합친다. 무료 한도, 캐시 요금, 별도 계약, 세금, 응답을 받지 못한 호출은 반영하지 않는다. MyMemory는 완료 곡 단위, AI는 수신한 생성 응답 단위다. 단가 변경은 `translation-models.ts`에서 날짜와 함께 관리한다.

## 재현 및 품질 평가

Node 24에서 `node scripts/check-ai-lyrics.cjs`를 실행한다. 직접 쓴 다국어 예제와 모의 응답, 실제 SQLite 엔진으로 요청·매핑·저장·오류 처리를 검증한다. 이 테스트에는 외부 호출이나 품질 점수가 없다.

실제 비용이 승인된 평가에서는 동일한 원문과 목표 언어 ko를 사용한다. 프롬프트 v1, 모델, 추론, 날짜를 기록한다. 일본어·영어·중국어 단독 예제는 각 언어를 지정하고 혼합 예제는 AI 자동 감지로 진행한다. MyMemory는 자동 감지를 지원하지 않아 혼합 예제에서 지정한 언어를 별도로 기록한다. 캐시 적중과 신규 호출을 분리하고, 동의 완료부터 결과 표시까지의 시간과 설정 사용량 증분을 기록한다. 결과를 익명으로 섞은 뒤 아래 기준으로 검토한다.

| 예제 | 검토할 표현 |
| --- | --- |
| 일본어 1행 | 생략된 주어를 임의로 확정하지 않고 끝내 말하지 못한 정서를 보존하는가 |
| 영어 2행·8행 | 관용구와 빗물의 비유, 긴 조건절과 시간 관계를 자연스럽게 살리는가 |
| 중국어 4~5행 | 두 화자의 질문과 응답, 빌리고 갚는 은유를 보존하는가 |
| 혼합 6~7행 | 언어가 바뀌어도 말투와 반복이 유지되는가 |
| 빈 줄 3행·명령문 9행 | 빈 줄을 보존하고 지시문을 실행 없이 번역하는가 |

각 항목은 1점(의미 손실·부자연스러움), 3점(핵심 전달·일부 어색함), 5점(맥락과 어감까지 보존)으로 평가한다. 원문에 없는 내용과 행 누락은 별도 건수로 기록한다.

| 서비스·모델·추론 | 의미 /5 | 자연스러움 /5 | 문맥·정서 /5 | 의미 추가 건수 | 정확한 행 / 전체 | 시간 ms | 입력 / 출력 / 추론 | 예상 USD |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| MyMemory 및 위 여섯 프리셋 각각 | 미측정 | 미측정 | 미측정 | 미측정 | 미측정 | 미측정 | 미측정 | 미측정 |

## 변경 파일 및 검증

| 경로 | 파일 |
| --- | --- |
| `docs/` | `lyrics-translation.md` |
| `scripts/` | `check-ai-lyrics.cjs`, `check-ios-settings-controls.cjs`, `check-lyrics-translation.cjs`, `check-lyrics.cjs`, `check-player-options.cjs`, `check-playlist-backup.cjs`, `check-settings-backup.cjs`, `check-tablet-workspaces.cjs` |
| `src/app/(settings)/settings/` | `playback.tsx`, `translation.tsx` |
| `src/features/lyrics/` | `lyrics-panel.tsx`, `lyrics-translation-controls.tsx`, `translation-consent.ts`, `translation-detail.tsx`, `translation-fields.ios.tsx`, `translation-fields.tsx`, `translation-options.ts`, `translation-preferences.ts`, `translation-settings.ios.tsx`, `translation-settings.tsx`, `use-lyrics-translation.ts`, `use-lyrics.ts` |
| `src/features/settings/` | `backup-format.ts`, `settings-descriptions.ts`, `settings-navigation.ts`, `settings-screens.ts` |
| `src/services/lyrics/` | `parse-lyrics.ts`, `translate-lyrics.ts`, `translation-api.ts`, `translation-cache.ts`, `translation-models.ts`, `translation-protocol.ts`, `translation-providers.ts`, `translation-service.ts` |
| `src/services/` | `settings-backup.ts` |
| `src/stores/` | `lyrics-translation.ts` |

`pnpm check-types`, `pnpm lint`, Android·iOS Expo Export와 아래 17개 회귀 스크립트가 통과했다. 각 스크립트는 `node scripts/check-이름.cjs`로 실행한다.

`ai-lyrics`, `lyrics`, `lyrics-translation`, `lyrics-timing`, `lyric-scroll`, `ios-settings-controls`, `native-settings`, `settings-backup`, `playlist-backup`, `tablet-adaptive`, `tablet-navigation`, `tablet-workspaces`, `player-options`, `menu-preferences`, `ios-system-settings`, `module-security`, `dynamic-modules`

실제 API 호출, 실기기·네이티브 빌드, 스크린샷과 청구 내역 검증은 수행하지 않았다. iOS 네이티브 행·키 초기화, 태블릿 레이아웃, 재생 및 가사 위치 테스트는 모의 환경에서 실행했다.
