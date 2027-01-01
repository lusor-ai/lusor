# Android Gmail: 검색, 서랍, Compose

실제 Samsung Galaxy M32(`SM-M325F`, Android 13 / One UI 5.1)에서 Gmail `2026.11.02.1015914183.Release`(`versionCode` `66160149`)와 `phone-cli 0.7.7`으로 확인했습니다.

## 검색창과 필터 칩
- 받은편지함에서 검색창 입력(`com.google.android.gm:id/open_search`)과 내부 텍스트 라벨(`open_search_bar_text_view`)은 `text`와 `content-desc`가 **비어** 있습니다. Gmail `2026.11.02`에서는 `"Search in mail"` 매칭이 not found로 실패합니다. 대신 리소스 ID로 `com.google.android.gm:id/open_search`(또는 `open_search_container`)를 탭합니다.
- 펼친 검색 오버레이(`open_search_view`) 안에서 `open_search_view_edit_text`도 텍스트와 설명이 비어 있고, 왼쪽 위 종료 버튼은 **`Back`**(설명 `"Back"`), 오른쪽에는 **`Start voice search`**가 있습니다.
- 검색 입력 아래 필터 칩(**`Labels`**, **`From`**, **`To`**, **`Attachment`**)은 텍스트로 매칭되는 실제 `button` 역할입니다.
- 검색어를 제출하면 헤더가 다시 `open_search`로 접히며 검색어 문자열을 담고, **`Clear search text`**(`open_search_bar_clear_button`)와 **`Navigate up`**(설명 `"Navigate up"`, `"Back"` 아님)이 함께 표시됩니다.
- 결과가 없으면 `"Try a different search"`를 표시합니다.

## 탐색 서랍과 탭 통과 함정
- 검색 결과에서 **`Navigate up`**을 탭한 직후 툴바가 안정화되는 동안 **`Open navigation drawer`**를 탭하면 `invalid_frame`(사용 가능한 경계 없음)으로 실패할 수 있습니다. 서랍을 열기 전에 새 스냅샷을 찍습니다.
- 서랍 항목(`hub_drawer_label_container`)은 컨테이너 설명에 읽지 않은/새 개수를 노출합니다. 예: `"Primary, 66"`, `"Promotions, 18 new"`, `"Updates, 31 new"`, `"All mail, 129"`.
- 접힌 화면 위쪽에서 확인된 섹션: **Primary**, **Promotions**, **Social**, **Updates**, 다음으로 **All labels**(**Starred**, **Snoozed**, **Important**, **Purchases**, **Sent**, **Scheduled**, **Outbox**, **Drafts**, **All mail**, **Spam**). **Settings**는 1080x2400 화면에서 **Spam** 아래 접힌 영역에 있으므로 왼쪽 서랍 안을 스크롤해야 닿습니다.
- **서랍 열린 상태의 탭 통과:** 스냅샷은 열린 서랍에 가려진 받은편지함 컨트롤(예: **`Compose`**)을 가려짐으로 표시하지 않습니다. 서랍이 열린 상태에서 `"Compose"`를 탭하면 성공(`rc=0`)으로 보고하지만 실제로는 아래에 있는 서랍 행을 눌러(예: **Drafts** 열기) 버립니다. 받은편지함 컨트롤을 탭하기 전에 서랍이 닫혔는지 확인합니다.

## 하단 바와 받은편지함 방해 요소
- 활성 **`Mail`** 하단 탭은 `"Mail, <N> new notifications"`와 **`Meet`** 옆에 라벨 없는 Material3 `selected` 내부 래퍼 노드 5개(`navigation_bar_item_*`)를 내보냅니다. 상호작용 스냅샷을 읽을 때 이 래퍼 노드는 무시합니다.
- `"Tap a sender image to select that conversation."` 같은 첫 사용 팁 배너가 메시지 목록 위에 **`Dismiss tip`** 버튼(`dismiss_icon`)과 함께 나타납니다.
- 받은편지함에서 하드웨어 Back을 누르면 오류 없이 Gmail이 종료되고 이전 앱으로 돌아갑니다.

## Compose 화면(읽기 전용 및 임시보관 안전)
- 탐색 서랍이 닫혔는지 확인한 뒤에만 `com.google.android.gm:id/compose_button`으로 Compose를 엽니다.
- 확인된 컨트롤: **`Attach files`**(`add_attachment`), **`Send`**(`send`), **`More options`**, **`Navigate up`**, **`From`**(`from_label`), **`To`**(`to_prefix_text`), **`Add Cc/Bcc`**(`add_cc_bcc`).
- 빈 임시보관은 **`Navigate up`**으로 나갑니다. 사용자가 검토한 메시지를 보내 달라고 명시적으로 요청하지 않으면 **`Send`**를 탭하지 않고, 로그나 공개 출력에 이메일 주소, 발신자, 제목을 절대 노출하지 않습니다.
