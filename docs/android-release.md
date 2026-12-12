# 맞이록 Android 앱 (Capacitor)

웹 앱(`dist/`)을 Capacitor WebView로 감싼 Android 앱입니다. GitHub Pages 웹 빌드에는 네이티브 의존성이 없도록 Capacitor 프로젝트는 `native/`에 분리돼 있고, 웹 코드는 `window.Capacitor` 전역만 사용합니다(`src/lib/platform.ts`).

## 빌드

### GitHub Actions (서명 AAB)
`.github/workflows/android-aab.yml` — `android-app` 브랜치에 `native/**` 변경이 올라가거나 수동 실행하면
서명된 AAB·APK를 만들어 `majirok-aab`/`majirok-apk` 아티팩트로 올립니다. 필요한 저장소 시크릿:

| 시크릿 | 값 |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | 업로드 키스토어 파일을 `base64 -w0` 한 문자열 |
| `ANDROID_KEYSTORE_PASSWORD` | 키스토어 암호 |
| `ANDROID_KEY_ALIAS` | 키 별칭 |
| `ANDROID_KEY_PASSWORD` | (선택) 키 암호 — 없으면 키스토어 암호 사용 |

워크플로가 `keystore.properties`(storeFile/storePassword/keyAlias/keyPassword/storeType)를 만들어
`MAJIROK_KEYSTORE_PROPS`로 넘깁니다. **중요**: Play에 한 번 올린 뒤에는 그 업로드 인증서가 앱에 고정되므로,
CI 빌드는 **Play `앱 서명` 화면에 등록된 업로드 키와 같은 키스토어**로 서명해야 합니다. 다른 키로 만든 AAB는
업로드가 거부됩니다(키를 바꾸려면 Play에서 업로드 키 재설정을 요청).

`native/android/app/src/main/res`의 런처 아이콘·스플래시는 저장소에 PNG가 없어(생성 전용, gitignore) 벡터
리소스(`splash.xml`, `splash_icon.xml`, `mipmap-anydpi-v26/ic_launcher*.xml`)로 그립니다. 원래 디자인의 PNG를
쓰려면 Chrome이 있는 환경에서 `npm run android:assets`로 생성한 뒤 PNG를 강제로 커밋하세요.

### 로컬

사전 준비: JDK 21, Android SDK(platform 36, build-tools 36), Node 22+.

```bash
npm ci && npm run native:install        # 웹 + native 의존성
npm run android:assets                  # (선택) 아이콘·스플래시 PNG 재생성 (Chrome + playwright-core 필요)
cd native/android && gradle wrapper --gradle-version 8.14.3 && cd ../..   # wrapper jar는 저장소에 없음(바이너리)
npm run android:debug                   # native/android/app/build/outputs/apk/debug/app-debug.apk
export MAJIROK_KEYSTORE_PROPS=/path/to/keystore.properties   # storeFile/storePassword/keyAlias/keyPassword
npm run android:release                 # .../bundle/release/app-release.aab + 서명된 release APK
```

- `versionCode`/`versionName`은 `native/android/app/build.gradle`. Play에 올릴 때마다 `versionCode`를 올리세요.
- 업로드 키(keystore)는 저장소 밖에 보관합니다. 절대 커밋하지 마세요.
- `npm run cap:sync`는 `ads.config.json` → `admob.xml`(앱 ID)을 반영하고 `cap sync`를 실행합니다.

## WebView에서 동작하는 방식

| 기능 | 처리 |
|---|---|
| 카메라·마이크(`getUserMedia`/`MediaRecorder`) | 매니페스트에 `CAMERA`, `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS`. Capacitor의 WebChromeClient가 첫 사용 때 런타임 권한을 요청합니다. 카메라·마이크 없는 기기에서도 설치되도록 `uses-feature required=false` |
| 엑셀/JSON 내려받기 | WebView는 blob 다운로드를 처리하지 못해서, 앱에서는 파일을 캐시에 쓰고 시스템 공유 시트(드라이브·카카오톡·이메일·파일 저장)를 엽니다(`src/lib/files.ts`). 브라우저에서는 기존처럼 다운로드 |
| 구글 드라이브 OAuth | 구글은 내장 WebView 로그인을 막으므로 **Chrome Custom Tabs**(`@capacitor/browser`)로 엽니다. 서버 콜백(Supabase `google-oauth-callback`)은 그대로 쓰되, 앱이 `client:"app"`으로 시작하면 마지막 리디렉션을 `majirok://oauth?ok=1&path=/e/<id>/admin`으로 보냅니다. 앱은 매니페스트의 `majirok://oauth` 인텐트 필터로 돌아와 해당 화면으로 이동합니다(`src/components/NativeBridge.tsx`). 링크에 비밀 값은 없습니다 |
| 손님 QR | 앱은 `https://localhost`에서 실행되므로 QR/링크는 항상 공개 웹 주소(`PUBLIC_WEB_BASE`)로 만듭니다. 손님은 폰 브라우저에서 업로드 |
| 서비스 워커 | 앱에서는 등록하지 않음 |
| 데이터 | 접수 기록은 앱 WebView의 IndexedDB(브라우저 PWA와 **별개 저장소**). 이전은 JSON 백업 → 가져오기. `allowBackup=false` |

### Google Cloud Console 변경
**필요 없음.** OAuth 클라이언트(웹), 리디렉션 URI(`.../functions/v1/google-oauth-callback`), 시크릿은 그대로입니다.

### Supabase 변경 (배포 필요)
`supabase/functions/_shared/{logic,handler}.ts`를 수정했습니다. 모든 함수가 공유하므로 **12개 함수를 다시 배포**해야 합니다.
1. CORS 허용 오리진에 `https://localhost`(Capacitor Android WebView) 추가
2. OAuth 시작이 `client:"app"`을 받으면 콜백이 `majirok://oauth`로 리디렉션
배포 전에는 웹 앱 동작에 영향이 없고(변경은 하위 호환), Android 앱에서만 드라이브/QR 기능이 CORS로 막힙니다.
```bash
npx supabase functions deploy --use-api --project-ref foimbsbpgvcftjxkxiur   # SUPABASE_ACCESS_TOKEN 필요
```

## 광고
`ads.config.json`(테스트 ID) 한 파일이 설정의 전부입니다. 정책·위치는 `src/lib/ads.ts` 주석 참고. 영상 이용권(행사당 1회 결제, 광고 제거 포함)은 `src/lib/entitlement.ts`(로컬 캐시) + `src/lib/billing.ts`(Play 결제) + 서버 `video_passes`입니다. 설정 방법: `docs/play-billing-setup-ko.md`.

## 테스트
```bash
node scripts/copy-test.mjs && node scripts/camera-test.mjs && node scripts/cloud-logic-test.mjs
node scripts/pass-logic-test.mjs        # 이용권 규칙(서버 게이트·Play 구매 판정·클라이언트)
npm run build && node scripts/pass-sim-test.mjs   # 결제 카드 UX(Play 모의) + 스크린샷
deno run -A scripts/pass-edge-test.ts   # 실제 handler.ts를 메모리 DB·가짜 Play 서버로 검증 (배포 불필요)
npm run build && npm run test:native    # Capacitor 브리지를 모의해 광고 정책·엑셀 공유·OAuth 복귀를 검증 (실기기 테스트는 아님)
```
