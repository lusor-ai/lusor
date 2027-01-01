# Android에서 대중교통 시간, 경로 옵션 및 선호 모드

특정 경로 선호, 선택한 이동 수단, 또는 출발·도착·마지막 운행 시간을 요청하는 대중교통 경로가 필요할 때 Android에서 이 가이드를 사용합니다. Android 14 에뮬레이터, phone-cli 0.7.2, Google Maps 11.71.0300, 로그아웃 상태, English (US) 환경에서 확인했습니다.

## 실행 중인 경로 화면에서 탭이 계속 동작하게 하기

대중교통 경로 카드는 화면이 열려 있는 동안 새로고침됩니다. 목록에는 "Departures updated 5s ago", "in 4 min (live)" 같은 줄이 표시됩니다. 이전 `phone read`에서 저장한 ref는 읽기와 탭 사이에 오래되어 `phone tap`이 칩이 움직이지 않았는데도 `error [stale_ref]`를 반환할 수 있습니다. 같은 칩에 대한 ref 탭이 연속으로 두 번 실패할 수도 있습니다.

- 경로 화면, 시트 라벨, 선택기 버튼에는 선택자 탭을 사용합니다. `phone tap`은 표시된 라벨을 text 선택자로, content description을 desc 선택자로, 리소스 id를 res 선택자로 받습니다. 선택자는 호출 시점의 새 스냅샷에서 확인되므로 저장된 시퀀스 번호가 탭에 포함되지 않습니다.
- 여정 카드와 라벨을 얻으려면 Markdown 형식으로 `phone read`를 사용합니다. 일반 스냅샷은 대부분의 경로 텍스트를 숨깁니다.
- 실행 중인 라이브 뷰처럼 같은 기기를 폴링하는 다른 클라이언트도 스냅샷 시퀀스를 진행시킵니다. 스크립트 실행 중에는 이를 중지하거나 계속 선택자 탭을 사용합니다.
- 선택자 탭이 그래도 `stale_ref`를 반환하면 1초 기다렸다가 같은 선택자 탭을 다시 보냅니다.

## 경로 열기 및 첫 실행 프롬프트 처리

1. `phone open`으로 `com.google.android.apps.maps`를 엽니다.
2. 처음 설치한 환경에서는 "Make it your map"이 "Sign in" 및 "SKIP"과 함께 표시됩니다. 로그아웃 작업이면 "SKIP"을 탭합니다.
3. 양 끝 지점과 대중교통 이동 수단이 이미 들어 있는 길찾기 링크를 엽니다. 예: `https://www.google.com/maps/dir/?api=1&origin=Times+Square+New+York&destination=Central+Park+New+York&travelmode=transit`. 카드가 로드될 때까지 약 10초 기다립니다.
4. 출발지가 없는 것처럼 기기 자체 위치가 필요한 길찾기 화면에서는 "Allow Maps to access this device's location?"이 표시될 수 있습니다. 작업이 자체 출발점을 제공한다면 "Don't allow"를 탭합니다. 그러면 양식이 출발점을 기다리므로 출발점을 입력하거나 전체 링크를 다시 엽니다.

## 대중교통 경로 화면 읽기

- `transit directions` 뷰와 `Transit mode: 9 min`처럼 `[selected]`가 표시된 모드 탭이 있는지 확인합니다.
- `phone read`는 여정 카드를 먼저, 그다음 출발지와 목적지 필드와 모드 탭, 마지막으로 제어 칩(시간, 모드, 경로 선호)을 나열합니다. 트리 순서는 화면 순서와 다르므로 라벨로 제어를 찾습니다.
- 각 `directions_trip_card` 뷰에는 경로 줄, 소요 시간, 시계 범위, 요금, 빈도 또는 다음 출발 시간이 들어 있습니다. 경로 줄은 여러 노드로 나뉠 수 있습니다. 예를 들어 "Walk for 6 min, then D" 뒤에 "6 (Walk for 6 min)" 및 "D"가 이어집니다. 카드 전체를 함께 읽습니다.
- 섹션 제목에는 "RECOMMENDED ROUTE", "MORE BY SUBWAY", "ALSO CONSIDER", "OTHER OPTIONS"가 있습니다. 어떤 카드를 가장 빠르다고 하기 전에 카드를 모두 읽습니다. 출발 시간이 설정되면 "ALSO CONSIDER"에 Lyft의 "Estimate for Black SUV" 같은 호출 서비스 견적이 들어갈 수 있습니다. 이는 대중교통 여정이 아니므로 작업이 택시를 요청하지 않았다면 건너뜁니다.
- 카드의 시계 시각은 경로의 현지 시간대를 사용합니다. 기본 시간 칩은 기기의 시계를 사용하므로 다른 시간대에 있는 기기에서는 칩이 9:21 AM을 표시하는데 카드는 4:33 AM을 표시할 수 있습니다. 시계 시각을 보고할 때 시간대를 함께 밝히고, 두 숫자가 같은 시간대인 것처럼 비교하지 않습니다.

## 경로 선호 변경

경로 선호 칩은 "Best route"로 시작합니다. 선택을 적용하면 해당 칩이 "Wheelchair accessible [checked]" 또는 "Less walking [checked]"처럼 활성 옵션으로 바뀝니다.

1. 표시된 라벨로 경로 선호 칩을 text 선택자로 탭합니다. "Route options" 시트가 열립니다.
2. 시트에는 Best route, Fewer transfers, Less walking, Wheelchair accessible, Lowest cost 같은 라디오 행이 나열됩니다. 트리에서 각 라디오에는 `com.google.android.apps.maps:id/transit_route_option_`로 시작하는 리소스 id가 있고 행 라벨은 다음 줄에 있습니다. 행 라벨을 텍스트로 탭하거나 시트가 정지한 동안 라디오 ref를 탭합니다.
3. 시트를 다시 읽고 원하는 라디오가 `[checked]`로 표시되었는지 확인합니다. 그런 다음 "Apply"를 탭합니다. Cancel은 경로를 바꾸지 않고 시트를 닫습니다.
4. 경로 목록이 다시 로드될 때까지 약 7초 기다립니다. 칩이 이제 `[checked]`와 함께 선택한 옵션을 표시하는지 확인한 뒤 새 카드를 읽습니다.

한 번에 하나의 경로 선호만 활성화되며 새 선택은 이전 칩을 대체합니다. 여기의 "Wheelchair accessible"는 대중교통 여정을 필터링합니다. 장소의 휠체어 세부 정보는 대신 [wheelchair-access.ko.md](wheelchair-access.ko.md)를 사용합니다. 경로 선호는 같은 세션의 이후 경로에도 유지되므로 작업이 변경을 요청하지 않은 경로를 보고하기 전에 칩을 확인합니다.

## 선호 모드 변경

모드 칩은 모든 상자가 선택되어 있으면 "All modes"라고 표시됩니다. 변경 후에는 "4 modes [checked]"처럼 선택된 옵션 수를 표시합니다.

1. 라벨로 모드 칩을 text 선택자로 탭합니다. 예: "All modes" 또는 "4 modes". "Preferred modes" 시트가 열립니다.
2. 시트에는 Bus, Train, Subway, Drive, Ride service 체크박스와 체크박스 노드가 없는 "Connections to transit" 라벨이 있습니다.
3. 체크박스 노드에는 라벨이나 설명이 없고 각 노드는 `phone read`에서 해당 텍스트 행 바로 앞 줄에 있습니다. 행 라벨 자체를 텍스트로 탭합니다("Bus", "Train", "Subway", "Drive" 또는 "Ride service"). 그러면 옆의 체크박스가 토글됩니다.
4. 시트를 다시 읽고 각 라벨을 바로 위 줄의 체크박스와 맞춥니다. 예를 들어 "Bus" 위의 상자가 해제되어 있으면 버스가 꺼진 것이고 다른 상자는 여전히 `[checked]`를 표시합니다.
5. "Apply"를 탭하고 약 7초 기다립니다. 칩이 선택된 모드 수를 표시하는지 확인한 뒤 카드를 읽습니다. Cancel은 변경을 버립니다.

선호 모드는 같은 세션의 이후 경로에도 유지됩니다. 이후 작업이 모드 변경을 요청하지 않았다면 칩을 확인하고 끝낼 때 모드를 원래대로 되돌립니다.

## 출발, 도착 또는 마지막 운행 시간 설정

시간 칩은 모드 칩 옆에 있으며 안정적인 리소스 id가 없습니다. 라벨이 동적입니다. 새 경로에서는 "Depart at 9:21 AM"이고, 선택을 적용한 뒤에는 "Arrive by Sat, Jan 2, 6:45 PM [checked]" 또는 "Last available time [checked]"가 됩니다. 경로를 한 번 읽고 칩의 현재 라벨을 얻은 다음 text 선택자로 탭합니다. 탭이 도착하기 전에 분이 바뀌면 다시 읽습니다.

선택기 시트에는 Depart at, Arrive by, Last의 세 탭이 있습니다. 탭을 리소스 id와 res 선택자로 탭합니다:
- `com.google.android.apps.maps:id/departat_button`
- `com.google.android.apps.maps:id/arriveby_button`
- `com.google.android.apps.maps:id/lastavailable_button`

Depart at과 Arrive by 사이를 전환해도 선택기에 이미 있는 시간과 날짜가 유지됩니다. 선택기는 기기의 현재 시계 시각으로 열리지만 설정한 시간은 경로의 현지 시간대로 적용됩니다. 그런 다음 칩과 카드에 선택한 현지 시간이 표시됩니다.

### Depart at 및 Arrive by

- 세 개의 휠 열이 시, 분, AM/PM을 표시합니다. `phone read`에서는 숫자가 있는 `input` 줄(시가 먼저, 분이 두 번째)과 AM 또는 PM이 있는 `input` 줄입니다. 옆의 값 버튼은 필요하지 않습니다.
- 새 읽기에서 얻은 ref로 시 input을 탭한 다음 시간을 `phone type`으로 입력합니다. 예: "6". 휠은 스스로 새로고침되지 않으므로 선택기 읽기에서 얻은 ref는 안전합니다.
- 시를 입력하면 화면 시퀀스가 바뀝니다. 분 input을 현재 값과 함께 text 선택자로 탭하거나 새로 읽어서 ref를 사용한 다음 두 자리 분을 `phone type`으로 입력합니다. 예: "45".
- 반나절을 전환하려면 반대쪽 "AM" 또는 "PM" 버튼을 텍스트로 탭합니다. input 줄이 AM 또는 PM을 표시하는지 다시 읽어 확인합니다.
- 날짜는 "Previous date" 및 "Next date" 버튼으로 옮깁니다. "Next date"는 desc 선택자로 탭합니다. 날짜 줄은 "Today (Today, Friday, January 1, 2027)"이고 "Tomorrow (Tomorrow, Saturday, January 2, 2027)"로 바뀝니다. 적용 후 칩은 날짜를 "Sat, Jan 2"로 줄이고 여정 시간에는 "(Saturday)"가 붙습니다.
- 선택기를 다시 읽어 탭, 날짜, 시, 분, AM/PM을 확인합니다. 그런 다음 "Set"을 탭하고 약 8초 기다립니다. 칩이 `[checked]`와 함께 선택한 값을 표시하는지 확인한 뒤 새 카드를 읽습니다. Cancel은 변경을 버립니다.

### 마지막 운행 시간

1. 시간 칩에서 선택기를 열고 Last 탭을 리소스 id와 res 선택자로 탭합니다.
2. 휠과 날짜가 "Last available transit" 텍스트로 바뀌고 Cancel과 Set만 남습니다. 시트를 읽어 해당 텍스트를 확인합니다.
3. "Set"을 탭하고 약 8초 기다립니다. 칩은 "Last available time [checked]"를 표시하고 카드는 자정을 넘어 다음 날 이름인 (Saturday) 등을 함께 표시할 수 있는 마지막 여정을 보여줍니다.

## 보고 전

출발지, 목적지, 이동 수단, 활성 시간 칩, 모드 칩, 경로 선호 칩을 보고한 다음 첫 경로 카드의 경로 줄, 소요 시간, 시계 범위, 요금, 빈도 또는 다음 출발 시간을 보고합니다. 기기와 경로가 다른 시간대에 있으면 시계 시각의 시간대를 밝힙니다. 턴 바이 턴 내비게이션을 위해 Start 또는 Preview를 절대 탭하지 않으며, 작업이 명시적으로 요청하지 않았다면 호출 서비스를 절대 예약하지 않습니다.
