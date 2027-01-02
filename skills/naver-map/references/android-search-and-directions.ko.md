# Android 검색, 상세 정보, 필터 및 길찾기 가이드

Android의 NAVER Maps(네이버 지도)에서 게스트 모드 장소 검색, 영업시간 및 메뉴 조회, 카테고리 필터링, 복합 교통수단 길찾기에 이 가이드를 사용합니다. Pixel 9 Pro XL Android 17 에뮬레이터(`sdk_gphone16k_x86_64`, API 37, 1344x2992)에서 NAVER Maps `6.14.2.3`(`com.nhn.android.nmap`)과 `phone-cli 0.7.7`을 사용해 로그아웃 상태 및 위치 권한 거부 상태로 관찰했습니다.

선택자 참고: 이 파일은 이중 하이픈을 피하므로 CLI 옵션을 단어로 적습니다. 텍스트 선택자, desc 선택자, res 선택자라고 하면 `phone tap`의 해당 긴 옵션에 따옴표로 묶은 값을 전달합니다. 지우기 옵션 또는 제출 옵션이라고 하면 `phone type`의 해당 긴 옵션을 전달합니다. 스크롤 양 옵션이라고 하면 `phone scroll`의 해당 옵션을 전달합니다.

## 첫 실행, 권한 및 홈 화면 레이아웃

- 콜드 실행은 약 7~12초 걸리며 `loadingIndicator` 뒤에 이용약관 WebView(`com.nhn.android.nmap:id/webView`)를 엽니다. 새로 설치하거나 캐시를 지운 뒤 `phone open com.nhn.android.nmap`은 앱이 포그라운드에서 열기를 마치는 중에도 10초 실행 제한 시간에 걸릴 수 있으므로, `open`을 다시 시도하기 전에 전체 스냅샷을 찍습니다. WebView는 체크박스 행이 채워지기까지 몇 초 동안 `네이버 지도`와 비활성 `Accept` 버튼을 표시할 수 있으므로, 전체 스냅샷에 `(Required) NAVER Maps Terms of Use`가 포함될 때까지 기다린 뒤 탭합니다.
- 에뮬레이터나 메모리가 부족한 기기에서 깨끗한 실행이 `uiautomator dump failed: exit 137` 또는 Android ANR 대화상자(`app=android`, `NAVER Maps isn't responding`)를 일으키면 `Close app`을 탭하고 `com.nhn.android.nmap`을 다시 연 다음, WebView 초기화가 안정될 때까지 기다렸다가 다음 스냅샷을 찍습니다.
- 이용약관 WebView에서 상호작용 가능한 요소만 담은 스냅샷은 필수 체크박스(`(Required) NAVER Maps Terms of Use`)를 누락한 채 `Accept`를 비활성으로 남기고, `Try again`(`com.nhn.android.nmap:id/error`)이라는 숨겨진 네이티브 오류 뷰를 노출합니다. `Try again`과 `Log in to NAVER (Optional)`은 무시합니다. 텍스트 선택자로 `(Required) NAVER Maps Terms of Use`를 탭하고 `Accept`가 활성화되는지 확인한 다음 `Accept`를 탭합니다.
- Android 17에서는 시스템 알림 권한 프롬프트(`com.google.android.permissioncontroller`)의 첫 스냅샷이 상호작용 모드와 전체 모드 모두에서 `(no elements)`를 반환할 수 있습니다. 다른 모드로 한 번 다시 시도한 다음, 둥근 아포스트로피(U+2019)가 포함된 정확한 `Don’t allow`를 사용하거나 새 ref로 탭합니다. ASCII 아포스트로피(`Don't allow`)는 not found 오류로 실패합니다.
- 알림 프롬프트 직후 두 번째 시스템 대화상자인 `Allow NAVER Maps to access this device’s location?`가 이어지며 `Precise`와 `Approximate` 라디오, `While using the app`, `Only this time`, `Don’t allow` 버튼이 있습니다. 여기서도 `Don’t allow`를 탭합니다. 위치 대화상자는 알림 프롬프트가 닫힌 뒤 약 2초 후에 나타나며, 그 사이 포그라운드 앱이 잠시 `com.nhn.android.nmap`으로 보이므로 이를 완료로 간주하지 않습니다. 홈 검색창 `Search on NAVER Maps`가 보일 때까지 계속 확인합니다.
- 대화상자 뒤에는 첫 실행 이벤트 팝업이 홈을 가릴 수 있습니다. 상호작용 스냅샷에는 `Event image`, `Don't show again`, `Close`만 보이고 다른 컨트롤은 없습니다. 새 ref로 `Close`를 탭합니다. `Don't show again`은 지속적인 환경 설정 변경이므로 탭하지 않습니다.
- `6.14.2.3`의 영어 하단 내비게이션 바에는 `Discover tab`, `Booking tab`, `Go`, `Saved tab`, `My`가 표시됩니다.
- 상단 검색창 라벨은 `Search on NAVER Maps`입니다. 옆의 `Directions` 동작과 빠른 카테고리 칩(`Things to do`, `Restaurant`, `Cafe`, `CVS`)은 라벨을 content description으로만 노출하므로 텍스트 선택자는 not found로 실패하며 항상 desc 선택자를 사용해야 합니다.
- GPS 없이 한국 밖에서 실행하면 홈에 `Out of service range.`와 `Move to Seoul in Korea`가 표시됩니다(처음에는 툴팁 `lcrTooltipCompose`에 가려짐). 한국 장소를 검색하면 지도가 한국 중심으로 이동하고 카테고리 칩이 자동으로 활성화됩니다.

## 장소 검색, 네이티브 자동 완성 및 WebView 결과 시트

- `Search on NAVER Maps`를 탭하면 포커스된 입력창(`Place, Bus, Subway or Addr.`)이 열립니다. 기존 장소 또는 결과 화면에서 검색을 다시 열면 이전 검색어가 미리 채워져 있으므로 새 검색어를 입력하기 전에 항상 지우기 옵션을 전달합니다.
- 이름이 있는 장소에는 네이티브 자동 완성을 사용합니다. 제출 옵션 없이 장소 이름을 입력하고 2초 동안 네이티브 Android 자동 완성 행(예: `view "Gyeongbokgung Palace"`, `view "MYEONG DONG KYO JA"`)을 기다린 다음, 새 ref로 일치하는 장소 행을 탭합니다(포커스된 입력창과 행 모두에 일치하므로 일반 텍스트 선택자는 사용하지 않습니다). 첫 번째 소문자 공백 없는 검색어 제안 행(예: `gyeongbokgungpalace`, `myeongdongkyoja`)은 건너뜁니다. 이를 탭하면 장소 카드 대신 텍스트 검색을 제출하며 `No results found`가 표시될 수 있습니다. 그 아래의 대문자로 시작하는 장소 행을 탭하면 WebView 결과 시트, 3~5초의 `로딩중` 채움 대기, 스폰서 `AD` 카드, 아래의 WebView 접근성 좌표 오프셋을 거치지 않고 장소 요약 카드(`From`, `To`, `Share`)를 바로 엽니다.
- 검색에서 `v_empty_result_component`(`No results found`, `Ask AI Place Agent`, `Suggest new place`)가 나오면 `Main Store` 같은 영어 지점 접미사를 붙이지 않도록 합니다. 기본 이름(예: `Myeongdong Kyoja`)을 검색하고 일치하는 자동 완성 행이나 카드를 선택합니다.
- 광범위한 검색어를 제출하거나 카테고리 칩(예: `Cafe`)을 열면 `v_web_view`(`app-root`)가 3~5초 동안 `로딩중`을 표시합니다. `_list_scroll_container`가 카드를 렌더링할 때까지 기다린 뒤 상호작용합니다.
- 중요한 하단 시트 및 스폰서 광고 오프셋 함정: 제출된 검색 결과는 반쯤 펼쳐진 WebView 하단 시트 안에 열리며(트리에 `Map layers`가 여전히 보임), 최대 3개의 스폰서 `AD` 카드(place+ 또는 Npay 태그 포함)가 시각적으로 유기적 결과 위에 렌더링될 수 있는 반면 Chromium WebView 접근성 트리는 유기적 카드의 경계를 이동된 값으로 보고합니다(예: `y` 좌표가 시트 위에 노출된 지도 영역을 가리켜 카드 대신 인근의 무관한 지도 핀을 열 수 있음). 먼저 시트를 펼치고(스크롤 양 옵션 `0.35`로 `phone scroll down`, `Map layers`가 사라지는지 확인), 특정 이름의 장소는 WebView 목록 안의 유기적 카드를 탭하지 말고 위의 네이티브 자동 완성 경로를 사용합니다.
- 영어 UI에서도 WebView 안에 여러 한국어 라벨이 남습니다(`Filter based on ...`, `전체필터`, `상세주소 열기`, `펼쳐보기`, `저장`, `현위치로부터`). 요약 카드의 장소 제목에는 보이지 않는 유니코드 단어 연결자(U+2060)가 포함될 수 있습니다.

## 장소 상세 정보, 영업시간, 메뉴 및 리뷰

- 결과를 탭하면 반높이 요약 카드(`From`, `To`, `Share`, `Call`, `Get Alerts`)가 열리며, 하단 탭 바(`Home`, `Reviews`, `Nearby`)가 비동기로 채워지고 이른 ref를 stale ref로 무효화할 수 있습니다. 2초 기다린 뒤 스크롤 양 옵션 `0.65`로 `phone scroll down`을 실행해 `_detail_wrapper`(`Home`, `Notices`, `Menu`, `Reviews`, `Photos`, `Nearby`, `Info`)를 올려 `영업시간`과 `Menu`가 온전히 보이게 합니다.
- `_detail_wrapper`에서 전체 스냅샷을 찍어 `주소`, `전화번호`, `가격표`, `영업시간`과 요약 메뉴 항목을 `Home`에서 바로 읽습니다.
- `영업시간` 아래의 `펼쳐보기`로 끝나는 영업시간 버튼은 스냅샷의 전체 라벨에 텍스트 선택자로 탭합니다(스냅샷 ref가 아닌 텍스트 선택자 사용, 아래 미디어 클립이 계속 채워지며 `stale_ref`를 유발할 수 있음). 그러면 계절별 영업시간과 정기 휴무일(예: 매주 화요일)이 펼쳐집니다.
- `Menu` 또는 `Reviews`로 전환하면 비동기로 채워지고(약 2초) 상단에 `_glad_ad_area` 배너(`광고 옵션`)가 삽입됩니다. 무시합니다. `Menu`에서는 `Recommended Menu` 항목이 전체 메뉴 목록 위에 중복 표시됩니다.
- `Reviews` 지연 경고: `Reviews`에서 전체 스냅샷은 DOM 크기와 애니메이션 광고 배너 때문에 20~25초 걸릴 수 있습니다. 평점과 대표 리뷰 수는 요약 카드 또는 `Home`에서 읽고, 키워드 수(`How people reviewed this place`)나 `Visitor reviews` 대 `Blogger reviews` 분류가 명시적으로 필요할 때만 `Reviews`를 엽니다.
- `_detail_wrapper` 안에서 Android Back을 누르면 방문한 WebView 하위 탭(`Reviews`, `Menu`, `Home`)을 역순으로 거친 뒤 결과 목록으로 돌아갑니다. Back을 누를 때마다 화면을 확인하거나, 결과 화면으로 돌아온 뒤 상단 바에서 `Close`에 desc 선택자를 사용해 검색 세션을 닫습니다. 요약 카드는 `Close` 뷰를 두 개(검색창과 장소 카드) 노출하므로 장소 카드의 `Close`를 새 ref로 지정해야 합니다.

## 카테고리 검색, 스폰서 광고, 필터 및 정렬

- 홈에서 `Cafe`나 `Restaurant` 같은 카테고리 검색은 desc 선택자로 엽니다(텍스트 선택자 아님). `_list_scroll_container`가 채워질 때까지 기다린 다음 필터나 카드를 탭하기 전에 결과 시트를 펼칩니다. `List` 필이 보이면 텍스트 선택자로 `List`를 탭하고, 그렇지 않으면 스크롤 양 옵션 `0.35`로 `phone scroll down`을 실행한 뒤 `Map layers`가 사라지는지 확인합니다.
- 유기적 결과를 보고할 때 형제 버튼 `AD`로 표시된 스폰서 카드(예: 첫 번째 `Cafe` 카드)는 건너뜁니다.
- `Open` 같은 빠른 필터 스위치를 전환하면 `전체필터`가 `전체필터 선택된 필터 1 개`로 바뀌고 결과 시트가 자동으로 반높이로 다시 접힙니다(`Map layers`와 `List`가 다시 나타남). 정렬 컨트롤이나 결과 카드를 탭하기 전에 `List`를 탭하세요(또는 스크롤 양 옵션 `0.35`로 `phone scroll down`을 실행해 다시 펼치세요).
- 정렬 순서를 바꾸려면 텍스트 선택자로 `Relevance`를 탭해 `_place_portal_root`를 열고 `Distance`(또는 요청한 옵션)를 탭한 다음 `OK`를 탭해 적용합니다. 카드를 읽기 전에 갱신된 정렬 버튼 라벨(`Distance`)과 활성 필터 수를 확인합니다.
- desc 선택자로 `Close`를 탭하고 `Search on NAVER Maps`가 다시 나타나는지 확인해 홈으로 깔끔하게 돌아옵니다.

## 복합 교통수단 길찾기 및 실시간 카운트다운 복구

- 홈에서 `Directions`에 desc 선택자를 사용해 길찾기를 엽니다.
- `6.14.2.3`의 네 가지 영어 모드 탭은 `Public transit`, `Car`, `Walk`, `Biking`입니다. 이전 이름(`Transit`, `Driving`, `Walking`, `Bike`)은 not found로 실패합니다. 경로가 계산된 뒤에는 라벨에 경과 시간이 붙으므로(예: `Public transit 41min`, `Car 24min`, `Walk 2hr 45min`) 계산된 탭은 새 ref로 선택하거나, 이미 계산된 탭을 다시 선택하기 전에 전환을 기다립니다.
- 이전 GPS 확인 실행 여부에 따라 출발지는 `Enter starting point` 또는 `My location: My location`을 표시합니다. 그 라벨 바로 뒤의 라벨 없는 버튼 형제를 탭하고, 지우기 옵션으로 출발지를 입력한 뒤(제출 없이) 자동 완성 행을 기다리고, ref로 일치하는 장소 행을 탭합니다(일반 텍스트 선택자는 포커스된 입력창과 행 모두에 일치함). 그런 다음 `Enter destination` 뒤의 버튼 형제를 탭하고 도착지를 입력한 뒤 ref로 자동 완성 행을 선택합니다.
- 중요한 대중교통 타이머 함정: 대중교통 경로가 로드되면 `com.nhn.android.nmap:id/v_refresh_button`이 실시간 버스 도착 예정 시간과 함께 매초 카운트다운하며, 스냅샷 ref 탭이 stale ref로 반복 실패하게 만듭니다. 대중교통 결과에서는 실시간 선택자를 선호합니다: 차량 탭(`All`, `Bus <N>`, `Subway <N>`)에는 텍스트 선택자, 정렬 옵션에는 `com.nhn.android.nmap:id/container_sort_type` 리소스 선택자, `Car`, `Walk`, `Close`에는 desc 선택자.
- `Sort options` 하단 시트에서 상호작용 요소만 담은 스냅샷은 `Best route`, `Avoid stairs`, `Done`을 라벨 없는 Compose 라디오, 체크박스, 버튼 형제 뒤에 숨깁니다. 전체 스냅샷을 찍어 `Best route`, `First arrival`, `Least time`, `Fewest transfers`, `Least walking`, `Avoid stairs`를 매핑하고 대상 라디오 또는 체크박스 ref를 탭한 다음, 텍스트 선택자로 `Done`을 눌러 확인합니다.
- `Car`와 `Walk` 화면에서 모든 경로 카드(`Real-time best`, `Comfort`, `Shortest`, `Best`, `Avoid stairs`)는 소요 시간, 거리, 통행료, 단계 수, 횡단보도 또는 계단 세부 정보 위에 라벨 없는 전체 카드 버튼 형제를 배치합니다. 경로 지표는 항상 전체 스냅샷으로 읽습니다.
- 대중교통 결과 상단의 `com.nhn.android.nmap:id/adHost`(`Advertisement Image`)는 건너뜁니다.

## 엄격한 읽기 전용 권한 경계

- 사용자가 명시적으로 요청하지 않은 한 `GO`(`com.nhn.android.nmap:id/pubtrans_alarm_button`), `Go`(`Car`와 `Walk`의 하단 바 실시간 내비게이션 시작), `Later`, `Pin route`, `Book`, `Call`, `Favorite`, `저장`, `Save button`, `Get Alerts`, `Log in to NAVER (Optional)`를 탭하지 않습니다.
- 경로 비교 또는 장소 확인에서 멈추고 화면에 표시된 정확한 라벨, 통화(`₩`), 소요 시간, 환승, 거리, 단계 수를 보고합니다.
