# YouTube Android 검색, 필터 및 채널 정렬

Android 13의 YouTube 21.51.370에서 확인한 안내입니다. 채널 정렬, 제작자 재생목록, 재생 시간 필터는 같은 앱 버전이 설치된 Android 15의 Moto g64 5G에서도 추가로 확인했습니다.

## 검색 열기 및 검색어 입력
- 오른쪽 상단의 "Search" 라벨이 붙은 돋보기 아이콘을 탭합니다.
- 검색어 입력 상자는 `com.google.android.youtube:id/search_edit_text`이며 보통 포커스된 상태로 열립니다.
- 동적 추천 검색어 목록에서는 하단 바 근처의 일시적인 뷰 때문에 턴 사이에 스냅샷 시퀀스 번호가 올라가 오래된 참조(stale ref)가 거부될 수 있습니다. 웜(warm) 로컬 데몬을 사용할 때는 현재 시퀀스 번호로 포커스된 입력 상자에 입력하거나 리소스 ID 선택자를 우선 사용합니다.
- 이전 선택자 호출이 실패한 뒤 콜드 호출에서 포커스된 요소가 없다고 보고되면, 새 스냅샷을 확인해 검색어가 실제로 제출됐는지 점검합니다.
- 이미 검색 결과 페이지에 있을 때는 Back을 여러 번 누르지 말고 검색 상자 안의 "Clear"를 탭해 새 검색어를 입력합니다.

## 일반 검색 결과 선택
- 검색 결과 최상단에는 큰 Sponsored 카드(예: 상품 광고 또는 강의 광고)가 자주 배치되어 첫 일반 동영상과 공식 채널 카드를 아래로 밀어냅니다. 결과를 읽거나 탭하기 전에 Sponsored 카드를 지나치도록 스크롤합니다.
- 결과 카드의 접근성 설명은 제목, 재생 시간, 채널 이름, 조회수, 업로드 경과 시간, "play video"를 하나의 긴 문자열로 합쳐 놓습니다. 동영상 제목만 넘기는 정확 일치 검색은 실패하므로 현재 시퀀스 번호의 스냅샷 참조(ref)로 탭하거나 전체 설명 문자열을 전달합니다.

## Search filters 대화상자
툴바를 먼저 확인합니다. Samsung SM-X115 태블릿(Android 14, YouTube 21.51.370, 세로 800 × 1340)에서는 결과 툴바에 **Filter** 버튼과 **More options** 이미지가 함께 표시됐습니다. **Filter**를 바로 탭하고 **Search filters**와 **Type**이 나타나면 3단계부터 계속합니다. 팝업에 **Help and feedback**만 보이면 Back으로 닫고 툴바를 다시 확인합니다. Home 피드의 "filters" 뷰는 무관합니다.

1. 전용 Filter 버튼이 없으면 결과 페이지 툴바 오른쪽 상단의 "More options"를 탭합니다(Sponsored 카드에도 "More options" 메뉴 버튼이 있으면 첫 번째 항목을 사용합니다). "Search filters"와 "Help & feedback"이 있는 작은 팝업이 열립니다.
2. 팝업 스냅샷에 처음에 루트 뷰 하나만 보이면 잠시 기다린 뒤 "Search filters"를 탭합니다.
3. Search filters 대화상자에는 네 개의 드롭다운 스피너와 Features 칩 그리드가 있습니다.
   - Type (`com.google.android.youtube:id/spinner_0`): `All`, `Videos`, `Shorts`, `Channels`, `Playlists`, `Movies`. 단수 `Video`가 아니라 복수형 `Videos`입니다.
   - Duration (`com.google.android.youtube:id/spinner_1`): `Any`, `Under 3 minutes`, `3 - 20 minutes`, `Over 20 minutes`.
   - Upload date (`com.google.android.youtube:id/spinner_2`): `Anytime`, `Today`, `This week`, `This month`, `This year`.
   - Prioritize (`com.google.android.youtube:id/spinner_3`): `Relevance`, `Popularity`. YouTube는 정렬 기준을 `Prioritize`로 표시하며 조회수 기준 정렬은 `View count`가 아니라 `Popularity`입니다.
   - Features (`com.google.android.youtube:id/dialog_clouds`): `Live`, `4K`, `HD`, `Subtitles/CC`, `Creative Commons`, `360°`, `VR180`, `3D`, `HDR`, `Location`, `Purchased`. 각 칩은 텍스트 라벨 바로 앞에 이름 없는 버튼 형제 노드를 가집니다.
   - 현재 화면에 표시된 정확한 라벨을 따릅니다. Android 15의 YouTube 21.51.370에서는 `Any time`이 표시됐고, 3분에서 20분 범위는 숫자 사이에 공백 없이 U+2013 문자가 놓여 있었습니다. 탭하기 전에 Duration 옆의 현재 값을 읽습니다. 이전 선택이 남아 있을 수 있습니다. 이미 요청한 값과 같다면 Apply를 탭하고 결과를 확인합니다. 아니라면 현재 값을 열어 요청한 범위를 선택합니다. 기본값일 때는 `Any`를 정확히 일치시킵니다. `Any time`은 Upload date에 속하기 때문입니다.
4. 스피너 드롭다운에서 항목을 선택하면 드롭다운이 자동으로 닫히고 Search filters 대화상자로 돌아갑니다. 항목을 고른 뒤 Back을 누르면 적용되지 않고 Search filters 대화상자 전체가 닫히므로 Back을 누르지 않습니다.
5. 팝업 메뉴와 대화상자는 스냅샷 헤더에 물리 화면 크기 대신 창 범위 크기를 보고합니다. 드롭다운 메뉴 안에서 텍스트 선택자가 유효한 영역이 없다고 보고하면 현재 시퀀스 번호의 스냅샷 참조(ref)로 항목을 탭합니다.
6. 설정을 마쳤으면 "Apply"를 탭하고, 변경 사항을 취소하려면 "Cancel"을 탭합니다.

재생 시간 필터를 적용한 뒤에는 광고를 지나 일반 결과의 재생 시간을 읽습니다. 예를 들어 19:39는 3분에서 20분 범위에 해당합니다. 확인한 결과 수를 보고합니다.

## 채널 페이지 및 Videos 탭 정렬
- 채널 이름을 검색하고 상단 Sponsored 카드를 지나 스크롤한 뒤 개별 동영상이 아닌 공식 채널 카드를 탭해 채널 페이지를 엽니다.
- 구독자 수와 동영상 수는 접근성 트리에서 읽고, @handle이 이름 없는 뷰 노드로 렌더링될 수 있으므로 @handle이 필요하면 스크린샷을 찍습니다.
- 동영상 결과에서 별도로 표시되는 `Go to channel <creator>` 설명을 찾습니다. 탭한 뒤 탭을 선택하기 전에 채널 제목을 확인합니다.
- Lusor direct 모드에서는 화면이 최상위 설명으로 Videos 탭과 정렬 칩을 노출할 때 그 설명을 사용합니다. 예를 들어 `{"type":"tap","desc":"Popular"}`는 텍스트 조회가 실패한 Android 15의 YouTube 21.51.370에서 동작했습니다. 이어서 `{"type":"state"}`로 새 목록을 읽습니다.
- Videos 탭의 정렬 칩은 `Latest`, `Popular`, `Oldest`입니다. 압축 스냅샷은 이 칩들의 선택 상태를 노출하지 않으므로 `Popular`를 탭한 뒤 최상단 동영상의 새 스냅샷으로 순서가 바뀌었는지 확인합니다.
- 최상단 동영상의 결합된 접근성 설명에서 제목, 재생 시간, 조회수, 업로드 경과 시간을 읽습니다.

## Android에서 제작자 재생목록 확인

1. 채널 제목을 확인하고 채널 탭 줄에서 `Playlists`를 엽니다. 탭 줄은 가로로 이동할 수 있습니다. 행을 선택하기 전에 화면을 다시 읽습니다.
2. 행 유형, 제목, 제작자를 확인합니다. 첫 Playlist 앞에 Course가 올 수 있습니다. 예를 들어 확인한 행은 `Playlist - Mini Python Projects! - Tech With Tim - 2 videos`였습니다. 개수는 바뀔 수 있으므로 현재 행 참조(ref) 또는 전체 설명을 사용합니다.
3. 재생목록을 열어 제목, 작성자 정보, 동영상 수를 행과 비교합니다. 서로 다르면 채널로 돌아가 목록을 새로 고친 뒤 보고합니다.
4. 헤더 아래의 동영상 행을 읽습니다. 제목을 반복하는 작업 메뉴는 무시합니다. 두 업로드가 같은 제목을 공유해도 서로 다른 행을 셉니다. 목록이 길다면 표시된 전체 개수와 직접 확인한 항목을 구분합니다.
5. 읽기 전용 요청에서는 `Save playlist`와 재생 컨트롤을 건드리지 않습니다.

## Android 태블릿에서 읽기 전용 채널 및 재생목록 확인

화면이 바뀔 때마다 새 전체 스냅샷을 사용합니다. 컨트롤은 현재 행 안에서 찾습니다. 숫자 참조는 화면마다 달라집니다.

1. YouTube 앱에서 시작합니다. 공개 결과 URL은 브라우저를 열 수 있습니다. Search를 사용해 채널 이름을 입력하고 Enter를 누릅니다. 위의 툴바 분기를 따릅니다. Type에서 현재 값을 열고 Channels를 선택한 뒤 적용하기 전에 대화상자에 Channels가 표시되는지 확인합니다. 결과가 채널 카드로 바뀌었는지 확인합니다.
2. 제작자 전체 이름을 일치시킵니다. 확인한 태블릿에서는 각 카드에 일반적인 Go to channel 이미지와 View Channel 컨트롤이 있었습니다. 그 사이의 Subscribe 라벨이 제작자를 식별했습니다. NASA의 경우 "Subscribe to NASA."와 "Subscribe to NASA Goddard."를 구분합니다. 일치하는 카드의 View Channel만 탭합니다. 목적지에서 "NASA, verified"를 확인합니다. 카드 경계가 애매하면 멈춥니다.
3. Videos 버튼을 선택하고 선택 상태인지 확인합니다. 제목 하나를 기록하고 Popular를 탭한 뒤 보이는 제목을 비교합니다. 정렬 라벨만으로는 활성 순서를 알 수 없었습니다. 재생을 시작하지 않고 같은 결과 안에서 요청한 제목과 재생 시간을 찾습니다. 목록이 그대로이고 선택 상태가 노출되지 않으면 정렬을 확인할 수 없다고 보고합니다.
4. 메타데이터나 메뉴 확인을 위해 Playlists를 선택하고 Latest 목록을 살펴봅니다. 재생목록 제목, 제작자, 개수를 함께 읽습니다. 다음 재생목록보다 앞에서 해당 행 안의 Action menu를 찾습니다. 전역 첫 번째 항목을 선택하지 않습니다. 저장 가능 여부를 확인하라는 요청이면 시트에서 Save to library를 읽은 뒤 Back을 한 번 누르고 같은 행이 보이는지, 시트가 닫혔는지 확인합니다. 시트의 어떤 작업도 선택하지 않습니다. 이 확인은 제공되는 작업과 표시된 개수만 확인합니다. 개별 항목을 살펴보려면 위의 제작자 재생목록 절차를 사용합니다.
