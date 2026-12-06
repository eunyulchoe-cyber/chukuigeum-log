# 영상 이용권 (Google Play 결제) 설정 가이드

> 한 줄 요약: **행사 1건당 한 번 결제**(정가 9,900원 → 출시 기념가 4,900원)로 손님 영상(QR·태블릿 촬영·드라이브 저장)을 열고, 그 행사의 광고도 꺼집니다. 접수 기록과 엑셀은 계속 무료입니다.

## 동작 방식
| 단계 | 내용 |
|---|---|
| 상품 | Play 일회성 제품 `video_pass_event` (앱은 구매 후 **소비(consume)** 하므로 다음 행사에 또 구매 가능) |
| 구매 | 앱 → Play 결제창. 행사 ID를 Play의 `obfuscatedAccountId`로 함께 보내 **다른 행사에 재사용 불가** |
| 확인 | 앱 → `pass-verify`(Edge Function) → Google Play Developer API(`purchases.productsv2.get`)로 구매 토큰 검증 → `video_passes` 표에 저장 → 서버가 `consume` 호출 |
| 적용 | `token-issue`(QR 발급)와 `upload-init`(손님 업로드)이 `video_passes`를 확인. 이용권 없으면 402 `pass_required` |
| 실패 대비 | 결제는 됐는데 서버 확인이 안 되면 토큰을 앱에 보관 → 다음 실행/‘구매 복원’ 때 재시도. 미확인 구매는 Play가 3일 뒤 자동 환불 |
| 스위치 | 서버 시크릿 `VIDEO_PASS_REQUIRED` **미설정/0 = 영상 무료(현재 동작 그대로)**, `1` = 이용권 필수. 앱 재배포 불필요 |

화면: 호스트의 행사 화면(관리자·행사 수정)에서만 결제 카드가 보입니다. 접수/손님/촬영 화면에는 가격이 나오지 않으며, 이용권이 없을 때는 접수 화면에 “영상 받기는 관리자 화면에서 켤 수 있습니다.” 한 줄만 보입니다.

## 내가 해야 할 일 (순서대로)

### 1. Play Console — 결제 프로필
1. Play Console → **설정 → 결제 프로필**(판매자 계정)이 없으면 만들기. 유료 상품을 팔려면 필수입니다 (개인도 가능, 세금 정보·정산 계좌 입력).
2. 앱이 **versionCode 2 이상 AAB**(`majirok-1.1.0-release.aab`, BILLING 권한 포함)를 한 번이라도 업로드해야 상품을 만들 수 있습니다 → 내부 테스트 트랙에 올리기.

### 2. Play Console — 상품 만들기 (가격 4,900원)
1. **수익 창출 → 제품 → 일회성 제품 → 제품 만들기** (메뉴 이름은 Play Console 업데이트로 조금 다를 수 있음)
2. **제품 ID: `video_pass_event`** ← 한 글자도 다르면 안 되고, 나중에 바꿀 수 없습니다.
3. 이름: `영상 이용권` / 설명: `이 행사의 손님 영상(QR·태블릿 촬영) 받기 + 광고 제거. 행사 1건당 1회 결제`
4. 구매 옵션: 기본 가격 **4,900 KRW** → 저장 → **활성화**
   - 화면의 취소선 “9,900원”은 앱 문구일 뿐이고 실제 결제 가격은 Play 상품 가격입니다. 출시 기념가를 끝내면 Play에서 가격을 9,900원으로 바꾸면 됩니다 (앱은 Play 가격을 그대로 표시).
5. 수수료·세금 대략: 가격은 부가세 포함. 4,900원 → 부가세 제외 약 4,455원 → Play 수수료 15%(소규모 개발자 등록 시) 제외 약 3,790원이 정산 기준입니다. (대략치, 소득세 별도)

### 3. Play Console — 테스터 등록
- **설정 → 라이선스 테스트**에 내 Gmail(테스터 폰의 Play 계정)을 추가 → 이 계정의 결제는 **실제 청구되지 않습니다** (서버는 테스트 구매도 허용하고 `test_purchase=true`로 기록).
- 내부 테스트 트랙 테스터에도 같은 계정을 넣고, 폰에서 테스트 링크로 앱을 설치해야 결제창이 뜹니다. (USB/APK 직접 설치본은 Play 결제가 동작하지 않습니다.)

### 4. Google Cloud — 서비스 계정 (서버가 Play에 구매 확인을 물어볼 때 쓰는 계정)
1. Google Cloud 콘솔 → 기존 프로젝트 `chuck-ue-gum` 선택 (새 프로젝트도 무방)
2. **API 및 서비스 → 라이브러리 → “Google Play Android Developer API” → 사용**
3. **IAM 및 관리자 → 서비스 계정 → 서비스 계정 만들기**: 이름 `majirok-play-verifier`, 역할은 **비워 둠**
4. 만든 계정 → **키 → 키 추가 → 새 키 만들기 → JSON** → 파일 다운로드 (`client_email`이 `...@chuck-ue-gum.iam.gserviceaccount.com` 형태)
   - “서비스 계정 키 생성이 정책으로 막혀 있음” 오류가 나면 조직 정책(`iam.disableServiceAccountKeyCreation`)을 해제하거나 알려 주세요.
5. ⚠️ JSON 파일은 비밀번호와 같습니다. **채팅에 붙여넣지 말고**, 저에게 “보안 입력” 폼으로만 전달하세요. 깃허브에 올리지 않습니다.

### 5. Play Console — 서비스 계정에 권한 연결
1. **사용자 및 권한 → 새 사용자 초대**(또는 **설정 → API 액세스**가 보이면 거기서 서비스 계정 연결)
2. 이메일에 4번의 서비스 계정 `client_email` 입력
3. 권한: **이 앱(맞이록)만** 선택 → **재무 데이터 보기**와 **주문 및 구독 관리** 허용 (앱 정보 보기 포함) → 초대 보내기
4. 반영까지 몇 시간~최대 하루 걸릴 수 있습니다. 반영 전에는 `pass-verify`가 401/403으로 실패(앱은 토큰을 보관했다가 재시도).

### 6. 서버에 반영 (내 승인 후 제가 실행)
순서가 중요합니다. **플래그는 마지막에** 켭니다.
```bash
cd /workspace/chukuigeum-app
# (1) DB: 새 표 video_passes 만들기 (RLS 켜짐, service role만 접근)
python3 - <<'PY' | curl -sS -X POST "https://api.supabase.com/v1/projects/foimbsbpgvcftjxkxiur/database/query" \
  -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" -H "Content-Type: application/json" --data @-
import json; print(json.dumps({"query": open("supabase/migrations/20261206100000_video_passes.sql").read()}))
PY
# (2) 함수 14개 배포 (새 함수 pass-status, pass-verify + 공유 코드가 바뀐 기존 12개)
npx supabase functions deploy --use-api --project-ref foimbsbpgvcftjxkxiur
# (3) 서비스 계정 JSON을 시크릿으로 (파일은 보안 전달본)
npx supabase secrets set --project-ref foimbsbpgvcftjxkxiur GOOGLE_PLAY_SA_JSON="$(cat /path/to/sa.json)"
# (4) 테스트가 끝난 뒤 마지막에: 이용권 필수로 전환 (되돌리려면 unset)
npx supabase secrets set --project-ref foimbsbpgvcftjxkxiur VIDEO_PASS_REQUIRED=1
```
(1)(2)만 하면 동작은 지금과 완전히 같습니다(영상 무료). (3)(4) 전에는 결제 확인이 불가능하므로 앱에는 결제 카드가 나오지 않습니다.

### 7. 테스트 (내부 테스트 트랙, 라이선스 테스터 계정)
1. (4)까지 끝난 상태에서 `VIDEO_PASS_REQUIRED=1`로 켜기
2. 앱에서 새 행사 → 관리자 → **손님 축하 영상 켜기** 카드에 `9,900원`(취소선)과 Play 가격이 보이는지
3. **이용권 구매** → 결제 → 카드가 “구글 드라이브 연결”로 바뀌고 “영상 이용권 사용 중” 표시, 광고 사라짐
4. 접수 화면에서 QR·태블릿 촬영 동작 확인, 두 번째 행사에서 다시 결제창이 뜨는지(소비 확인)
5. 결제 직후 비행기 모드로 바꿔 보기 → “결제는 완료되었습니다…” 안내 → 네트워크 복구 후 **구매 복원**
6. 문제 있으면 `VIDEO_PASS_REQUIRED`를 지우면 즉시 예전처럼 무료가 됩니다.

### 8. Play 양식 갱신
- **데이터 보안**: “구매 내역(Purchase history)” 항목 추가(수집, 앱 기능 목적, 암호화 전송), 결제 정보는 Google Play가 처리.
- **개인정보처리방침**(웹 `#/privacy`)에 “7. 영상 이용권 결제” 단락이 추가되었습니다. 웹 배포(main 병합) 후 Play Console의 정책 URL은 그대로 사용합니다.

## 알려진 한계 / 다음 단계
- **환불 회수**: Play에서 환불해도 이미 연 이용권은 자동으로 회수되지 않습니다(`video_passes.status='refunded'` 칸은 준비됨). 이후 `voidedpurchases` API를 주기적으로 조회하는 함수를 추가하면 됩니다.
- **웹(PWA) 호스트**: 플래그를 켜면 웹 호스트는 결제 수단이 없어 영상이 막히고 “Android 앱에서 구매” 안내가 나옵니다. (서버는 행사 ID 기준이라 앱에서 같은 행사를 열어야 합니다.)
- **구버전 앱(1.0.0)**: 플래그를 켜면 결제 카드가 없어 영상이 막힙니다. 비공개 테스트 단계라 영향 없음.
- 같은 행사에 중복 결제하면 서버가 소비하지 않아 Play가 3일 안에 자동 환불합니다.
