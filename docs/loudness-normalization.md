# 영두뮤직 음량 정규화

설정 → 재생 및 화면 → 음량 정규화에서 켠다. 초기 상태는 꺼짐이고, 켜면 자동과 표준(−18 LUFS)이 기본값이다. 현재 곡에 적용한 감쇠량, 정보 없음, 분석 진행·실패 및 다음 재생 적용 여부를 같은 화면에서 확인할 수 있다.

## 적용 방식

Expo SDK 58, React Native 0.88.1, expo-audio 58.0.12의 단일 플레이어를 유지한다. iOS에서는 AVFoundation의 AVPlayer 계열, Android에서는 Media3 ExoPlayer를 사용한다. 기존 오디오 패치가 제공하는 Android 세션 ID, 잠금 화면 명령, 트랙 전환 시 CPU 유지와 iOS 아트워크 처리를 그대로 사용한다. 다음 곡과 원격 이동은 기존 컨트롤러의 대기열을 거친다.

[Expo Audio 58의 volume](https://docs.expo.dev/versions/v58.0.0/sdk/audio/#volume)은 0~1이다. iOS에서 별도 믹싱 또는 탭을 넣거나 Android에 세션 효과를 추가하면 현재 경로의 스트리밍, EQ, 오프로딩과 출력 장치 호환성을 다시 검증해야 한다. 두 플랫폼 모두 플레이어의 고정 감쇠만 사용한다. 시스템 볼륨, 원본 파일, 코덱과 샘플레이트를 변경하지 않는다. 무손실 배지는 소스 인코딩을 뜻하며 게인 적용 후 PCM 비트 일치를 보장하지 않는다.

- [ReplayGain](https://wiki.hydrogenaudio.org/index.php?title=ReplayGain_2.0_specification)은 −18 LUFS 기준에서 dB 게인을 뺀다. 구형 ReplayGain은 근사치다. PEAK의 선형 진폭은 20 × log10으로 변환하며 실제 True Peak가 우선한다.
- [Opus R128](https://www.rfc-editor.org/rfc/rfc7845#section-5.2.1)은 −23 LUFS 기준에서 부호 있는 Q7.8 정수를 256으로 나눈 값을 뺀다. 디코더의 OpusHead 게인을 두 번 적용하지 않는다.
- 명시적인 INTEGRATED_LOUDNESS와 TRUE_PEAK는 각각 LUFS와 dBTP로 읽는다. TRACK_ 및 ALBUM_ 접두사를 구분한다. 목표값은 −23, −18, −14 LUFS다.
- 적용 dB는 목표에서 측정값을 뺀 값, 0 dB, 피크가 있으면 −1 dB에서 피크를 뺀 값 중 가장 작다. 선형 배율은 10^(dB/20)이다. 피크가 없거나 측정치가 부정확하면 클리핑 방지를 보장할 수 없다.
- 자동 모드는 앨범 화면에서 시작한 순차 대기열에만 앨범 태그를 적용한다. 셔플, 별도 곡 추가, 플레이리스트에서는 곡 기준으로 전환한다. 앨범 모드에 앨범 값이 없으면 곡 기준, 곡 값도 없으면 원본으로 재생한다. 앨범 전체 자동 분석은 지원하지 않는다. 앨범 피크 없이 개별 피크로 제한할 때는 일부 곡의 감쇠량이 달라질 수 있다.

## 음원별 경로

| 음원 | 확인하는 정보 | 한계 |
| --- | --- | --- |
| 로컬, 오프라인 사본 | 앱 보관 파일의 태그, 없으면 네이티브 디코딩 | 기기 디코더 지원 필요 |
| MYBOX | 기존 재생 캐시 파일에서 로컬과 동일하게 처리 | 캐시 재생성 시 재측정 가능 |
| Google Drive | 기존 FLAC 태그 수집과 원본 HTTP 범위 읽기 | Android 문서 URI 등은 별도 다운로드하지 않음 |
| S3 | 서명된 원본 URL에서 범위 읽기 | 객체 수정 시각이 있어야 결과 저장 |
| Synology Audio Station | 원본 스트리밍의 범위 읽기 | MP3 변환 제외, 신뢰할 파일 버전이 없어 원격 결과 미저장 |
| Jellyfin | 직접 재생 원본의 범위 읽기 | 트랜스코딩 제외, 기준과 적용 단위가 불분명한 서버 NormalizationGain은 사용하지 않음 |

공통 Song.loudness와 현재 파일 버전에 대응하는 캐시를 먼저 확인한다. 파일 태그를 읽을 때는 ID3v2.3/2.4 TXXX(MP3·일부 AAC), FLAC Vorbis Comment, Ogg Vorbis·OpusTags, MP4 자유 형식 태그(M4A의 AAC·ALAC)를 처리한다. 모든 태그 변형이나 컨테이너를 지원하지 않는다.

원격 태그 조회는 실제 재생이 시작된 뒤 앱이 활성 상태일 때만 원본에 0~65535 바이트를 요청한다. 기본적으로 요청 직전 Wi-Fi를 확인한다. HTTP 206 및 범위를 검증하고 리디렉션, 범위 무시, 6초 초과 시 중단한다. 네트워크 전환 도중에는 이미 시작한 소량의 요청이 이어질 수 있다. 큰 앨범아트 뒤나 파일 끝에 있는 태그는 원격에서 놓칠 수 있다. 로컬은 앞 256 KiB와 MP4의 moov 위치를 별도 탐색한다. 분석용 전체 다운로드는 없다.

## 분석과 수명

태그를 찾으면 현재 곡에 한해 약 0.1초 동안 음량을 변경한다. 알려진 값은 교체 후 재생 직전에 설정하며 미확인 곡은 배율 1로 되돌린다. 새 소스를 열면 이전 램프와 비동기 조회를 취소한다. 디코딩으로 새로 측정한 값은 다음 소스 로드부터 적용한다. 한 곡 반복처럼 같은 소스에서 탐색만 하면 다음 로드까지 기다린다.

기기에 있는 파일만 Android MediaExtractor·MediaCodec 또는 iOS AVAudioFile로 분리해 읽는다. [ITU-R BS.1770-5](https://www.itu.int/rec/R-REC-BS.1770-5-202311-I/en) 부속서 1과 2의 방식으로 입력 샘플레이트에서 K 가중, 400 ms 블록과 100 ms 간격, −70 LUFS 절대 게이트와 −10 LU 상대 게이트, 4배 보간 피크를 계산한다. 인증된 계측기는 아니다. 모노·스테레오, 32~192 kHz 중 10 Hz 배수, 최대 1시간을 대상으로 한다. Android는 단일 트랙, PCM16 또는 float 디코딩 출력만 허용한다. 무음·불완전한 파일, 미지원 형식, 120초 작업 기한 초과 등의 경우 원본으로 유지한다.

한 번에 파일 하나를 처리한다. 곡 교체, 기능 해제, 앱 비활성화, 데이터 삭제 시 취소한다. 백그라운드 재생은 이미 확보한 값으로 동작한다. SQLite loudness.db에 공급자와 파일 ID, 계정 범위 또는 앱 파일명, 크기, 수정 시각 등으로 최근 1,000건을 보관한다. 인증 URL과 헤더는 저장하지 않는다. 분석 데이터 삭제는 별도 측정 캐시만 비우며 기존 라이브러리 태그와 음원은 보존한다.

## 변경 파일과 검증

- 측정 모듈은 modules/yeongdu-loudness 아래의 Expo 등록 파일, Android Gradle·CMake·JNI·Kotlin, iOS podspec·Swift, 양쪽에서 공유하는 Meter.c와 Meter.h다. 새 npm, Maven 또는 외부 Pod 의존성은 없다. 네이티브 모듈을 사용하려면 새 앱 빌드가 필요하다.
- 공통 처리와 저장은 src/services/loudness/{gain,tags,cache,source,runtime}.ts, src/stores/loudness.ts, src/types/music.ts 및 src/services/google-drive/{metadata,read-tags}.ts에 있다.
- 엔진과 대기열은 src/services/playback/{audio-engine,controller,persistence}.ts, src/stores/playback.ts, src/features/startup/use-playback-recovery.ts, src/features/library/play-album.ts, src/features/playback/{play-and-open-player.ts,player-screen.tsx}, src/app/(tabs)/(library)/album/[id].tsx에 연결했다.
- 설정 화면은 src/app/(settings)/settings/playback.tsx와 src/features/playback 아래 loudness-settings.tsx, loudness-settings.ios.tsx, use-loudness-settings.ts에서 구성한다.
- 테스트는 scripts/check-loudness.cjs, check-loudness-pcm.cjs, check-playback-buffer.cjs, check-file-metadata.cjs, check-ios-settings-controls.cjs, check-ios-system-settings.cjs, check-menu-preferences.cjs 및 test-cloud-fixtures.cjs를 사용한다.

Node 24에서 `node scripts/check-loudness.cjs`로 태그, 게인, 전환 취소, Wi-Fi 제한, 실제 SQLite 저장과 재사용을 검사한다. `node scripts/check-loudness-pcm.cjs`는 clang과 wasm-ld가 있는 디렉터리를 LLVM_BIN으로 지정하고 FFmpeg를 PATH에 둔다. 앱 C 코어를 WebAssembly로 컴파일하고, 앱이 계산한 고정 게인을 FFmpeg의 PCM 필터에 전달해 ebur128로 다시 측정한다.

| 테스트 PCM | 입력 LUFS | 적용 후 LUFS | 적용 후 dBTP |
| --- | ---: | ---: | ---: |
| 48 kHz 스테레오 | −1.9 | −18.0 | −18.0 |
| 44.1 kHz 스테레오 | −9.1 | −18.0 | −18.0 |
| 48 kHz 모노 | −29.0 | −29.0 | −26.0 |
| 96 kHz 강약 구간 | −6.4 | −18.0 | −17.6 |
| 12 kHz 샘플 사이 피크 | +1.5 | −18.0 | −18.3 |

Android API 37 x86_64 에뮬레이터에서 디버그 APK의 디코더와 JNI 코어를 직접 호출해 큰 FLAC −7.96, 작은 FLAC −27.96 LUFS를 측정했다. WAV, MP3, M4A(AAC), Ogg Vorbis, Opus도 유효한 결과를 냈으며 무음 WAV와 손상 MP3는 거부했다. 이 검사는 앱 화면, JS 브리지 전체 또는 스피커 출력을 거치지 않았다.

실기기에서는 iOS 빌드와 AVAudioFile 디코딩, Android 제조사별 출력, 화면 잠금 중 자동·원격 전환, 셔플과 탐색, 통화 후 복귀, EQ, Bluetooth 및 AirPlay에서 팝 노이즈와 적용 음량을 확인해야 한다. 실제 서버별 인증·범위 응답과 네트워크 전환도 확인 대상이다.
