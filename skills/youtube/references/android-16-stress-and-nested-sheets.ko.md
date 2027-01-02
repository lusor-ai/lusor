# YouTube Android 16 스트레스 평가 및 중첩 시트

Android 16(SDK 36, 1080x2362)을 실행하는 실제 realme RMX5101(Realme 15 Pro 5G)에서 USB ADB로 YouTube 21.51.370과 phone-cli 0.7.7을 관찰한 결과입니다. [android-search-and-filters.ko.md](android-search-and-filters.ko.md)와 [android-description-and-player.ko.md](android-description-and-player.ko.md)와 함께 사용합니다.

## phone-cli 0.7.7의 CLI 선택자 규칙
- 세션 별칭 플래그(`id` 옵션)가 아니라 리소스 ID 선택자 플래그(`res` 옵션)를 사용합니다. 패키지 리소스 ID를 세션 별칭 플래그로 전달하면 즉시 `bad_request` 오류로 실패합니다.
- 동영상이나 프리롤 광고가 재생 중이면 시간 바 슬라이더가 매초 갱신되며 스냅샷 시퀀스 번호를 올립니다. `seq`가 붙은 가드된 참조(ref)는 턴 사이에 `stale_ref`로 실패합니다. 활성 재생 중에는 라이브 선택자(`com.google.android.youtube:id/skip_ad_button`에는 `res`, 안정적인 컨트롤에는 정확한 `desc`)를 우선 사용합니다.

## 필터 없는 검색의 라벨 없는 2열 Shorts 그리드
- 필터 없는 검색은 일반 긴 동영상 위에 2열 Shorts 그리드를 렌더링할 수 있습니다(`"rust programming"`에서 관찰).
- 이 그리드의 모든 표시 카드와 그 아래 섹션 제목은 압축(`-i`) 스냅샷과 전체 접근성 스냅샷 모두에서 이름 없는 `view` 노드로 나타나므로 결과 컨테이너가 비어 있거나 로딩 중인 것처럼 보입니다.
- 검색이 실패했다고 가정하기 전에 스크린샷으로 확인합니다. 라벨이 붙은 일반 동영상에 안정적으로 도달하려면 `Type`을 `Videos`로 설정한 `Search filters`를 먼저 적용하거나, 2열 그리드를 지나 한 번 아래로 스크롤합니다.
- Sponsored 카드 하나가 일반 결과 위에 나타나고, 스크롤 후 피드 중간에 두 번째 Sponsored 카드가 나타날 수 있습니다. 설명이 `Sponsored`로 시작하는 노드는 건너뜁니다.

## 다중 필터 검색 및 초기화 동작
- `Search filters`에서 `Features` 칩(`Live`, `4K`, `HD`, `Subtitles/CC`, `Creative Commons`, `360°`, `VR180`, `3D`, `HDR`, `Location`, `Purchased`)은 Android 16 / YouTube 21.51.370에서 라벨이 직접 붙은 `button` 노드입니다. `Subtitles/CC`를 토글하면 이 버튼이 `checked`와 `selected` 상태를 모두 노출하므로 `Apply`를 탭하기 전에 두 속성을 확인합니다.
- 드롭다운 라벨의 정확한 문장 부호를 확인합니다. `Upload date`는 `Any time`(두 단어)으로 표시되고, `Duration`은 `3`과 `20 minutes` 사이에 공백 없이 유니코드 en dash(U+2013)가 들어간 형태로 표시됩니다. 현재 표시된 정확한 옵션과 일치시키거나 열린 드롭다운의 스냅샷 참조(ref)를 사용합니다.
- 검색 바 안의 `Clear`를 탭하고 새 검색어를 제출하면 모든 Search filters가 기본값(`All`, `Any`, `Any time`, `Relevance`, 모든 Feature 칩 꺼짐)으로 자동 초기화됩니다. 작업에 여러 번의 필터 검색이 필요하면 새 검색어마다 항상 필터를 다시 적용합니다.

## 자동으로 숨겨지는 플레이어 컨트롤 및 중첩 Settings 시트
- 재생 중 플레이어 컨트롤은 약 2~3초 뒤 숨겨집니다. `com.google.android.youtube:id/player_overlays`를 탭한 뒤 `More options`를 탭하기 전에 스냅샷 명령을 끼워 넣으면 자동 숨김 시간을 넘겨 `not_found`로 실패합니다.
- 컨트롤 표시 탭과 톱니바퀴 탭을 중간 스냅샷 없이 연달아 실행하고, `More options`의 인덱스 0을 대상으로 합니다(플레이어 아래 인라인 Sponsored 카드가 열리지 않도록). 각 호출을 빠르게 유지하려면 웜(warm) 로컬 phone-cli 데몬을 사용합니다.
- 최상위 Settings 시트 행은 일반 텍스트가 아니라 결합된 콘텐츠 설명을 노출합니다(예: `Quality Higher picture quality (720p60)`, `Playback speed 1x`). 텍스트 선택자와 부분 문자열 설명 선택자는 실패하므로 전체 `desc` 문자열을 일치시키거나 안정된 Settings 시트의 스냅샷 참조(ref)를 사용합니다.
- 중첩된 **Quality** 및 **Quality -> Advanced** 하단 시트는 완전히 라벨이 없습니다:
  - 압축 스냅샷과 전체 스냅샷 모두 `com.google.android.youtube:id/bottom_sheet_list` 안의 모든 행을 이름 없는 `view` 노드로 나열합니다(헤더, `Auto (recommended)`, `Higher picture quality`, `Data saver`, `Advanced`, 고지 문구, `2160p60`부터 `144p`까지의 모든 해상도 행).
  - Apple Vision이 활성화된 phone-cli 0.7.7 하이브리드 비전 모드에서도 이 시트 행을 OCR하지 못하고 상태 바 시계만 반환했습니다.
  - 상호작용하기 전에 항상 스크린샷을 찍어 현재 행을 시각적으로 읽습니다. `Quality for current video`에서 네 번째 옵션 행이 `Advanced`를 엽니다. 사용자가 명시적으로 요청하지 않았다면 화질이나 속도 기본값을 절대 변경하지 않습니다.
- 반면 중첩된 **Playback speed** 시트는 완전히 접근 가능하며 `Decrease playback speed`, `slider "1.00x"`, `Increase playback speed`, 끝에 쉼표가 붙은 프리셋 노드(`"1.0, Normal,"`, `"1.25,"`, `"1.5,"`, `"2.0,"`, `"Premium, 3.0"`)를 노출합니다. `Premium, 3.0`을 탭하기 전에 멈춥니다(유료 결제 게이트).
- 중첩 하위 시트(`Quality -> Advanced` 또는 `Playback speed`)에서 Android Back을 누르면 Settings 모달 스택 전체가 한 번에 닫히고 동영상 플레이어로 바로 돌아갑니다.

## 설명 시트, Chapters 및 en-IN / en-GB 라벨
- 시청 페이지에서 `@handle`, 조회수, 좋아요, 업로드 경과 시간, `more`가 있는 메타데이터 줄이 이름 없는 `view` 노드로 렌더링될 수 있으므로 `more` 텍스트 선택자는 `not_found`로 실패합니다. 스크린샷을 찍어 `more`의 위치를 시각적으로 찾고 탭합니다.
- `en-IN`과 `en-GB` 로케일에서는 YouTube가 영국식 철자와 약간 다른 문구를 사용합니다:
  - `Summarise the video`(`Summarize` 아님)
  - `Minimise`, `Minimised player`, `Close minimised player`(`Minimize` 또는 `Minimized` 아님)
  - `Auto-play is on`(하이픈 있음, `Autoplay is on` 아님)
  - `Enter full screen`(두 단어, `Enter fullscreen` 아님)
  - 동영상 작업 행에서는 `Ask`(`Ask Gemini` 아님)
  - Description 안의 날짜는 일-월-연도 형식입니다(예: `28 May 2024`).
- Description 시트 안에서 작업 행의 좋아요 수가 정확한 Description 시트 수치와 약간 다를 수 있습니다(`3,713 other people` 대 `3,712 likes`로 관찰). 정확한 수치가 요청되면 안정된 Description 시트 값을 보고합니다.
- **Chapters** 하위 시트 안에서 개별 챕터 행은 이름 없는 `view` 노드이므로 선택하기 전에 스크린샷을 찍습니다. `Close`로 Chapters를 닫을 때 시트 애니메이션 중 `not_found`로 잠시 실패할 수 있습니다. 스냅샷을 다시 읽고 `Close`를 다시 탭합니다. 첫 번째 `Close`는 role `image`(상위 Description 시트로 복귀)를 사용하고 두 번째 `Close`는 role `view`(플레이어로 복귀)를 사용합니다.

## 채널 가로 탭 넘침 및 재생목록 확인
- 여러 콘텐츠 유형이 있는 채널에서는 `com.google.android.youtube:id/tabs_bar`가 가로로 넘쳐(`Home`, `Videos`, `Shorts`, `Live`, `Podcasts`, `Courses`) `Playlists`가 오른쪽 화면 밖에 남을 수 있습니다.
- `tabs_bar` 바로 아래에서 가로로 스와이프하면 탭 스트립이 스크롤되지 않고 아래의 `ViewPager` 탭이 전환됩니다. 스크린샷에서 `tabs_bar`의 정확한 수직 중심을 찾고(1080x2362에서 화면 높이의 약 46%) `Playlists`가 접근성 트리에 나타날 때까지 그 스트립을 가로질러 왼쪽으로 스와이프합니다.
- 멤버십이 있는 채널에서는 `Videos` 탭이 평면적인 `Latest`, `Popular`, `Oldest` 칩 대신 `Latest` 드롭다운과 `Members only`, `Public` 필터 칩을 렌더링합니다.
- 열린 재생목록 안에서는 헤더 합계(예: `Playlist`, `2 videos`)를 각 동영상 행과 대조해 확인하고, 각 동영상 제목을 반복하는 `Action menu for <title>` 버튼은 무시합니다.

## 일시적인 SystemUI 포커스 탈취
- Realme UI / Android 16에서는 일시적인 `com.android.systemui` 창이 두 YouTube 호출 사이에 접근성 스냅샷을 잠깐 가로채 `stale_ref`나 예상치 못한 노드를 유발할 수 있습니다.
- 시스템 알림 내용은 절대 파싱하거나 보고하지 않습니다. 동작하기 전에 스냅샷 헤더가 `app=com.google.android.youtube`를 보고하는지 확인합니다. `com.android.systemui`로 표시되면 새 스냅샷을 찍고 시맨틱 선택자를 다시 시도합니다.
