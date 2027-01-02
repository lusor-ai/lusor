---
name: web-browser
description: "Android 또는 iPhone의 Safari, Chrome, Brave, Samsung Internet, Firefox, Edge, Opera, DuckDuckGo 같은 모바일 웹 브라우저에서 웹사이트를 엽니다. 작업에서 웹사이트, 웹 주소, URL(예: example.com)을 지정하거나 브라우저에서 사이트를 열고 탐색할 때, 또는 Android Chrome에서 시크릿(Incognito) 사용, 탭 닫기, 데스크톱 사이트 확인, 페이지 내 텍스트 찾기, 북마크, 읽기 목록, 방문 기록, 다운로드 관리를 할 때 사용합니다."
keywords: [browser, website, url, address, web page, new tab, safari, chrome, brave, samsung internet, firefox, edge, opera, bookmark, reading list, history, download, 브라우저, 웹사이트, 웹페이지, 새 탭, 크롬, 사파리, 북마크, 읽기 목록, 방문 기록, 다운로드]
platform: [android, ios]
app_package: [com.android.chrome, com.brave.browser, com.sec.android.app.sbrowser, org.mozilla.firefox, com.microsoft.emmx, com.opera.browser, com.duckduckgo.mobile.android]
bundle_id: [com.apple.mobilesafari, com.google.chrome.ios]
---

# 웹 브라우저 (Web browsers)

## 다른 도메인 사이트 열기
Android에서 시크릿(Incognito) 또는 개인 정보 보호 탐색을 할 때는 `phone_open({url})`을 절대 사용하지 않습니다. 이 호출은 표준 탭을 열고 주소를 방문 기록에 저장합니다. 대신 [references/android-chrome.ko.md](references/android-chrome.ko.md)를 따릅니다.

Android에서 작업이 특정 브라우저를 지정하지 않았다면 해당 주소로 `phone_open({url})`을 호출합니다. 현재 열려 있는 탭을 건드리지 않고 새 Chrome 탭에서 사이트를 열며, 로드되면 주소를 반환합니다. 그 페이지를 떠나려고 뒤로가기를 누르지 않습니다. Chrome에서는 새 탭이 닫힙니다. 이전 탭으로 돌아가려면 탭 전환기를 사용합니다.

이 호출이 실패하거나 사용할 수 없을 때는 다음 순서를 따릅니다.
1. 먼저 새 탭을 엽니다. 탭 전환기(탭 개수가 표시된 버튼)를 탭한 뒤 새 탭 버튼("+" 또는 "New tab")을 누르거나, 브라우저 메뉴에서 "New tab"을 선택합니다. 둘 다 보이지 않으면 Home을 누르고 브라우저 아이콘을 길게 눌러 "New tab"을 선택합니다.
2. 새 탭의 주소창에 주소를 입력합니다.
3. Enter를 눌러 로드합니다.

현재 앞쪽에 보이는 탭을 포함해 이미 열려 있는 탭에 다른 도메인을 입력하지 않습니다.

## iPhone
iPhone에서는 호출 한 번으로 웹 주소를 열 수 없습니다. 작업이 다른 브라우저를 지정하지 않았다면 Safari를 사용합니다.
1. 브라우저를 엽니다: Safari는 `phone_open({app: "com.apple.mobilesafari"})`, Chrome은 `phone_open({app: "com.google.chrome.ios"})`.
2. 새 탭을 엽니다. Safari에서는 이 컨트롤에 접근하려면 일부 레이아웃에서는 하단 바의 "More" 버튼을, 다른 레이아웃에서는 오른쪽 하단의 탭 전환기(겹친 사각형 두 개)를 탭한 뒤 "+"를 눌러야 합니다. 하단 바를 읽고 표시된 쪽을 사용합니다. Chrome에서는 탭 개수가 적힌 사각형 탭 전환기를 탭한 뒤 "+" 또는 New Tab을 누릅니다.
3. 주소창을 탭해 주소를 입력하고 `phone_press({key: "Enter"})`로 이동합니다.

- Safari 주소창은 기본적으로 화면 하단에 있지만 일부 기기에서는 상단에 있으므로 라벨(Address 또는 "Search or enter website name")로 찾습니다. Chrome 주소창은 상단에 있습니다.
- Safari 하단 바 아래에 걸친 행은 바가 터치를 가로채므로 탭할 수 없습니다. 바에서 충분히 떨어지도록 먼저 스크롤합니다.
- 페이지 상단의 "Open in the app" 배너나 "Open in" 대화상자는 X로 닫거나 Cancel을 탭합니다. 작업에서 앱 실행을 요청하지 않았다면 브라우저에 머무릅니다.
- 읽기 도구와 데스크톱 사이트: Safari에서는 주소창의 페이지 메뉴 버튼("aA" 또는 페이지 아이콘)을 탭한 뒤 Show Reader 또는 Request Desktop Website를 고릅니다. Chrome에서는 점 세 개 메뉴를 열고 Request Desktop Site를 고릅니다.

## 같은 도메인 내 이동
현재 탭이 이미 열고 있는 사이트 안에서 링크를 따라가거나 검색할 때는 그 탭을 계속 써도 됩니다. 단, 해당 탭이 Lusor를 표시 중인 경우는 예외입니다.

## Lusor가 열린 탭 보호
Lusor 앱이나 사이트(`lusor.ai` 또는 모든 하위 도메인)가 열린 탭은 사용자의 탭입니다. 절대 입력하거나 페이지 안을 탭하거나 뒤로가기, 새로고침, 닫기를 하지 않습니다. 그대로 두고 새 탭에서 작업합니다.

## 웹 페이지 스크롤
이동 사이에 `phone_snapshot`이나 `phone.snapshot()`으로 확인하지 않고 `scroll("up")`을 연속 호출하지 않습니다. 모바일 브라우저 페이지 맨 위에서 아래로 드래그하면 당겨서 새로고침(pull-to-refresh)이 작동해 탭이 다시 로드되고 저장되지 않은 상태나 로그아웃 세션이 날아갈 수 있습니다.

위로 스크롤하기 전에 상단 헤더, 첫 메시지, "Scroll to bottom" 버튼 등으로 이미 맨 위인지 확인합니다. 한 번 위로 스크롤했을 때 새 콘텐츠가 나오지 않으면 즉시 멈춥니다.

## 참고 가이드
- [references/android-chrome.ko.md](references/android-chrome.ko.md): Android에서 Chrome의 시크릿(Incognito) 사용, 탭 닫기, 데스크톱 사이트 확인, 페이지 내 찾기(Find in page)를 하기 전에, 또는 스냅샷에서 페이지가 비어 보일 때 읽습니다.
- [references/android-saved-pages-and-downloads.ko.md](references/android-saved-pages-and-downloads.ko.md): Android에서 Chrome의 북마크, 읽기 목록 페이지, 방문 기록 항목, 다운로드를 저장하거나 찾거나 삭제하기 전에, 또는 이전 탭으로 돌아가야 할 때 읽습니다.
- [references/ios-safari.ko.md](references/ios-safari.ko.md): iPhone에서 Safari의 개인 정보 보호 탐색(Private Browsing) 사용, 탭 닫기, 페이지 내 텍스트 찾기, 북마크, 읽기 목록 항목, 방문 기록을 저장하거나 찾기 전에 읽습니다.

## 보고 전 확인
페이지 로드를 기다린 뒤 주소창이 요청한 사이트인지 확인하고, 화면 내용을 읽어 그대로 보고합니다.
