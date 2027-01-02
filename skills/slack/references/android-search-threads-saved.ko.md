# Android 검색, 스레드, 초안 및 저장한 항목

이 가이드는 사용자가 로그인한 상태에서 Slack Android 앱으로 채널 하나를 검색하거나, 스레드를 읽거나, 답글 초안을 유지 또는 지우거나, Saved를 사용하는 작업에 적용합니다. phone-cli 0.7.7과 일부 기능은 0.7.9에서, Android 16을 실행하는 Android 에뮬레이터의 Slack 26.12.30.0에서 확인했습니다.

명령: 텍스트 선택자는 `phone tap`에 text 옵션과 화면의 전체 라벨을 그대로 전달합니다. 길게 누르기는 `phone tap`에 long 옵션을 사용합니다. `phone type`은 submit 옵션과 clear 옵션을 받습니다. ref 탭은 ref와 가장 최근 관찰의 seq를 함께 전달합니다.

## 실행 상태
- Slack은 마지막으로 사용한 화면(Home, 채널, 스레드 또는 검색 결과)에서 다시 열립니다. 행동하기 전에 화면을 관찰합니다.
- Slack Home에는 Saved 행과 채널 목록이 있고, 그 아래 Home과 Search 탭이 있는 하단 바가 있습니다.
- 스레드나 채널에서는 단계마다 Back을 한 번씩 눌러 Home으로 돌아갑니다. 검색 결과에서는 Home 탭을 탭합니다. 키보드가 열려 있으면 첫 번째 Back은 키보드만 닫습니다.
- 실행 직후 Home은 아직 안정화 중일 수 있으므로 첫 스냅샷의 ref가 stale_ref로 실패할 수 있습니다.

## 화면 읽기
- `phone snapshot -i`는 메시지 본문과 답글 수를 생략하고, 검색 결과는 채널 이름만 표시합니다. 이를 보려면 `phone read`를 사용합니다. 정확한 텍스트가 필요하면 전체 `phone snapshot`을 사용합니다. `read`가 줄바꿈을 공백으로 바꾸기 때문입니다.
- `phone read`에서 검색 결과, 저장한 항목, 메시지의 시트 옵션은 라벨 없는 `view` ref로 시작한 뒤 텍스트 줄이 이어집니다. 저장한 항목의 시트 옵션은 `com.Slack:id/container`로, 메시지는 `com.Slack:id/message_layout`로 시작합니다. 행 안쪽의 아바타 아이콘 ref가 아니라 그 첫 번째 ref를 탭하거나 길게 누릅니다.
- 하이픈이 있는 채널 이름은 텍스트에 보이지 않는 제로 폭 문자가 들어 있습니다. phone-cli 0.7.9에서는 하이픈이 없는 이름의 텍스트 선택자로 해당 채널들이 열렸습니다.

## 채널 하나 검색하기
1. Search 탭을 탭합니다. "Jump to or search…" 필드에 포커스가 잡힙니다.
2. `<words> in:#<channel>`을 submit 옵션과 함께 입력합니다.
3. 결과는 Messages 탭에서 열립니다. 각 탭 라벨에는 개수가 붙습니다: `Messages N`, `DMs N`, `Files N`, `Canvases N`, `Channels N`.
4. `phone read`는 각 결과의 채널, 작성자, 시간, 텍스트를 표시합니다. 긴 텍스트는 "…"로 끝납니다. 결과 행을 탭하면 해당 메시지 위치에서 채널이 열리고 전체 내용을 읽을 수 있습니다. Back을 누르면 같은 결과로 돌아옵니다.
- `Messages N`의 개수와 각 결과 위에 표시된 채널을 보고합니다. "From a thread"는 상위 메시지에도 붙으므로 결과가 답글이라는 뜻은 아닙니다.

## 스레드 열고 읽기
- 메시지 아래의 답글 수("1 reply" 또는 "N replies")를 탭하면 스레드가 열립니다. `phone read`로 찾고 텍스트 선택자로 탭합니다.
- 텍스트 선택자에는 라벨 전체가 필요합니다. 답글 초안이 있으면 라벨에 " & 1 draft"가 붙고, 짧은 라벨은 not_found를 반환합니다.
- 검색 결과는 스레드가 아니라 채널을 엽니다.
- 스레드 화면은 "Message in #<channel>" 위에 "Thread" 제목이 붙습니다. 상위 메시지가 먼저 나오고, 답글이 이어지고, 그 아래에 "Add a reply" 입력란이 있습니다. 마지막 답글은 입력란 바로 위의 마지막 메시지입니다.
- 같은 작성자의 연속 답글은 첫 답글 뒤에 이름과 시간을 표시하지 않습니다.
- 스레드 헤더에는 메시지가 저장되지 않았어도 "Clear from saved items"가 표시됩니다. 저장 상태가 아닙니다. 탭하지 않습니다.

## 초안
- `phone read`로 상위 메시지를 확인한 뒤 submit 옵션 없이 답글 입력란에 입력합니다. Send를 탭하지 않고 "Also send to #<channel>"도 선택하지 않은 채로 둡니다.
- Back을 두 번 눌러 나갑니다(키보드, 그다음 스레드). 초안은 남습니다. 채널 라벨에 " & 1 draft"가 표시되고, 다시 연 스레드의 입력란에 텍스트가 있으며 답글 수도 같습니다.
- 초안을 지웁니다(phone-cli 0.7.9 이상 필요):
  1. 채널에서 " & 1 draft"를 포함한 전체 라벨로 답글 수를 탭합니다.
  2. `phone snapshot -i`에서 입력란 ref를 가져와 clear 옵션을 지정하고 텍스트는 입력하지 않은 채 `phone type`을 실행합니다.
  3. 입력란이 "Add a reply"를 표시하고 Send가 비활성 상태인지 확인합니다. Back을 두 번 누릅니다. 라벨에서 " & 1 draft"가 사라지고 마지막 답글 시간이 다시 표시됩니다.

## 저장한 항목
- 저장: 메시지 행을 길게 눌러 시트를 읽고, More actions를 탭해 다시 읽은 다음, Save for later를 탭합니다. 첫 시트에는 저장 옵션이 없습니다. 시트에는 반응, Edit message, Delete message도 있고 답글이면 "Send reply to this channel"도 있으므로 정확히 해당 행만 탭합니다. 메시지 위에 "Saved for later" 태그가 붙는지 확인합니다.
- "To-do" 태그가 붙은 메시지에서는 시트에 Save for later 대신 "Move to saved"가 표시되었습니다.
- 찾기: Slack Home에서 `phone read`는 Saved 옆의 개수(예: "N items")를 표시합니다. "Saved"를 탭해 목록을 열면 `phone read`가 각 항목의 채널, 시간, 작성자, 텍스트를 표시합니다.
- 삭제: 항목을 길게 누른 다음 Clear saved를 탭합니다. 그 항목만 삭제되고 "Item cleared" 토스트가 표시됩니다.
- 항목이 사라졌는지, Slack Home의 Saved 개수가 줄었는지, 메시지에서 태그가 사라졌는지로 확인합니다. 빈 목록의 문구는 다양합니다.
- "Close sheet"를 탭해도 메시지 시트가 열린 채로 남았습니다. 닫으려면 Back을 누릅니다.

## 낡은 ref와 복구
- stale_ref는 마지막 관찰 이후 화면이 바뀌어 탭이 실행되지 않았다는 뜻입니다. 다시 관찰하고 새 ref와 seq로 재시도합니다.
- "Item cleared" 토스트는 잠시 후 사라지고 마지막 ref를 낡게 만듭니다. 다시 관찰하거나, ref가 필요 없는 `phone press back`으로 나갑니다.
- 텍스트 선택자 탭은 seq가 필요 없지만 seq 하나를 소비하므로, 다음 ref 탭 전에 다시 관찰합니다.

## 먼저 물어보기
메시지를 보내거나, 반응하거나, 수정하거나, 삭제하거나, 저장한 항목을 해제하기 전에 사용자에게 물어보고, 해당 항목에서 그 정확한 작업을 요청받았을 때만 실행합니다. Move to saved, Move to to-dos, Send reply to this channel도 마찬가지입니다. 상위 스킬의 다른 게이트도 그대로 적용됩니다.
