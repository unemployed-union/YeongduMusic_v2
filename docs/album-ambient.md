# 앨범 화면 배경

**설정 → 재생 및 화면 → 앨범 화면 배경**에서 스타일을 고른다. 기존 사용자의 첫 실행은 ‘기본’이며 재생 화면과의 공유는 꺼져 있다.

| 스타일 | 동작 |
|---|---|
| 기본 | 기존 보관함의 ‘앨범아트 색상으로 상단 꾸미기’와 기존 스크롤 전환을 유지한다. |
| 앰비언트 | 표지에서 추출한 팔레트와 부드러운 색상 층을 사용한다. |
| 다이내믹 | 같은 층을 느리게 움직인다. 움직임 0은 정지이며 기본값 50은 기존 플레이어 속도다. |
| 앨범아트 블러 | 표지 한 장을 강하게 흐리고 밝기와 색상 강도를 보정한다. 표지 이미지가 없고 팔레트만 있으면 색상 층으로 대체한다. |
| 단색 | 테마 배경을 사용하고 배경용 색상 추출을 생략한다. |

공유를 켜면 재생 화면의 모드·밝기·강도·확산·움직임·절전 옵션을 따라간다. 재생 화면 전용 고정 색조나 다른 앨범의 표지는 가져오지 않는다. 공유를 꺼도 이전 앨범 설정이 남는다. 기존 설정 저장 키에 선택적인 album 필드를 추가했다. 이 필드가 없는 이전 백업을 복구하면 현재 앨범 설정을 유지한다.

미리보기는 플레이어의 메모리 팔레트와 사용 가능한 로컬 표지만 사용한다. iOS는 SwiftUI 색상 그라데이션, Android는 정적인 레이어를 표시한다. 움직임과 실제 스크롤은 앨범에서 확인한다. 슬라이더 편집 중 미리보기 값만 바꾸고 조작이 끝나면 저장한다.

## 렌더링과 성능

- 기존 앨범은 휴대폰에서 헤더 높이만큼 그라데이션을 표시하고 불투명한 목록으로 덮었다. iOS에서는 당긴 거리만큼 상단을 늘렸다. 분할 화면은 왼쪽 카드에 그라데이션을 배치했다. 기본 모드는 이 동작을 유지한다.
- 새 스타일의 배경은 실제 상세 영역의 크기를 측정하고 전체 영역 뒤에 고정한다. 휴대폰에서는 전체 재생 버튼 아래로 이어지는 테마 그라데이션과 반투명 행이 콘텐츠와 함께 움직인다. 분할 화면에서는 표지 패널의 끝을 기준으로 가로 방향으로 테마 색상에 섞는다. 기존 FlatList와 헤더의 Reanimated 전환을 유지한다.
- 앨범 터치 사전 준비, 상세 화면과 플레이어가 같은 URI의 진행 중인 추출과 완성된 팔레트를 공유한다. 세션 정보가 포함될 수 있는 주소는 디스크 설정에 저장하지 않는다. 메모리 캐시 상한은 24건이다. 기존 플레이어 초기화 시 캐시도 정리한다.
- 앨범 블러 이미지의 레이아웃 크기는 한 변 최대 384 논리 단위로 요청하고 화면에 맞게 확대한다. 실제 디코딩 크기는 플랫폼과 원본 이미지에 따라 달라진다. 움직임에는 Reanimated 변환과 불투명도를 사용한다.
- 화면 초점, 앱 활성 상태, 표지 편집창, 동작 줄이기 및 절전 옵션에 따라 반복 애니메이션을 중단한다. [Expo SDK 58 Battery](https://docs.expo.dev/versions/v58.0.0/sdk/battery/)를 추가해 절전 변경 이벤트를 구독한다. 이 모듈이 없는 기존 개발 앱에는 새 네이티브 빌드가 필요하다.

## 검증 범위

`node scripts/check-album-background.cjs`는 상세 영역 375×812, 640×480, 840×1200, 1230×800, 1800×950에서 표지 격리, 그라데이션 경계, 공유 해제와 동작 중단을 모의 검증한다. 기존 보관함, 재생 배경, 백업과 iOS 설정 검사도 확장했다.

실기기 화면 비교와 성능 수치는 미검증이다. 기기 검증 시 같은 표지와 수록곡을 사용해 기본 모드와 다이내믹 모드를 각각 비교한다. 상단 당기기와 복귀, 회전과 창 크기 변경, 다른 앨범 재생, 플레이어 열기 및 닫기, 절전 전환을 확인한다. 라이트·다크 화면의 가독성과 스크롤 프레임, CPU·GPU, 메모리 기록은 별도로 측정해야 한다.

## 변경 파일

```text
docs/album-ambient.md
package.json
pnpm-lock.yaml
scripts/check-album-background.cjs
scripts/check-ios-settings-controls.cjs
scripts/check-library-details.cjs
scripts/check-player-background.cjs
scripts/check-settings-backup.cjs
src/app/(settings)/settings/playback.tsx
src/app/(tabs)/(library)/album/[id].tsx
src/features/library/album-background.tsx
src/features/library/prepare-album-colors.ts
src/features/playback/ambient-background-layer.tsx
src/features/playback/player-background.tsx
src/features/settings/player-background-preferences.ts
src/features/settings/player-background-settings.ios.tsx
src/features/settings/player-background-settings.tsx
src/features/settings/use-background-settings.ts
src/services/artwork/palette.ts
src/services/playback/use-low-power-mode.ts
src/stores/player-background-preferences.ts
src/stores/player-background.ts
```
