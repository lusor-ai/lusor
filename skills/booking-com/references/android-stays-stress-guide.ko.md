# Android Stays 스트레스 가이드

Booking.com Android 앱에서 여러 단계에 걸친 게스트 탐색, 날짜와 인원 변경, 중첩 필터, 객실 요금 확인, 게스트 리뷰 세부 점수, 지도 복구를 할 때 이 가이드를 사용합니다. 실제 Samsung Galaxy Tab A9(SM-X115), Android 16(API 36), Booking.com 71.8.2, phone-cli 0.7.6, 로그아웃 상태에서 확인했습니다.

선택자 참고: 이 파일은 이중 하이픈을 피하므로 CLI 옵션은 말로 설명합니다. text 선택자, desc 선택자, res 선택자라고 하는 곳에서는 따옴표로 감싼 값을 `phone tap`의 해당 긴 옵션에 전달합니다. index 옵션이라고 하는 곳에서는 선택자가 여러 요소와 일치할 때 0부터 시작하는 일치 번호를 전달합니다. Booking.com Compose 화면에서는 항상 interactive 전용 또는 하이브리드 스냅샷보다 전체 스냅샷을 선호합니다.

## 화면 깔끔하게 읽기

- Booking.com Home에서는 하이브리드 스냅샷 모드를 피합니다. 테스트에서 interactive 하이브리드 모드는 24.59초가 걸렸고(표준 interactive는 1.57초), 라벨이 있는 모든 접근성 뷰(Stays, Flights, destination, dates, occupancy, Search, Saved, Bookings, Sign in)를 누락했으며, 잘못된 contrast-ui-box 대상 20개를 주입했습니다.
- Calendar, Filter, Choose your stay, Reviews 화면에서는 전체 스냅샷을 사용합니다. interactive 전용 스냅샷은 날짜 라벨, 필터 체크박스 라벨, 객실 가격, 취소 조건, 리뷰 세부 점수 텍스트를 숨깁니다. Compose가 라벨 없는 버튼, 체크박스 또는 카드 전체 라디오 노드를 라벨이 있는 형제 요소 위에 배치하고 텍스트를 가려진(occluded) 것으로 표시하기 때문입니다.
- Home에서 상단 탭에는 Stays, Flights, Car rental, Transfers, Attractions 다섯 가지 서비스가 있습니다.

## 목적지, 날짜, 인원

1. Home에서 "Enter your destination"에 desc 선택자를 사용하거나(앱을 다시 열면 이전 검색이 남아 있으므로 편집 시에는 현재 도시 이름), 스냅샷 ref를 탭해 목적지 입력 칸을 엽니다. "Enter your destination"에 text 선택자를 쓰지 마세요. 이 값은 content description이므로 text 조회는 긴 검색 끝에 not found로 실패합니다.
2. 목적지 화면에서는 검색 입력 칸에 이미 포커스가 있습니다. 포커스된 칸에 도시 이름을 바로 입력하고, 자동완성 결과를 잠깐 기다린 뒤, 새 interactive 스냅샷을 찍고 일치하는 추천 항목을 ref로 탭합니다.
3. 목적지 추천 항목을 선택하면 새 검색에서는 Calendar 바텀 시트("Select dates")가 자동으로 열립니다. 이전 검색으로 날짜가 이미 채워져 있으면 Home으로 바로 돌아가므로, 날짜 줄을 ref로 탭해 Calendar를 엽니다.
4. Calendar 시트의 전체 스냅샷을 찍습니다. interactive 전용 스냅샷은 모든 날짜 셀을 라벨 없는 view 또는 button으로 표시합니다. 시트 안에서 아래로 스크롤해 대상 월이 나타나게 한 다음, 요일과 날짜 content description 전체(예: "Monday, 15 February 2027")를 읽습니다.
5. 체크인은 그 정확한 문자열에 desc 선택자를 사용해 탭합니다. Booking.com은 즉시 모든 이후 날짜의 content description 뒤에 ", Your check-out date"를 붙입니다(예: "Thursday, 18 February 2027, Your check-out date"). 체크아웃은 이렇게 갱신된 접미사로 탭하거나, 스냅샷을 다시 읽고 ref로 탭합니다.
6. 범위를 확정하려면 "Select dates"에 text 선택자와 index 옵션 1을 사용해 탭하거나(index 0은 시트 헤더 제목), 하단 버튼 ref를 바로 탭합니다.
7. 인원 시트("Select rooms and guests")는 현재 요약 줄(예: "1 room, 2 adults, 0 children")에 desc 선택자를 사용해 엽니다.
8. 인원 시트에서 Rooms, Adults, Children은 SeekBar 슬라이더("pp_occupancy_rooms_stepper", "pp_occupancy_adults_stepper", "pp_occupancy_children_stepper")로 노출되며, 별도의 빼기/더하기 버튼이 없고 접근성 트리나 JSON 출력에 현재 정수 카운트가 없습니다. 800x1340 화면에서는 행의 오른쪽 끝 근처(대략 세로 중앙에서 x + width - 31)를 탭하면 1씩 증가합니다. text 선택자로 "Apply"를 탭한 다음, Home에서 갱신된 요약 줄을 다시 읽어 검색 전에 정확한 객실·성인·아동 수를 확인합니다.
9. 검색은 "Search"에 text 선택자와 index 옵션 0으로 제출하거나, "search_box_cta_test_tag" 옆의 ref를 탭합니다. "Search"에 맨 text 선택자를 쓰지 마세요. 양식 버튼과 하단 Search 탭 모두와 일치합니다.

## 결과, 필터, 정렬

- 툴바 헤더에 대상 목적지와 날짜 범위(예: "Tokyo · 15 Feb - 18 Feb")가 표시되는지 확인하고, 카드를 읽기 전에 숙소 개수 줄을 읽습니다.
- 스폰서 목록은 일반 목록 안에 끼어 있으며 카드 content description 안에 "Ad." 줄이 있습니다. 일반 결과를 비교할 때는 "Ad." 카드를 건너뜁니다.
- Filter 시트는 "Filter"에 text 선택자를 사용해 엽니다. interactive 전용 스냅샷은 모든 필터 라벨을 누락합니다. 전체 스냅샷을 읽어 각 라벨을 파악합니다(필터 개수에는 여는 괄호 앞에 유니코드 격리 문자 U+2066이 들어갑니다. 예: "Free cancellation \u2066(5502)"). 반복 검색에서는 Booking.com이 "Popular filters" 위에 "Free cancellation" 같은 라벨을 중복으로 넣는 "Your previous filters" 섹션을 앞에 붙일 수 있으므로, 일치하는 체크박스 ref를 바로 탭합니다.
- Filter 시트 안에서 체크박스를 토글할 때마다 이전 스냅샷 시퀀스가 무효화되고(오래된 ref) 개수가 다시 계산되며 행이 이동하거나 삽입될 수 있습니다. 다음 체크박스를 탭하거나 확정하기 전에 매번 새 전체 스냅샷을 찍습니다.
- 필터 행의 체크 상태는 체크박스 노드가 아니라 가려진 상위 컨테이너 view에 있습니다. 활성화 여부는 그 컨테이너 줄이나 결과 화면의 활성 칩 줄에서 확인합니다.
- Filter 하단에서 "Show results"는 겹치는 라벨 없는 버튼에 의해 가려진(occluded) 것으로 표시됩니다. "Show results"에 text 선택자가 not found를 반환하면, 새 전체 스냅샷에서 "Show results" 텍스트 줄 바로 아래의 라벨 없는 버튼 ref를 탭합니다.
- Sort는 "Sort"에 text 선택자를 사용해 열고, 전체 스냅샷으로 라디오 옵션("Entire homes & apartments first", "Distance from city centre", "Top picks for groups", "Property rating (high to low)", "Property rating (low to high)", "Guest review score", "Price (low to high)")을 읽은 뒤, 대상 라디오 ref를 탭하고 "Apply"를 text 선택자로 탭합니다.
- 세금 표시가 카드마다 다르면 가격 정렬에서 더 낮은 헤드라인 가격보다 더 높은 가격이 위로 올 수 있습니다(예: "Includes taxes and charges."를 표시한 카드가 "Additional charges may apply."를 표시한 더 낮은 카드 위에 오는 경우). 항상 각 가격을 정확한 통화 코드와 세금 문구와 함께 보고합니다.

## 숙소 세부 정보, 객실 옵션, 안전 게이트

- 숙소 카드는 결과 목록에서 스냅샷 ref로 엽니다.
- 제목, 성급, 리뷰 점수, 주소, 하이라이트는 전체 스냅샷에서 읽습니다.
- 객실 옵션 버튼은 "See your options" 또는 "Select rooms"에 text 선택자를 사용해 탭합니다(숙소마다 라벨이 다르지만 둘 다 "pp_cta_select_rooms" 안에 있습니다). 하나가 not found를 반환하면 전체 스냅샷에서 하단 버튼 텍스트를 확인하고 다른 쪽을 탭합니다.
- "Choose your stay"에서는 객실 카드 안의 모든 라벨, 취소 마감, 결제 일정, 조식 안내, 가격, "Select" 라벨이 카드 전체 라디오 요소에 의해 가려진 것으로 표시됩니다. 여기서는 항상 전체 스냅샷을 사용합니다.
- 각 객실 요금 카드 안의 인원 라벨을 주의 깊게 확인합니다. 호스텔이나 도미토리 숙소를 성인 여러 명으로 검색하면, 검색 결과 카드가 그룹 합계를 보여줬더라도 객실 카드는 "Price for 1 adult"로 라벨이 붙은 1인 침대 가격을 표시할 수 있습니다. 객실 가격이 성인 1인 기준인지 전체 일행 기준인지 항상 밝히고, 원래 가격, 현재 가격, 할인 배지, 통화, 취소 마감, 세금 문구도 함께 보고합니다.
- 사용자가 예약을 명시적으로 요청하지 않은 한 "Select", "room_details_select_action", "Reserve", 결제 버튼을 탭하지 않습니다. 확인 단계에서 멈춥니다.
- 게스트 모드에서는 Saved 탭을 열면 "Save your favourites to help plan, compare and book a trip."와 "Create a list" 버튼이 나옵니다. 요청받지 않은 한 목록 생성이나 로그인 전에 멈춥니다.

## 게스트 리뷰 및 Map 복구

- 숙소 상세 페이지에서 전체 라벨과 일치하는 desc 선택자(예: "Review score of 8.1 out of 10 click to show more reviews")로 리뷰 점수 카드를 탭합니다.
- Reviews 페이지에서는 카테고리 세부 점수(Cleanliness, Comfort, Facilities, Location, Staff)가 "Rating section collapsed" 아래에 숨겨져 있습니다. 해당 줄을 ref로 탭해 펼친 다음, 전체 스냅샷을 찍어 각 점수를 읽습니다.
- 결과에서 "Map"을 열면 모든 핀이 숙소 이름이나 가격 없이 "Map Marker"로만 렌더링됩니다. 숙소와 가격 비교는 List 보기를 사용합니다.
- Map 화면에서 왼쪽 위 뒤로 가기 버튼은 "Navigate up"(목적지, Filter, 숙소, 객실 옵션, Reviews 페이지에서 사용) 대신 desc 선택자 "Back"을 사용합니다. List로 돌아온 뒤 헤더의 목적지, 날짜, 활성 필터 칩, 숙소 개수가 그대로 있는지 확인합니다.
