# YeongduMusic Provider SDK 개발 문서

`@yeongdumusic/provider-sdk` (현재 버전: `1.0.0`, API Level: `1`)는 영두뮤직 본체를 다시 빌드하거나 설치하지 않고도 새로운 음악 소스를 확장하기 위한 공식 SDK입니다.

## 1. SDK 소개 및 지원 유형

| 모듈 유형 | 형식 | iOS | Android | 설명 |
| --- | --- | --- | --- | --- |
| `declarative` | JSON (`provider.json` / `.ydmodule`) | 동적 설치 지원 | 동적 설치 지원 | 코드 실행 없이 요청·응답 매핑·워크플로 선언 |
| `javascript` | JS (`.ydmodule`) | 정책상 제한 (App Review 2.5.2) | 격리 엔진 포함 빌드에서 지원 | 메인 Hermes 외부 격리 샌드박스 실행 |
| `external-adapter` | REST v1 (`/ydmodule/v1/*`) | 동적 연결 지원 | 동적 연결 지원 | NAS·Docker·개인 서버에서 SDK 계약 구현 |

## 2. 빠른 시작

```bash
node packages/provider-sdk/bin/ydmodule.cjs init json my-provider
node packages/provider-sdk/bin/ydmodule.cjs validate my-provider
node packages/provider-sdk/bin/ydmodule.cjs test my-provider
node packages/provider-sdk/bin/ydmodule.cjs pack my-provider
```

TypeScript JavaScript 모듈은 `ydmodule build my-provider`로 `index.js`를 생성한 뒤 `ydmodule pack`으로 `.ydmodule` 패키지를 만듭니다.

## 3. JSON 선언형 모듈 개발

- `schemaVersion: 1`, `baseUrlSetting` 또는 `baseUrl`, `auth`, `endpoints`를 정의합니다.
- 지원 인증: `none`, `bearer`, `basic`, `api-key`, `query-token` (비밀값은 Host가 `SecureStore`에서 읽어 승인된 origin에만 주입).
- 지원 경로 표현식: 점 표기법, `[index]`, `$item`, `$root`, `$prev`, `$steps.<id>`, `$settings.<key>`, `$params.<key>`.
- 보안상 `eval`, `=>`, `function`, `()`, `;`, `__proto__`, `constructor`, `prototype`은 즉시 거부됩니다.
- 지원 타입 변환: `string`, `number`, `boolean`, `duration-ms`(→초), `duration-sec`, `iso-date`(→연도), `url`(상대 URL 자동 해석).
- 페이지네이션: `none`, `offset`, `page`, `cursor` (최대 50페이지, 워크플로 최대 8단계).

## 4. JavaScript 모듈 개발

```typescript
import { defineMusicProvider } from '@yeongdumusic/provider-sdk';

export default defineMusicProvider({
  id: 'example.music',
  name: 'Example Music',
  version: '1.0.0',
  capabilities: { connect: true, songs: true, search: true, streaming: true },
  async getSongs(context, options) {
    const res = await context.http.request({ url: 'https://api.example.com/songs' });
    return { items: [], total: res.status === 200 ? 0 : 0 };
  },
  async getPlaybackSource(context, songId) {
    return { kind: 'direct-audio', uri: `https://api.example.com/stream/${songId}` };
  },
});
```

메인 Hermes 런타임에서의 `eval` / `new Function` 실행은 절대 허용되지 않습니다. 격리·강제 중단·메모리 제한을 모두 갖춘 네이티브 엔진이 없는 빌드에서는 동적 JS 실행이 비활성화되며 JSON 선언형 모듈과 외부 어댑터를 사용해야 합니다.

## 5. API Reference 및 데이터 모델

- 공통 도메인 모델: `SdkSong`, `SdkAlbum`, `SdkArtist`, `SdkFolder`, `SdkPlaylist`, `SdkPage<T>`, `SdkPlaybackSource`, `SdkDownloadSource`, `SdkLoudnessInfo`, `SdkArtworkSource`.
- 재생 소스 유형(`PlaybackSourceKind`): `direct-audio`, `local-file`, `embedded-player`, `external-link`.
- `ProviderContext`: `http.request`, `settings.get/all/hasSecret`, `auth.getSession/isConfigured`, `storage.get/set/remove/keys`, `logger`, `signal`, `validate`.

## 6. Capability 및 권한 모델

- 모든 기능은 `capabilities`에 선택적으로 선언합니다(`connect`, `songs`, `albums`, `artists`, `folders`, `search`, `playlists`, `playlistWrite`, `streaming`, `artwork`, `metadataRead`, `metadataWrite`, `download`, `loudness`, `lyrics`, `auth`).
- 권한(`permissions`)은 `network.allowedHosts`, `network.allowLocalNetwork`, `network.allowHttp`, `auth`, `storage`, `libraryRead`, `playback`, `download`, `filePicker`를 명시합니다.
- 업데이트 시 권한이 추가되면 사용자 재승인을 요구합니다.

## 7. 인증, 오류 처리 및 캐싱

- 비밀 설정(`secret: true` / `type: 'password'`)은 `expo-secure-store`에 모듈·인스턴스별 해시 키로 격리 저장되며, 내보내기나 일반 로그에 포함되지 않습니다.
- 표준 오류 코드: `INVALID_MANIFEST`, `INCOMPATIBLE_SDK`, `PERMISSION_DENIED`, `AUTH_REQUIRED`, `NETWORK_ERROR`, `TIMEOUT`, `CANCELLED`, `NOT_SUPPORTED`, `INVALID_RESPONSE`, `STORAGE_LIMIT`, `RESOURCE_LIMIT`, `RUNTIME_ERROR`, `NOT_FOUND`.
- 모듈의 곡 ID는 `mod:<moduleId>:<accountScope>:<remoteId>`로 고정되어, 업데이트나 재설치 후에도 플레이리스트와 즐겨찾기 연결이 유지됩니다.

## 8. 패키징 및 설치·업데이트

- `.ydmodule`은 표준 ZIP 형식(STORE/DEFLATE)입니다.
- 검증 한도: 압축 파일 최대 `2 MB`, 개별 파일 `1 MB`, 전체 해제 `4 MB`, 파일 수 `32개`, 압축 비율 `20x`.
- 경로 순회(`..`), 절대 경로, 심볼릭 링크, 실행 파일(`.exe`, `.dll`, `.so`, `.sh`, `.apk`, `.ipa`, `.wasm` 등)은 차단됩니다.
- 설정 → 클라우드 연결 → **확장 모듈**에서 로컬 파일(`.ydmodule` / `.json`) 또는 HTTPS URL로 가져와 검증 및 권한 승인 후 설치·업데이트·롤백·제거할 수 있습니다.

## 9. 플랫폼별 제한 및 보안 가이드

- iOS에서는 Apple App Review Guideline 2.5.2 준수를 위해 외부 JavaScript 동적 실행을 비활성화합니다.
- 네트워크 요청은 Host의 `ModuleHttpClient`가 허용 호스트, 내부망 접근 권한, 리다이렉트 재검증, 교차 origin 인증 헤더 제거, 타임아웃(최대 30초), 동시 요청(4개), 요청 예산(25회), 응답 크기(5 MB)를 강제합니다.
- 모듈별 전용 저장소는 `100개 키 / 256 KB`로 제한되며 다른 모듈의 저장소에 접근할 수 없습니다.
- DRM 우회, 비공개 재생 API, 광고 우회 모듈은 지원 범위에서 제외됩니다.
