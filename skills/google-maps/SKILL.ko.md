---
name: google-maps
description: Android와 iPhone용 Google Maps 앱에서 장소를 검색하고 상세 정보를 확인합니다. 장소·매장·주소 찾기, 평점·리뷰 수 읽기, Android에서 주제나 키워드별 개별 리뷰 확인, 카테고리·영업시간 읽기, Android에서 휠체어 접근성 확인, 주변 카테고리 탐색, 길찾기 조회에 사용합니다. 검색 결과 가려짐과 목록 저장 로그인 게이트 같은 Android 특이 동작도 다룹니다.
keywords: [google maps, maps, map, place, address, directions, rating, reviews, opening hours, nearby, restaurants, hotels, coffee, route, 구글 지도, 구글맵, 장소, 주소, 길찾기, 영업시간, 경로, accessibility, wheelchair access, 휠체어, 접근성]
platform: [android, ios]
app_package: com.google.android.apps.maps
bundle_id: com.google.Maps
---

# Google Maps

## 앱 실행 및 이동
- Android에서는 `phone_open({app: "com.google.android.apps.maps"})`, iPhone에서는 `phone_open({app: "com.google.Maps"})`로 앱을 엽니다.
- 하단 바에는 Explore, You, Contribute가 있습니다. 위치가 아니라 라벨로 탭을 선택합니다.
- Explore 상단에는 음성 검색과 Lens가 붙은 "Search here" 검색창과 계정 아바타(로그아웃 상태에서는 "Sign in")가 있습니다. 로그인하지 않아도 앱을 사용할 수 있습니다.
- 검색창 아래에는 Restaurants, Hotels, Coffee, Shopping 같은 카테고리 칩과 "See nearby attractions" 버튼이 있으며, 지도 위에는 Layers 버튼과 길찾기 버튼이 있습니다.
- 이전 세션의 장소 카드가 열린 채로 앱이 시작될 수 있으므로 새 검색 전에 해당 카드를 닫습니다.
- Clear search를 누르면 Explore로 돌아가지만 "Search here"에 포커스가 잡히지 않으므로 입력 전에 "Search here"를 다시 탭합니다.

## Android 특이 동작 (Android에서 실행하기 전에 읽기)
- **검색 결과 가려짐.** 검색 후 지도 위의 결과 시트가 가려진 상태로 보고되는 경우가 많고(ref에 `[occluded by eNNN]`이 표시됨), 결과 카드 안의 장소 이름이 스냅샷에서 빠질 수 있어 카드가 화면에 보이더라도 텍스트로 결과를 탭하면 `not_found`가 반환될 수 있습니다. `phone screenshot`을 찍어 화면에 보이는 카드를 좌표로 탭하거나, "View map"이 표시되면 이를 탭해 지도 핀을 드러냅니다. 가려진 ref를 탭할 수 있다고 가정하지 않습니다.
- **목록에 저장하려면 로그인이 필요합니다.** 로그아웃된 기기에서 장소 시트의 "Save [place] to lists"를 탭하면 "Add account" 대화상자가 열립니다. 작업이 명시적으로 요청하지 않았다면 취소하고 로그인하지 않습니다. 로그인이 필요하면 멈추고 사용자에게 묻습니다.
- **길찾기 로그인 유도.** 로그아웃된 기기에서 길찾기 화면에 가려진 "Sign in" 버튼이 표시될 수 있습니다. 경로 보기를 막지 않으므로 작업에 저장된 경로가 필요하지 않으면 무시합니다.

## 검색
1. "Search here"를 탭하고 장소 이름을 입력한 뒤 Enter를 누릅니다.
2. 정확히 일치하는 곳이 하나뿐이면 결과 목록 없이 바로 장소 페이지가 열립니다. 더 넓은 검색어는 지도 위에 결과 목록을 띄우므로 작업과 일치하는 결과를 탭합니다.
3. 내용을 읽기 전에 장소 시트 상단 제목이 요청한 장소와 맞는지 확인합니다.
4. 카테고리 검색에서는 맨 앞에 Sponsored 카드가 나올 수 있습니다. 종류를 가리지 않고 첫 결과를 요청한 경우가 아니라면 건너뜁니다.

## 장소 정보 읽기
- 장소 시트에는 이름, 괄호 안 리뷰 수를 포함한 평점(예: 4.8 stars (304,429)), 카테고리, 현재 영업 상태와 다음 개점 또는 마감 시간이 표시됩니다.
- 그 아래의 작업 버튼에는 Directions, Call이 있고 장소에 따라 Tickets나 Directory가 포함됩니다. 나머지 버튼을 보려면 행을 옆으로 스크롤합니다.
- 버튼 아래에는 Overview, Reviews, Photos 탭이 있으며 일부 장소에는 Tickets 같은 추가 탭이 붙습니다. iPhone에서는 장소 시트가 절반 높이로 열리므로 탭을 보려면 시트를 위로 스와이프합니다.
- 영업 상태 줄을 탭하면 요일별 전체 영업시간이 펼쳐집니다. 화면에 표시된 그대로 영업시간을 보고합니다.

## 길찾기
- Directions를 탭해 이동 수단을 고르고 경로, 소요 시간, 거리를 읽습니다.
- 명시적으로 요청받지 않았다면 실시간 내비게이션을 시작하는 Start를 탭하지 않습니다.
- 요청한 이동 수단의 소요 시간, 거리, 경로 이름을 보고합니다.

## 위치 및 개인정보
- 지도 위의 위치 서비스 경고는 기기 위치가 꺼져 있다는 뜻입니다. 기기 위치가 필요한 작업이 아니면 켜지 않습니다. 위치가 필요하다면 먼저 사용자에게 묻습니다.
- 요청받지 않았다면 기기의 현재 위치, 집·직장 주소, You 탭 기록은 보고하지 않습니다.

## 팝업 및 중단 처리
- 로그인 프롬프트: 사용자 계정이 필요한 작업이 아니면 닫거나 "Not now"를 탭합니다. 계정이 필요하면 멈추고 사용자에게 확인합니다.
- 알림 또는 위치 권한 요청: 필요하지 않다면 Don't allow를 탭합니다.
- 요청받지 않았다면 Contribute에서 리뷰를 작성하거나 사진을 추가하거나 장소 정보를 수정하지 않습니다.

## 참고 가이드
- [Android 특이 동작: 가려짐, 저장 로그인 게이트](references/android-quirks.ko.md): 평가 중 확인한 Android 전용 주의사항입니다.
- [구형 Android 레이아웃과 느린 화면 복구](references/android-old-layout-recovery.ko.md): 검색 힌트를 선택하지 못하거나, 화면 전환이 트리를 방해하거나, Reviews가 다른 탭 뒤에 숨겨져 있거나, 다중 경유지 거리를 확인해야 할 때 읽습니다.
- [Android에서 리뷰 읽기](references/android-reviews.ko.md): 한 장소의 리뷰 안에서 검색하거나 정렬하거나 주제를 바꾸기 전에 읽습니다. 이전 주제가 정렬을 바꿔도 남아 있을 수 있습니다.
- [Android 휠체어 접근성 확인](references/wheelchair-access.ko.md): 장소를 비교할 때 출입구, 주차장, 화장실의 휠체어 접근성을 확인하는 방법입니다.
- [references/android-filters-and-layers.ko.md](references/android-filters-and-layers.ko.md): Android에서 검색을 필터링하거나, 필터링된 결과를 보고하거나, 지도 레이어를 변경하기 전에 읽습니다.
- [references/filters-and-layers.ko.md](references/filters-and-layers.ko.md): Layers 시트, Explore 칩, 카테고리 필터 칩, 전체 Filters 시트 안내입니다.
- [references/directions-and-routes.ko.md](references/directions-and-routes.ko.md): 장소 시트, Directions 컨트롤, 이동 수단, 계산된 경로 화면 안내입니다.
- [references/android-stops-along-route.ko.md](references/android-stops-along-route.ko.md): Android에서 가는 길에 주유소, 음식점 또는 다른 경유지를 찾고, 경유지를 주행 순서대로 정리하며, 늘어나는 시간을 보고합니다.
- [references/android-route-identity.ko.md](references/android-route-identity.ko.md): Android에서 같은 소요 시간의 운전 대안, 혼합 모드 라벨, 반환 경로를 구분하고 확인합니다.
- [references/android-transit-timing-and-options.ko.md](references/android-transit-timing-and-options.ko.md): Android에서 대중교통 경로 선호, 선호 모드, 출발·도착·마지막 운행 시간을 선택기 제어와 다시 읽기 확인과 함께 변경합니다.

## 보고 전 확인
화면에 표시된 그대로 장소 이름과 함께 읽은 값(평점, 리뷰 수, 카테고리, 영업 상태, 영업시간)을 보고합니다.
