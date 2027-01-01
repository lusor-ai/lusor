# YouTube Android Shorts (읽기 전용)

실제 Samsung SM-A536E, Android 16, YouTube 21.51.370에서 확인했습니다.

## Short 시작하기
- 로그인된 상태에서 `Shorts` 탭을 탭합니다. 나중에 이 탭으로 돌아오면 새 Short를 시작하는 대신 이전에 보던 Short가 이어질 수 있습니다.
- Incognito에서는 Shorts 탭에 동영상이 없습니다. `Recommendations are off`라고 표시되고 `Turn off Incognito`를 제안합니다. 그 버튼을 탭하지 않습니다. 대신 Search에서 Short를 엽니다.
- Search에서 검색어를 제출하고 결과 그리드에서 카드를 고릅니다. 이 카드의 제목, 채널, 조회수는 이름 없는 뷰 노드이므로 hybrid 읽기나 스크린샷으로 읽은 다음 카드의 그림을 탭합니다. `Sponsored`로 표시된 카드는 건너뜁니다.
- 결과 페이지에서 `Shorts`라는 라벨이 붙은 요소는 하단 탭이지 필터가 아닙니다. 이를 탭하면 결과 화면을 벗어납니다.
- 새 스냅샷에 `Pause video` 또는 `Play video`와 `0 minutes 5 seconds of 0 minutes 24 seconds` 같은 슬라이더가 표시되면 Short가 열린 것입니다.

## 현재 Short 읽기
- 접근성 트리는 플레이어 컨트롤의 이름만 지정합니다. `Pause video` 또는 `Play video`, `Next Video`, `Previous Video`, `Search`, `More actions`, 시간 슬라이더입니다. 좋아요, 댓글, 저장 수치, @handle, Subscribe, 캡션은 이름 없는 뷰 노드입니다.
- 수치, @handle, Subscribe를 텍스트로 얻으려면 `read`를 `hybrid`로 설정한 스냅샷인 hybrid 읽기를 사용합니다. hybrid 읽기를 사용할 수 없으면 스크린샷을 사용합니다.
- 오른쪽 레일은 위에서 아래로 Like, Comments, Save, Share, Remix 순입니다. 숨겨진 수치는 숫자 대신 단어로 표시됩니다. 예를 들어 댓글 수가 830으로 표시될 때 그 위의 Like는 숫자 대신 `Like`로 표시되므로, 각 값은 숫자를 세지 말고 레일에서의 위치로 맞춥니다.
- hybrid 읽기에서 캡션이 빠지거나 나뉠 수 있고 동영상 안의 텍스트도 함께 읽힙니다. 설명 시트나 스크린샷에서 캡션을 확인합니다.

## Short 간 이동
- 로그인된 상태에서 위로 스와이프하면 다음 Short로, 아래로 스와이프하면 이전 Short로 이동합니다.
- Incognito에는 다음 Short가 없습니다. 위로 스와이프하면 ok가 보고되지만 `Recommendations are off` 페이지로 이동합니다. Short에서 Back을 눌러 결과 그리드로 돌아간 뒤 다른 카드를 엽니다. 이미 스와이프했다면 `Home`을 탭하고 다시 검색합니다.
- `Next Video` 라벨에 의존하지 않습니다. 플레이어 오버레이가 이를 가리고 스냅샷에는 `[occluded by eN]`으로 표시됩니다. Incognito에서는 이를 탭해도 ok가 보고되지만 같은 Short가 일시정지만 됩니다. [phone-cli issue 50](https://github.com/lusor-ai/phone-cli/issues/50)에서 이런 종류의 탭을 다룹니다.
- 이동할 때마다 새 Short를 보고하기 전에 슬라이더의 전체 시간이나 @handle이 바뀌었는지 확인합니다.

## 댓글
1. hybrid 읽기를 한 뒤 오른쪽 레일에서 두 번째 항목인 말풍선 아래의 값을 찾습니다. Like 바로 아래, Save 바로 위입니다. Like 수치가 숨겨져 있으면 첫 번째 숫자가 이미 댓글 수입니다. 레일이 불분명하면 스크린샷을 확인한 뒤 그 값을 탭합니다.
2. 트리에 `Comments. 5.5k` 같은 헤더가 표시되면 시트가 열린 것입니다. 레일에는 `5,544`처럼 더 긴 수치가 표시됩니다.
3. 댓글 본문은 이름 없는 뷰 노드이므로 hybrid 읽기나 스크린샷으로 읽습니다. `Like this comment along with 32k other people` 라벨에 좋아요 수가 들어 있습니다.
4. `Close`를 탭하거나 Back을 한 번 누릅니다. 같은 Short가 열린 상태로 남습니다.

## 정확한 조회수, 좋아요, 날짜
1. `More actions`를 탭한 다음 `Description`을 탭합니다. 같은 메뉴에 Clear screen, Captions, Quality, Report, Send feedback이 있습니다.
2. 설명 시트에는 `44,466,698 views`, `453 thousand likes`, `6 Jun 2026` 같은 라벨과 전체 제목, 설명이 있습니다. 레일의 짧은 숫자보다 이 값을 우선합니다.
3. `Close`를 탭하거나 Back을 한 번 눌러 Short로 돌아갑니다.

## 나가기 및 권한 확인
- 열린 시트가 없을 때 Back을 누르면 Short를 벗어납니다. Shorts 탭에서는 Home으로, Search 결과에서는 결과 화면으로 돌아갑니다.
- Like, Dislike, Save, Share, Remix, Subscribe, Report 또는 `Comment...` 상자를 탭하기 전에 사용자에게 확인합니다.
- 댓글 작성자의 핸들을 로그나 보고서에 복사하지 않습니다.
