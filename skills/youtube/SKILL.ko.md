---
name: youtube
description: Android와 iPhone용 YouTube 앱에서 동영상, 채널, 설명, 댓글, 플레이어 설정, Shorts 상세 정보를 검색하고 읽습니다. 동영상이나 채널, 제작자 재생목록 찾기, 검색 필터 적용, 제목·조회수·좋아요·업로드 날짜·챕터·스크립트·댓글 읽기, 플레이어 화질·재생 속도 확인, Shorts 탐색, 구독 목록 확인에 사용합니다.
keywords: [youtube, video, shorts, channel, subscribe, subscriptions, views, likes, comments, chapters, transcript, search filters, playlist, search youtube, 유튜브, 동영상, 쇼츠, 채널, 구독, 조회수, 댓글, 챕터, 스크립트, 검색 필터]
platform: [android, ios]
app_package: com.google.android.youtube
bundle_id: com.google.ios.youtube
---

# YouTube

## 앱 실행 및 이동
- Android에서는 `phone_open({app: "com.google.android.youtube"})`, iPhone에서는 `phone_open({app: "com.google.ios.youtube"})`로 앱을 엽니다.
- 하단 바에는 Home, Shorts, Create 버튼(+), Subscriptions, You가 있습니다. 최신 Android 16 빌드(YouTube 21.51.370)에서는 하단 바에 4개 탭(Home, Shorts, Create, You)이 표시되고 Subscriptions는 상단 가로 바의 "Subs"로 이동합니다. 위치가 아니라 라벨로 탭을 선택합니다.
- 검색은 오른쪽 상단의 돋보기 아이콘입니다. 검색어를 입력하고 Enter를 누릅니다.
- Android에서는 태블릿의 Filter 버튼과 읽기 전용 재생목록 메뉴 확인 방법을 위해, 그리고 검색 필터를 적용하거나, Sponsored 결과를 건너뛰거나, 채널의 Videos 탭을 정렬하거나, 제작자 재생목록의 내용을 확인하기 전에 [references/android-search-and-filters.ko.md](references/android-search-and-filters.ko.md)를 읽습니다.
- iPhone에서 4개 탭 피벗 바, Apply 버튼이 없는 전체 화면 Search filters, 입력 후 공백 누락 검증, 일시적인 접근성 라벨 저하를 확인하기 전에 [references/ios-search-and-filters.ko.md](references/ios-search-and-filters.ko.md)를 읽습니다.
- You 탭에는 시청 기록, 재생목록, Watch later, 계정 전환기가 있습니다.

## 동영상 시청
- 결과의 썸네일이나 제목을 탭해 플레이어를 엽니다. Android 21.51.x에서는 제목 아래에 @handle, 축약 조회수, 좋아요, 업로드 경과 시간, "more"가 한 줄로 배치되고, 그 아래 채널 행에 Subscribe, 엄지 위, Dislike, Share, Ask Gemini(en-IN 등 일부 로케일에서는 "Ask"로 표시), 더보기 메뉴 "More actions"(Save는 "More actions" 안에 있음)가 이어집니다.
- 메타데이터 줄의 "more"를 탭하면 정확한 날짜, 조회수, 좋아요 수, 챕터, 스크립트가 포함된 전체 설명 시트가 열립니다.
- 댓글은 작업 버튼 행 아래에 전체 댓글 수가 표시되는 접힌 미리보기 카드로 놓입니다.
- 동영상을 한 번 탭하면 컨트롤이 나타납니다. 중앙에 재생/일시정지, 하단에 탐색 막대와 시간, 오른쪽 하단에 전체 화면, 화질·속도·자막용 설정 톱니바퀴(Android에서는 "More options" 라벨)가 표시됩니다. 컨트롤은 몇 초 뒤 다시 숨겨집니다.
- 플레이어를 아래로 스와이프하면 미니 플레이어로 축소됩니다. 미니 플레이어를 탭하면 다시 열리고, "Close minimized player" (X)를 탭하면 닫힙니다.
- Android에서 설명 시트를 펼치거나 Chapters, Show transcript를 열거나 자동으로 숨겨지는 플레이어 Settings 시트를 열기 전에 [references/android-description-and-player.ko.md](references/android-description-and-player.ko.md)를 읽습니다.
- Android에서 접근성 출력이 화면과 다를 때 콜드 CLI 복구, 검증된 미디어 키 재생, 라벨이 없는 챕터 선택, 스크림 가림, 채널 탭 및 스크립트 탐색에 [references/android-cli-reliability.ko.md](references/android-cli-reliability.ko.md)를 사용합니다.
- Android에서 댓글을 정렬하거나 답글 스레드를 펼치기 전에 [references/android-comments.ko.md](references/android-comments.ko.md)를 읽습니다.
- Android 16 또는 en-IN/en-GB 로케일에서는 라벨이 없는 2열 Shorts 검색 그리드, 중첩된 Quality·Playback speed 시트, 가로로 넘치는 채널 탭, 현지화된 버튼 라벨을 처리하기 전에 [references/android-16-stress-and-nested-sheets.ko.md](references/android-16-stress-and-nested-sheets.ko.md)를 읽습니다.
- iPhone에서 이름 없는 Subscribe 버튼 함정, 웜 데몬 오버레이 캡처, 고정 푸터 가림, Transcript 한 번 탭 Close, Comments 정렬, 미니 플레이어, Shorts 컨트롤을 확인하기 전에 [references/ios-player-comments-and-shorts.ko.md](references/ios-player-comments-and-shorts.ko.md)를 읽습니다.

## 광고
- 광고에는 "Sponsored" 또는 "Ad"와 카운트다운이 표시됩니다. 오른쪽 하단에 "Skip" 또는 "Skip ad"가 나타나면 탭합니다. Android 21.51.x에서는 두 개의 겹치는 "Skip ad" 접근성 노드가 버튼 영역을 공유하므로 인덱스 또는 리소스 ID로 첫 번째 항목을 선택합니다. 건너뛰기 버튼이 없으면 광고가 끝날 때까지 기다립니다.
- 검색 결과는 일반 동영상과 채널 카드 위에 Sponsored 카드를 자주 배치합니다. 첫 일반 결과를 선택하기 전에 Sponsored 카드를 지나치도록 스크롤합니다.
- 광고 자체 링크, "Sign up" 카드, "Visit advertiser" 버튼은 절대 탭하지 않습니다.

## Shorts
- 각 Short는 화면 전체를 채웁니다. 위로 스와이프하면 다음 영상으로, 아래로 스와이프하면 이전 영상으로 이동합니다.
- 왼쪽 하단: 채널 아바타, @handle, Subscribe 버튼, 그 아래 줄에 제목이나 캡션이 표시됩니다. 맨 아래 사운드 출처는 캡션이 아닙니다.
- 오른쪽 레일(위에서 아래로): 좋아요 수가 붙은 엄지 위, Dislike, 댓글 수가 붙은 말풍선, Share, Remix 순입니다. 숫자 대신 "Like"나 "Comment"로 적힌 버튼은 표시된 수치가 없다는 뜻입니다.
- 재생 중인 Short의 접근성 라벨은 비어 있거나 이전 상태일 수 있습니다. 현재 Short의 스크린샷에서 핸들, 캡션, 수치를 읽습니다.
- Android에서는 Search 또는 Incognito에서 Short를 열거나, Short의 수치를 읽거나, 댓글이나 설명을 열기 전에 [references/android-shorts.ko.md](references/android-shorts.ko.md)를 읽습니다.

## 팝업 및 권한 확인
- YouTube 로그인 프롬프트: 사용자 계정이 필요한 작업이 아니면 닫거나 "Not now"를 탭합니다. 계정이 필요하면 멈추고 사용자에게 확인합니다.
- 알림 권한 요청: "No thanks" 또는 Don't allow를 탭합니다.
- "Turn on accessibility controls for the video player?" 밀바(Android에서 접근성 도우미가 연결되면 표시됨): "Dismiss"를 탭합니다. 사용자가 YouTube 접근성 설정 변경을 요청하지 않았다면 "SETTINGS"를 절대 탭하지 않습니다.
- YouTube Premium 제안: "No thanks"를 탭하거나 닫습니다. 체험이나 구독을 절대 시작하지 않습니다.
- 개인정보 보호 또는 약관 화면("Before you continue to YouTube"): 멈추고 사용자에게 확인합니다.
- 좋아요, 싫어요, 구독, 알림 켜기, 댓글 작성, 답글, 공유, 저장, 재생·계정 설정 변경을 수행하기 전에 반드시 사용자에게 확인합니다.

## 참고 가이드
- [references/android-search-and-filters.ko.md](references/android-search-and-filters.ko.md): Android의 검색 입력 주의사항, Search filters 드롭다운 정확 라벨, Sponsored 결과 처리, 채널 정렬 및 재생목록 확인 안내입니다.
- [references/android-description-and-player.ko.md](references/android-description-and-player.ko.md): Android의 설명 시트 고정 푸터 가림 현상, Chapters 및 Show transcript 접근, 자동 숨김 플레이어 컨트롤, Settings 시트 라벨, 미니 플레이어 제어 안내입니다.
- [references/android-cli-reliability.ko.md](references/android-cli-reliability.ko.md): 라이브 선택자, 전체 스냅샷, 광고를 고려한 재생 검증, 보이지만 라벨이 없는 챕터 행, 명시적 패널 닫기, 읽기 전용 채널 탐색에 관한 Android 에뮬레이터 및 실제 기기 결과입니다.
- [references/android-comments.ko.md](references/android-comments.ko.md): Android의 접힌 댓글 수 확인, Top 및 Newest 정렬, 이름 없는 답글 토글, 읽기 전용 시트 닫기 안내입니다.
- [references/android-shorts.ko.md](references/android-shorts.ko.md): Android에서 Search 또는 Incognito로 Short 시작하기, 이름 없는 수치 읽기, 가려진 Next Video 컨트롤, 댓글 및 정확한 통계 안내입니다.
- [references/android-16-stress-and-nested-sheets.ko.md](references/android-16-stress-and-nested-sheets.ko.md): 라벨이 없는 2열 Shorts 검색 그리드, Clear 후 필터 초기화, 중첩된 Quality·Playback speed 시트, en-IN/en-GB 라벨 차이, 채널 탭 넘침, SystemUI 포커스 복구에 관한 Android 16 실제 기기 결과입니다.
- [references/ios-search-and-filters.ko.md](references/ios-search-and-filters.ko.md): iPhone의 4개 탭 피벗 바, Apply 버튼이 없는 전체 화면 Search filters, 여러 단어 입력 검증, 일시적인 접근성 저하 안내입니다.
- [references/ios-player-comments-and-shorts.ko.md](references/ios-player-comments-and-shorts.ko.md): iPhone의 이름 없는 Subscribe 안전 함정, 웜 데몬 오버레이 캡처, 프리롤 광고 패널, 고정 푸터 가림, Transcript 한 번 탭 Close, Comments 정렬 상태, 미니 플레이어, Shorts 안내입니다.

## 보고 전 확인
화면에 표시된 수치 그대로(예: 1.2M views 또는 114,068 views) 해당 동영상 제목 또는 Short 핸들과 함께 보고합니다. 애니메이션 중인 시트 내부에서 하위 텍스트 노드가 접근성 설명과 다르면 안정화된 스크린샷 또는 전체 설명 라벨을 우선 사용합니다.
