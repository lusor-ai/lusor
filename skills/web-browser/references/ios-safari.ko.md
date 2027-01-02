# iPhone의 Safari: 개인 정보 보호 탐색(Private Browsing), 탭, 페이지 내 찾기, 북마크 및 읽기 목록

iPhone에서 작업이 개인 정보 보호 탐색(Private Browsing), 탭 닫기, 페이지 내 텍스트 찾기, Safari에서 북마크, 읽기 목록 항목, 방문 기록 저장 및 찾기를 언급할 때 이 문서를 사용합니다. iOS 26.5(영국 영어, iPhone 17 Pro 시뮬레이터)의 Safari에서 iCloud 로그아웃 상태로 테스트했고 iOS 27.3(iPhone 16)에서 검증했습니다.

## 컨트롤 이름 지정
텍스트 선택자는 요소 라벨 전체와 일치하며 대소문자를 무시합니다. 접두사, 접미사 또는 중간의 일부 문자열은 아무것도 찾지 못하므로, 더 긴 이름을 피하려고 이름을 줄이면 일치하던 것이 일치하지 않게 됩니다. 이 레이아웃에서 "Bookmarks"는 "Add Bookmark"와 일치하지 않고, "Bookmark"는 대신 "bookmark"라는 이름의 아이콘과 일치합니다. 아래의 모호한 결과는 모두 동시에 정확히 같은 이름을 가진 여러 요소가 있는 경우이며, 어떤 이름이 다른 이름 안에 일치하는 경우는 없습니다. 그런 경우에는 스냅샷을 찍고 ref를 탭합니다.

## 하단 바와 More 메뉴 (iOS 26.5)
아래의 iOS 26.5 레이아웃에서 Safari 하단 바에는 뒤로가기, "Page Menu", "Address" 필드, "refresh", "More"만 있습니다. 바에 별도의 탭 전환기 버튼은 없어서 공유, 북마크, 새 탭, 탭 전환기는 모두 "More" 안에 있습니다. 하단 바에 "More" 대신 "Tabs"가 표시된다면(iOS 27.3) 탭하기 전에 먼저 아래의 iOS 27.3 차이점 섹션을 읽습니다:

- "Share"는 공유 시트를 엽니다.
- "Add to Bookmarks"는 페이지를 바로 저장합니다.
- "Add Bookmark to..."는 폴더 선택기를 엽니다. 라벨은 마침표 세 개가 아니라 말줄임표 문자 하나로 끝납니다.
- "New Tab" 및 "New Private Tab".
- "Bookmarks"는 북마크 시트를 엽니다.
- "All Tabs"는 탭 전환기를 엽니다.

Settings > Apps > Safari > Tabs에는 Bottom, Top, Compact 레이아웃이 있습니다. 이 세 옵션은 트리에 선택 상태가 없는 텍스트 노드만 있으므로 스냅샷으로 현재 레이아웃을 읽을 수 없습니다. 레이아웃을 가정하지 말고 바 자체를 읽고 각 컨트롤을 라벨로 찾습니다.

## 개인 정보 보호 탐색(Private Browsing)
1. iOS 26.5에서는 "More"를 탭한 뒤 "New Private Tab"을 탭합니다. "More" 버튼이 없는 iOS 27.3에서는 하단 바에서 "Tabs"를 열고 "Private, Tab Group"을 바로 탭합니다. iOS 27.3 차이점 섹션을 참고합니다.
2. Safari를 시작한 뒤 첫 개인 정보 보호 탭은 "Locked Private Browsing" 화면을 열 수 있습니다. 그 화면이 있으면 먼저 "Not Now"를 탭합니다. 같은 세션에서는 나중에 다시 나타나지 않으므로 기다리지 말고 스냅샷을 찍어 확인합니다.
3. 그 화면이 떠 있는 동안에는 "Not Now" 버튼이 "Address" 필드를 포함한 하단 바 전체를 덮으므로 주소창을 향한 탭이 다른 요소로 갑니다. 화면이 사라진 뒤에만 바를 읽습니다.
4. 주소를 입력하고 제출합니다.

- "Turn On Locked Private Browsing"은 절대 탭하지 않습니다. 이 기능은 개인 정보 보호 탐색을 Face ID나 암호 뒤에 두는데, 사용자의 암호는 절대 입력하면 안 되므로 이후 모든 개인 정보 보호 탭에서 잠깁니다. 작업에서 요청하지 않은 설정도 바꿉니다.
- "Private Browsing" 제목은 빈 시작 페이지에서만 표시되며 페이지가 로드되면 사라집니다. 개인 정보 보호 상태인지 확인하려면 "More"를 연 뒤 "All Tabs"를 열고 탭 그룹 버튼을 읽습니다. 버튼은 "Private, Tab Group"으로 읽히고 selected 상태를 가집니다.
- 탭 전환기는 처음에 "Quickly Access All Tabs" 안내를 표시할 수 있습니다. 안내의 자체 "Close" 버튼 옆에 열린 각 탭의 "Close" 버튼이 있으므로 "Close" 텍스트 선택자는 모호해집니다. 스냅샷을 찍어 안내의 "Close" 버튼 ref를 탭하고, 탭의 "Close" 버튼은 탭하지 않습니다.

## 탭 닫기
탭을 닫으면 사용자에게 아직 필요한 양식이나 페이지를 잃을 수 있습니다. 작업에서 지정한 탭만 닫습니다.

- "More"를 연 뒤 "All Tabs"를 엽니다. 열린 각 탭은 페이지 제목이 붙은 버튼이고, 각각 "Close"라는 별도의 닫기 버튼이 있습니다.
- 같은 사이트의 탭 두 개는 제목이 같으므로 텍스트 선택자가 둘 다 일치해 모호 오류가 납니다. 닫기 버튼은 모두 "Close"로 이름이 같아 탭이 N개 열려 있으면 N번 일치합니다. 스냅샷을 찍고 정확한 닫기 버튼의 ref를 탭합니다.
- 개수는 탭 그룹 버튼에서 다시 읽습니다. 하나를 닫으면 "2 Tabs, Tab Group"에서 "1 Tab, Tab Group"으로 바뀝니다. 탭이 하나일 때 라벨이 단수이므로 "Tabs"라는 단어를 일치시키지 말고 "Tab Group"으로 일치시켜 숫자를 읽습니다.
- 페이지로 돌아가려면 "Done"을 탭합니다.

## 페이지 내 찾기(Find on page)
iOS 26.5에서 Safari는 "Find on Page"라는 컨트롤을 노출하지 않습니다(그 이름의 선택자는 아무것도 찾지 못합니다). iOS 27.3에서는 "Page Menu"가 "Find on Page"를 바로 노출하고 찾기 바를 "Close"로 닫습니다.

1. "Page Menu"를 탭합니다.
2. 다른 언어를 제공하는 페이지에서는 메뉴 대신 "Which Language?" 프롬프트가 열릴 수 있습니다. "dismiss pop-up"이라는 뷰를 탭해 닫고 "Page Menu"를 다시 탭합니다.
3. iOS 26.5에서는 "search document"를 탭하고, iOS 27.3에서는 "Find on Page"를 탭합니다. 이것이 페이지 내 찾기입니다.
4. 필드는 "Find"라는 검색 필드이며 이미 포커스가 있습니다. 단어를 입력합니다.
5. "Search options"와 "Previous Result" 사이의 텍스트 노드에서 일치 개수를 읽습니다. "1 of 2"처럼 읽히며 두 번째 숫자가 전체 개수입니다.
6. 필드에 입력하면 지우기 버튼과 카운터가 추가되어 이후 모든 ref가 밀립니다. "Next Result"나 "Previous Result"를 탭하기 전에 새 스냅샷을 찍습니다.
7. 찾기 바를 닫으려면 iOS 26.5에서는 "Done"을, iOS 27.3에서는 "Close"를 탭합니다. 그 자리에 "Address" 필드가 다시 나타납니다.

## 북마크
- 저장하려면 "More"를 누른 뒤 "Add to Bookmarks"를 탭합니다. 확인 대화상자 없이 바로 저장됩니다.
- 확인 표시는 "Added to"와 "Bookmarks" 두 텍스트 노드로 나뉜 짧게 사라지는 오버레이입니다. 전체 문구를 하나의 문자열로 일치시키면 실패합니다. 또한 저절로 사라지므로 바로 스냅샷을 읽거나 목록에서 확인합니다.
- 확인하거나 찾으려면 "More"를 누른 뒤 "Bookmarks"를 열고 저장된 페이지를 페이지 제목을 가진 셀로 읽습니다. 북마크에는 제목만 있고 주소는 없습니다.
- "Bookmarks" 선택자는 북마크 행에 안정적으로 닿지 못하지만, 더 긴 라벨의 일부와 일치하기 때문이 아닙니다. 그 행 옆의 아이콘 자체가 스냅샷에 따라 "bookmark"로 이름이 붙기도 하고 "Bookmarks"로 붙기도 하므로, 같은 선택자가 행이 아니라 아이콘에 떨어지며 한 번은 유일하고 다음 번에는 모호합니다. 북마크 시트에는 정확히 "Bookmarks"라는 이름의 별개 요소 세 개가 있습니다: 제목, 선택된 탭 버튼, 폴더 행입니다. 북마크 시트는 ref로 엽니다.

## 읽기 목록과 방문 기록
북마크 시트 상단에는 "Bookmarks", "Reading List", "History" 세 버튼이 있습니다. 시트 제목은 셋 중 어느 것이 열려 있든 "Bookmarks"로 읽히므로 제목만으로는 알 수 없습니다. 어느 버튼이 selected 상태인지 읽습니다.

- 시트는 Bookmarks가 아니라 마지막으로 사용한 탭으로 다시 열립니다. 목록을 읽기 전에 확인합니다.
- More 메뉴에는 "Add to Reading List"가 없습니다. 공유 시트에 있습니다. "More", "Share", "Add to Reading List" 순서로 탭합니다. 빈 읽기 목록도 같은 내용을 안내합니다.
- 시뮬레이터에서 iCloud 로그아웃 상태로는 공유 시트의 그 행이 시트를 닫고 성공을 보고했지만 세 번 시도해도 읽기 목록은 "No Reading List Items"에 머물렀습니다. 읽기 목록을 열어 페이지가 있는 것을 확인하기 전까지는 읽기 목록 저장을 확인되지 않은 것으로 보고, 없으면 그렇게 알립니다.
- 방문 기록 항목은 "Example Domain, https://example.com/?from=lusor"처럼 제목과 전체 주소를 한 라벨에 담습니다. 북마크에는 제목만 있습니다. 따라서 주소로 페이지를 찾으려면 Bookmarks가 아니라 History를 읽습니다.

## 주소 읽기
"Address" 필드의 값은 첫 문자 앞에 보이지 않는 왼쪽에서 오른쪽 표시(left to right mark)로 시작하므로 값이 순수한 주소가 아닙니다. 스냅샷에서 값을 읽어 그 첫 문자를 무시하고 직접 비교합니다. 선택자는 그 비교를 대신할 수 없습니다. 일치는 라벨 전체를 기준으로 하므로, 주소가 example.com인 페이지에서 "example.com"과 "example"은 모두 찾지 못함으로 보고됩니다.

## iOS 27.3 차이점
iCloud 로그아웃 상태의 iOS 27.3.0을 실행하는 iPhone 16에서 검증했습니다. 위의 대부분 함정은 그대로 적용됩니다("Address" 앞의 왼쪽에서 오른쪽 표시, "Add Bookmark to..."의 말줄임표 하나, "Added to" / "Bookmarks"로 나뉜 토스트와 함께 바로 되는 "Add to Bookmarks", "Add to Reading List" 뒤에도 비어 있는 로그아웃 상태 읽기 목록, 제목만 있는 북마크 행과 제목+URL 방문 기록 행, 첫 실행 때의 "Quickly Access All Tabs" 안내, 단수 "1 Tab, Tab Group"과 복수 "2 Tabs, Tab Group", 입력할 때 밀리는 찾기 바 ref). iOS 27.3의 주요 컨트롤 차이점은 다음과 같습니다.

- 하단 바: 뒤로가기, "Page Menu", "Address", "refresh", "Tabs"가 있고 별도의 "More" 버튼은 없습니다. "Share", "Add to Bookmarks", "Add Bookmark to...", "Find on Page"는 "Page Menu" 안에 있습니다.
- 페이지 내 찾기: "Page Menu"를 탭한 뒤 "search document"가 아니라 "Find on Page"를 탭합니다. 찾기 바는 "Done"이 아니라 "Close"로 닫습니다.
- 북마크, 읽기 목록, 방문 기록: 시작 페이지 / 새 탭 화면에는 "Start Page", "Bookmarks", "Reading List", "History" 사이를 전환하는 4탭 바가 있습니다(첫 렌더링에서는 텍스트 라벨이 나타나기 전에 "bookmark", "reading list", "clock" 같은 아이콘 라벨이 보일 수 있습니다). 각 탭은 자체 제목을 갱신합니다.
- 탭 개요와 개인 정보 보호 탐색: 하단 바에서 "Tabs"를 열고 "Private, Tab Group"을 바로 탭합니다(암호나 Face ID가 설정되지 않았으면 "Locked Private Browsing" 프롬프트가 나타나지 않습니다). 탭 개요의 열린 탭 카드는 트리에 별도의 최상위 "Close" 버튼 노드를 노출하지 않을 수 있습니다.
