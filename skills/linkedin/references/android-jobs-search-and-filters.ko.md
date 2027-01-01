# Android 채용 공고 검색, 필터, 지원 전 중단 지점

이 가이드는 사용자가 이미 로그인한 상태에서 LinkedIn Android 앱으로 여러 단계의 공개 채용 공고 검색을 수행할 때 사용합니다. 실제 Xiaomi Redmi Note 10(Android 12, 440 dpi의 1080x2400)에서 LinkedIn 4.1.1288을 실행하고 phone-cli로 확인했습니다.

선택자 참고: 이 파일은 이중 하이픈을 피하므로 플래그는 말로 설명합니다. 여기서 desc 선택자 또는 텍스트 선택자라고 하면 따옴표로 묶은 라벨을 `phone tap`의 desc 또는 text라는 긴 옵션에 전달합니다. res 선택자는 res라는 옵션을, ref 선택자는 seq 값과 함께 ref를, humanize 옵션은 `phone type`에 humanize를, amount 옵션은 `phone scroll`에 amount를 전달합니다.

## Home에서 Jobs 탭 열기

- LinkedIn 4.1.1288은 Post를 상단 바로 옮기고 다섯 탭의 슬림 하단 바를 사용합니다: `Home 1 of 5`, `Jobs 2 of 5`, `Network 3 of 5`, `Notifications 4 of 5`(읽지 않음 접미사 포함), `More 5 of 5`.
- Home에서 `phone snapshot`과 선택자 탭은 `home_bottom_bar`를 완전히 누락할 수 있습니다. 슬림 바의 높이가 40px 미만으로 측정되고 텍스트 라벨의 경계가 0일 수 있기 때문입니다. 테스트에서 텍스트 `Jobs`, desc `Jobs`, desc `Jobs 2 of 5`, res `com.linkedin.android:id/tab_jobs` 모두 `not_found`를 반환했습니다.
- Home 스냅샷에서 `Jobs 2 of 5`가 보이지 않으면 하단 바의 원시 경계를 확인하거나 스크린샷을 찍어 왼쪽에서 두 번째 탭을 탭합니다(3버튼 내비게이션이 있는 1080x2400 화면에서는 `(326, 2158)` 근처).
- Jobs에 도착한 뒤에는 바로 다시 스냅샷을 찍습니다. 다섯 개 하단 탭이 모두 트리에 나타나고, 상단 검색창 라벨이 `Search for people, jobs, posts, and more`에서 `Describe the job you want`로 바뀝니다.

## Compose AI bar로 채용 공고 검색하기

- Jobs 검색 화면은 `com.linkedin.android:id/sdui_compose_view`(`sdui:lazyColumn`) 안에 렌더링됩니다. 모든 행은 라벨이 없는 형제 버튼 뒤에 보이는 라벨을 `[occluded by eNN]`으로 표시하므로, 요약형 상호작용 스냅샷은 `Back`이나 `Clear` 같은 라벨을 누락합니다. 해당 라벨이 필요하면 전체 `phone snapshot`을 사용합니다.
- 이 화면의 스냅샷 ref는 턴 사이에 자주 오래됩니다(`stale_ref`). ref를 탭하기 전에 새 스냅샷을 읽거나, 이미 포커스가 있는 입력란에 ref 없이 입력합니다.
- 이 여러 줄 Compose `TextField`(`IME_ACTION_SEARCH`)에는 제출에 관한 함정이 세 가지 있습니다.
  1. `phone press enter`는 제출하지 않고 실제 개행 문자를 삽입합니다.
  2. Android `KEYCODE_SEARCH`를 보내거나 `phone type`의 제출 옵션을 사용해도 검색이 제출되지 않습니다.
  3. 기본 `phone type`은 보이는 텍스트를 채우지만, 소프트 키보드의 Search 아이콘을 탭하면 빨간 배너 `Searches must include letters`와 함께 실패합니다(전체 스냅샷에는 표시되고 요약형 상호작용 모드에서는 숨겨짐).
- 안정적인 흐름: desc `Describe the job you want`를 탭하고, 이전 텍스트를 지우고, humanize 옵션과 함께 `phone type "<query>"`를 실행해 실제 키 입력으로 Compose 상태를 갱신한 다음, 소프트 키보드 오른쪽 아래의 돋보기 Search 키를 탭합니다(1080x2400 화면에서는 `(990, 2180)` 근처. 키보드 레이아웃이나 높이가 다르면 스크린샷으로 확인).
- 4초 기다린 뒤 `sdui:lazyRow` 필터 바와 `sdui:lazyColumn` 결과 목록이 나타나는지 확인합니다.

## 필터 칩과 하단 시트

- 상단 필터 행(`sdui:lazyRow`)은 `All filters`, `Jobs`, `Filter by Date posted`, `Filter by Easy Apply` 같은 빠른 칩을 표시합니다. `Filter by Date posted`만 라벨을 `button`에 직접 두고, 다른 칩은 라벨이 없는 형제 `radio` 또는 `button` 위의 부모 `view`에 라벨을 둡니다.
- `Filter by Easy Apply` 같은 라디오 칩을 선택하면 `checked` 상태가 내부 `radio` 노드가 아니라 부모 `view`에 나타납니다.
- `Date posted`를 열면 `Past month`, `Past week`, `Past 24 hours`, `Reset` 버튼(값을 선택하기 전까지 비활성화), `Show results`가 표시됩니다. 옵션과 `Show results`에 대한 텍스트 탭이 동작합니다.
- `Past week`를 적용하면 세 가지가 동시에 바뀝니다.
  1. 칩 이름이 `Filter by Date posted`에서 `Filter by Past week`로 바뀝니다.
  2. 상단 검색창의 검색어 텍스트가 다시 쓰입니다(예: `posted in the past week` 추가).
  3. 칩 행이 오른쪽으로 약간 자동 스크롤되어 `All filters`가 왼쪽 가장자리 밖으로 밀리고 desc `All filters`가 `not_found`를 반환합니다.
- `All filters`에 다시 닿으려면 칩 행 안에서 왼쪽에서 오른쪽으로 스와이프하고(예: 1080x2400에서 400 ms로 `phone swipe 120 291 900 291`), 전체 스냅샷을 찍은 뒤 `view "All filters"` 바로 아래에 있는 라벨 없는 형제 `button` ref를 탭합니다.

## Jobs filters 시트 안

- `All filters` 시트의 제목은 `Jobs filters`이며 검색이 대화형이라고 안내합니다. 제안 체크박스, `Date posted` 라디오(`radio-checked` 또는 `radio-unchecked`), `Easy Apply`, `Under 10 applicants`, `In my network`, `Verified` 같은 토글이 나열됩니다.
- 모든 토글 행은 동일한 설명 `Tap to toggle setting`을 공유합니다. 항상 그 위의 행 라벨을 기준으로 삼고, 탭하기 전에 형제 `toggle-on` 또는 `toggle-off` 상태를 읽습니다.
- 시트 안에서 저장되지 않은 새 편집이 없으면 `Show results`는 `disabled` 컨테이너 안에 있지만, 텍스트 `Show results`로 `phone tap`을 실행하면 여전히 `ok`를 보고하고 시트는 열린 채로 남습니다. 부모 view가 `disabled`인지 확인하고, 변경 없이 나갈 때는 desc `Close sheet`를 탭하거나 Back을 누릅니다.

## 결과와 채용 공고 상세 안전하게 읽기

- 결과에는 고정된 `Location` 칩, 개수 줄(`99+ results` 또는 `93 results` 등), `How promoted jobs are ranked`와 `How AI search works` 안내가 표시됩니다. 보고하기 전에 해당 공고에 `Promoted` 표시가 있는지 확인합니다.
- 각 채용 공고 카드는 바깥 카드 `button` 안에 가려진 `Dismiss <title> job` 버튼을 중첩합니다. 항상 바깥 카드 버튼을 탭하고, 안쪽의 숨기기 컨트롤은 절대 탭하지 않습니다.
- 열린 채용 공고 상세 화면에서 `phone snapshot`은 `Easy Apply to this job`, `Save the job`, `About the job` 같은 전경 컨트롤 위에 배경 결과 목록을 잘못된 가림 요소(`[occluded by eNN]`)로 계속 트리에 남길 수 있습니다. `occluded`로 표시된 줄을 건너뛰지 말고 라벨로 해당 컨트롤을 찾습니다.
- 채용 공고 설명을 스크롤하려면 `phone scroll down`에 amount 옵션을 전달하거나 화면 중간 안에서 명시적 `phone swipe`를 사용합니다(예: 1080x2400에서 350 ms로 `540 1600`에서 `540 800`까지).
- `About the job` 위에 나타나는 Premium 업셀 카드는 무시합니다. 체험이나 구독을 절대 시작하지 않습니다.

## 필터 초기화 및 깔끔하게 나가기

1. 채용 공고 상세 페이지에서 `Back`을 눌러 필터가 적용된 결과 목록으로 돌아간 다음 `About the job`이 사라졌는지 확인합니다.
2. 칩 행을 왼쪽에서 오른쪽으로 스와이프해 `All filters`를 다시 불러오고 `Jobs filters`를 엽니다.
3. 텍스트 `Reset`을 탭합니다. 라디오가 `radio-unchecked`로, 토글이 `toggle-off`로 바뀌고, `Reset`이 `disabled`가 되고, `Show results`가 활성화되는지 확인합니다.
4. 텍스트 `Show results`를 탭해 초기화를 적용합니다. `Filter by Date posted`가 `Filter by Past week`를 대체하고 상단 검색 텍스트에서 추가된 필터 구문이 빠지는지 확인합니다.

## 권한 중단 지점

- `Easy Apply`, `Easy Apply to this job`, `Apply`, `Save the job`, `Dismiss <job>`, 또는 `Get job alerts for this search` 토글(`Tap to toggle setting`)을 탭하기 전에 멈춥니다.
- 작업에서 명시적으로 요청하지 않으면 `Messaging`, `My Network`, `Notifications`, 또는 개인 프로필을 열지 않습니다. 명시적인 사용자 확인 없이 지원, 게시, 연결, 팔로우, 메시지를 절대 제출하지 않습니다.
