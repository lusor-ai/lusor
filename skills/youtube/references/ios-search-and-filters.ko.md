# YouTube iOS 검색, 필터 및 탐색

실제 iPhone 13, iOS 27.2.1에서 `phone-cli` 0.7.7의 Xcode 없이 동작하는 네이티브 드라이버로 USB 연결 상태에서 확인했습니다.

## 하단 피벗 바 및 대화형 스냅샷
- 이 iOS 빌드의 플로팅 하단 피벗 바에는 `Home` (`id.ui.pivotbar.FEwhat_to_watch.button`), `Shorts` (`id.ui.pivotbar.FEshorts.button`), `Create` (`id.ui.pivotbar.FEuploads.button`), `You` (`id.ui.pivotbar.FElibrary.button`) 네 개의 탭이 표시됩니다. 이 바에는 별도의 Subscriptions 탭이 없습니다.
- **대화형 필터 함정:** YouTube는 네 개의 피벗 바 탭을 모두 `Button`이 아니라 `StaticText` 클래스와 `text` 역할로 노출합니다. 따라서 대화형 전용(interactive-only) 스냅샷은 현재 선택된 탭(`Home`)만 유지하고 `Shorts`, `Create`, `You`를 버립니다. 탭을 전환해야 할 때는 대화형 필터 없이 전체 스냅샷을 찍습니다.
- 플로팅 하단 바는 하단 검색 결과 카드의 아래쪽 절반과 시각적으로 겹칩니다. 결과 행을 탭하기 전에 `390x844` 화면 기준으로 대상 영역 전체가 `y=750`보다 위에 있는지 확인합니다.

## 검색 열기 및 검색어 입력
- 오른쪽 상단의 `Search`를 탭합니다(Shorts에서는 `Ask`와 리소스 ID `id.elements.button`을 공유하므로 라벨 또는 최신 스냅샷 참조와 시퀀스 번호로 일치시킵니다).
- 검색 상자는 `id.navigation.search.text_field`(`SearchField`, 자리 표시자 `Search YouTube`)이며, `Clear search` 라벨이 붙은 `id.search.cleartext.button`으로 지웁니다(`Clear`가 아님).
- 입력하는 동안 대화형 전용 스냅샷의 요소 참조는 키보드 키가 중간 인덱스를 차지하므로 연속적이지 않을 수 있습니다. 항상 최신 스냅샷의 참조와 시퀀스 번호로 대상을 지정합니다.
- **여러 단어 검색어 입력 검증:** submit이 켜진 콜드 호출 한 번에서 `type`은 `10.6 s` 뒤 성공을 반환했지만 모든 공백을 누락시켰습니다(`rustprogrammingtutorial`로 입력되어 YouTube가 `Showing results for rust programming tutorial, Search instead for rustprogrammingtutorial`을 표시함). 이후 실행에서는 공백이 유지됐습니다. 여러 단어 검색어를 입력한 뒤 다음 스냅샷에서 `SearchField` 값을 확인하고, 공백이 누락됐다면 지우고 다시 입력합니다.
- **입력 직후의 일시적인 접근성 저하:** 자동완성이 갱신되는 동안 입력한 직후에는 트리 읽기(`read: "tree"`)가 `Back`, `Search YouTube`, `Clear search`, 키보드 키를 포함한 모든 보이는 노드를 리소스 ID 없이 `StaticText`로 일시적으로 반환할 수 있습니다. 잠시 안정화된 뒤 새 스냅샷을 찍으면 정상적인 `Button`, `SearchField`, `Key` 클래스와 리소스 ID가 복원됩니다.

## 결과 및 더보기 컨트롤
- 결과 페이지의 상단 바에는 `Back` (`id.ui.browse.back.button`), `Search YouTube` (`id.navigation.search.text_field`), `Clear search` (`id.search.cleartext.button`), `Voice Search`, `More actions` (`id.settings.overflow.button`, iOS에서는 `More options`가 아니라 `More actions` 라벨)가 노출됩니다.
- 일반 동영상 결과 카드는 리소스 ID `eml.vwc`를 사용하며 제목, 재생 시간, 채널 이름, 조회수, 업로드 경과 시간을 하나의 설명 문자열로 합칩니다. 정확한 제목 일치 대신 참조(ref)와 현재 시퀀스 번호로 탭합니다.
- Shorts 그리드 항목은 `short-item-index-0`, `short-item-index-1` 형식을 사용합니다.
- 개별 동영상 카드의 점 세 개 더보기 메뉴는 접근성 노드 없이 시각적으로만 그려집니다.

## Search filters (전체 화면 목록, Apply 버튼 없음)
1. 결과 바 오른쪽 상단의 `More actions` (`id.settings.overflow.button`)를 탭합니다. 팝업에는 일시적인 숫자 리소스 ID(`36`, `22`)를 가진 `Search filters`와 `Help & feedback`이 표시됩니다. 숫자 ID가 아니라 라벨 텍스트로 일치시킵니다.
2. `Search filters`를 탭합니다. `Apply`와 `Cancel`이 있는 Android의 드롭다운 스피너 대화상자와 달리, iOS는 `Type`, `Duration`, `Upload date`, `Prioritize`, `Features`가 있는 **전체 화면의 평면 스크롤 목록**을 엽니다.
3. 모든 옵션은 직접 버튼(`Button`) 행이며, 활성 선택 항목에 `selected: true`가 붙습니다.
   - Type: `All`, `Videos`, `Shorts`, `Channels`, `Playlists`, `Movies`
   - Duration: `Any`, `Under 3 minutes`, `3 - 20 minutes` (iOS에서는 ASCII 하이픈을 사용), `Over 20 minutes`
   - Upload date: `Anytime`, `Today`, `This week`, `This month`, `This year`
   - Prioritize: `Relevance`, `Popularity`
   - Features: `Live`, `4K`, `HD`, `Subtitles/CC`, `Creative Commons`, `360°`, `VR180`, `3D`, `HDR`, `Location`, `Purchased`
4. **고정 헤더 가림:** `Prioritize`와 `Features`까지 아래로 스크롤하면 `This year` (`y=66`) 같은 스크롤된 행이 고정된 `Search filters` 헤더(`y=45..93`) 아래에 접근성 트리로 남아 있습니다. 탭하기 전에 행의 상단 가장자리가 `y=93` 아래에 있는지 확인합니다.
5. **`Apply` 버튼은 없습니다.** `Back` (`id.ui.browse.back.button`)을 탭하면 선택한 설정이 적용된 상태로 결과로 돌아갑니다.
6. 돌아온 뒤 `y=99..131` 근처에 가로 필터 칩 줄(`All`, `Unwatched`, `Watched`, `Videos`, `Recently uploaded`)이 나타납니다. `Type: Videos`를 적용한 뒤에도 `All`이 시각적으로 강조된 상태로 남을 수 있으므로, 칩 강조가 아니라 동영상 재생 시간과 카드 유형으로 결과를 직접 확인합니다.
