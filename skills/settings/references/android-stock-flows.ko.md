# 순정 Android 설정: 검색, 앱, 디스플레이, 연결

Android 13 Google APIs 에뮬레이터(sdk_gphone64_arm64), Settings 13, 로컬 adb의 phone-cli 0.7.7에서 관찰했습니다. 다른 버전, 제조사, 로케일에서는 다를 수 있습니다. 값을 보고하기 전에 새 화면을 읽고 스위치, 라디오, 체크 상태를 확인합니다.

## 설정 검색

- 기본 목록에서 `Search settings`를 탭합니다. 검색 오버레이는 다른 패키지 `com.google.android.settings.intelligence`에서 실행되며 포커스된 입력란(`open_search_view_edit_text`)을 엽니다. 이 패키지 변경을 Settings를 벗어난 것으로 보지 않습니다.
- 입력란이 포커스된 동안에만 검색어를 입력합니다. 포커스된 필드 없이 입력했을 때 이 에뮬레이터에서는 시스템 밝기 대화상자가 한 번 열렸습니다.
- 각 결과는 제목과 경로 요약을 함께 보여 줍니다. 예: `Dark theme`, `Display > Dark theme`.
- `tap`의 텍스트 선택자는 대소문자를 구분하지 않습니다. 검색어가 결과 제목과 같으면 선택자가 입력란과 제목 모두와 일치하여 `ambiguous_match`로 실패합니다. 화면을 다시 읽고 스냅샷 ref로 제목을 탭하거나 텍스트 선택자에 인덱스 1을 전달합니다. 이 빌드에서는 인덱스 0이 포커스된 입력란을 선택했습니다. 결과 안의 스위치는 `android:id/switch_widget` 리소스 ID로 바로 탭할 수 있습니다(예: Dark theme 스위치).
- 입력 후 뒤로 가기를 한 번 누르면 키보드가 숨겨지고 두 번 누르면 Settings 홈으로 돌아갑니다. 결과를 열면 SubSettings 페이지가 쌓입니다. 뒤로 가기 한 번은 검색어가 남아 있는 검색 오버레이로, 한 번 더 누르면 홈으로 돌아갑니다.

## 앱, 알림, 권한

- Apps 페이지의 전체 목록 행은 `See all <count> apps`로 읽힙니다. 이 빌드에서는 `See all 23 apps`였습니다. 고정 텍스트 `See all apps`는 찾을 수 없습니다. 이전 라벨을 재사용하지 말고 화면에서 현재 개수를 읽거나 행 ref를 탭합니다.
- 최근에 연 앱 행과 `Screen time` 같은 요약은 호출 사이에 바뀌므로 보관한 ref가 stale이 될 수 있습니다. 고유한 행에는 실시간 텍스트 선택자를 사용하고 화면마다 다시 읽습니다.
- All apps 목록은 알파벳순이며 각 앱 이름 아래에 저장 공간 크기를 표시합니다. 화면 밖 행은 트리에 없으므로 앱 행이 보일 때까지 스크롤합니다.
- App info에는 `Open`, `Disable`, `Force stop` 버튼이 있고 그 아래 `Notifications`, `Permissions`, `Storage & cache`, `Mobile data & Wi-Fi`, `Screen time`, `App battery usage` 행이 있습니다. 작업이 정확히 요청하지 않으면 `Force stop`, `Disable`, `Clear storage`, `Clear cache`를 탭하지 않습니다. `Storage & cache`는 앱 이름 아래에 앱 버전을, 이어서 App size, User data, Cache, Total을 표시합니다.
- Notifications 페이지 제목은 앱 이름입니다. 마스터 행은 `All <App> notifications`이며 스위치는 `android:id/switch_widget`를 사용합니다. 그 아래 카테고리 스위치는 `com.android.settings:id/switchWidget`를 사용합니다. JSON 스냅샷에서 마스터 스위치의 `text`는 비어 있고 라벨은 인접한 텍스트 노드에 있습니다. 마스터 스위치를 켜면 `Other`, `Subscriptions` 같은 카테고리 행이 나타나고, 끄면 `You haven't allowed notifications from this app`가 다시 표시됩니다.
- Permissions 행은 `com.google.android.permissioncontroller`(`App permissions`)를 열며 `Allowed`와 `Not allowed` 그룹이 있습니다. 권한을 탭하면 `Camera permission` 같은 라디오 페이지가 열리고 `Allow only while using the app`, `Ask every time`, `Don’t allow`가 있습니다. 거부 라벨은 둥근 아포스트로피(U+2019)를 사용합니다. 직선 아포스트로피를 쓴 `Don't allow` 텍스트는 찾을 수 없습니다. JSON 스냅샷에서 라디오 노드의 text는 비어 있는 경우가 많으므로 JSON의 `checked` 필드나 `read`의 `[checked]` 표시를 읽습니다.
- 이 빌드에서는 `Ask every time` 또는 `Don’t allow`를 탭하면 대화상자 없이 즉시 적용되었습니다. 새 상태를 보고하기 전에 라디오 페이지를 다시 읽습니다.

## 디스플레이, 화면 제한 시간, 글꼴 크기

- Display 페이지에는 리소스 ID `com.android.settings:id/switchWidget`, 설명 `Dark theme`인 스위치가 있습니다. 검색 결과와 네트워크 페이지에서 쓰는 `android:id/switch_widget` 스위치와 다릅니다.
- Display 페이지에서 다크 테마를 바꾸려면 리소스 ID `com.android.settings:id/switchWidget`를, 검색 결과에서는 `android:id/switch_widget`를 탭합니다. 탭할 때마다 `[checked]` 표시나 JSON `checked` 불리언을 확인합니다. 이 빌드에서는 모드가 즉시 바뀌고 검색 오버레이가 열린 채로 남았지만 오버레이가 다시 렌더링됩니다. 탭 직후 읽으면 스위치가 빠진 부분 트리가 반환될 수 있고 곧바로 두 번째 탭을 하면 `not_found`가 될 수 있습니다. 다시 토글하거나 상태를 보고하기 전에 결과 행과 스위치가 돌아올 때까지 다시 읽습니다.
- `Display size and text`에는 `android:id/seekbar`를 쓰는 슬라이더 두 개가 있고 설명은 `Font size`, `Display size`입니다. 슬라이더는 어떤 스냅샷 형식에서도 값, 범위, 체크 상태를 노출하지 않습니다. 각 슬라이더에는 설명만 있는 버튼 `Make smaller`와 `Make larger`가 있습니다. 설명 `Make larger`를 인덱스 0으로 탭하면 Font size가, 인덱스 1로 탭하면 Display size가 바뀌었습니다. 트리는 바뀌지 않으므로 미리보기, 스크린샷 또는 상태 확인으로 검증합니다. 작업이 확인만 요구하면 원래 크기로 되돌립니다.
- 이 에뮬레이터의 `Screen timeout` 페이지에는 `15 seconds`부터 `10 minutes`까지의 라디오 행이 있었고 모든 라디오가 선택 해제로 보고되었으며 Display 요약은 `After null of inactivity`였습니다. 화면에 보이는 대로 요약을 보고하고 체크 표시로 선택된 제한 시간을 단정하지 않습니다. 다른 빌드에서는 선택된 라디오가 있을 수 있습니다.

## 네트워크, 배터리, 기기 페이지

- Network & internet > Internet에는 Wi-Fi용 `android:id/switch_widget` 스위치 하나와 연결된 네트워크 행, `Saved networks` 행이 있습니다. Wi-Fi가 꺼져 있으면 연결된 네트워크 행이 사라지고 대신 모바일 네트워크가 표시됩니다. 스위치를 껐다 켜면 이 에뮬레이터 네트워크가 약 6초 안에 다시 연결되었습니다. 성공을 보고하기 전에 네트워크 행이 `Connected`를 표시할 때까지 다시 읽습니다.
- Battery Saver는 Battery의 행이며 인라인 스위치가 아닙니다. 이를 열면 `Use Battery Saver`와 `Turn off when charged` 스위치가 있는 Battery Saver 페이지가 열리고 두 스위치는 `android:id/switch_widget`를 공유합니다. 기기가 90퍼센트 이상 충전 중이고 `Turn off when charged`가 켜져 있으면 `Use Battery Saver`는 `[disabled]`입니다. 토글하려 하지 말고 표시된 상태를 보고합니다.
- Date & time에는 모두 `android:id/switch_widget`를 쓰는 스위치가 여러 개 있습니다. 스위치가 둘 이상인 페이지에서는 이 리소스 ID만 믿지 말고 ref, 설명, 행 라벨을 사용합니다.
- 에뮬레이터에서는 페이지 이름이 바뀔 수 있습니다. 예를 들어 `About phone` 대신 `About emulated device`이므로 `About phone` 텍스트 선택자는 `not_found`가 될 수 있습니다. 탭하기 전에 보이는 행 이름을 읽습니다. `Android version`을 탭하면 `Android version`, `Android security update`, `Google Play system update`, `Kernel version`, `Build number`가 있는 페이지가 열립니다. 메모와 증거에서 전화번호, IMEI, IP, MAC 주소를 삭제합니다.

## 안정적인 읽기와 재시도

- `phone read`는 `[checked]`, `[disabled]`, `[selected]` 표시를 출력합니다. JSON 스냅샷 형식은 요소별 `checked`, `desc`, `res`, `text`를 제공하며 스위치 라벨은 `desc`나 인접한 텍스트 노드에 있는 경우가 많습니다.
- 이 에뮬레이터에서 스냅샷 직후 보이는 행이 한 번 `not_found`를 반환했지만 새 `read` 후 같은 실시간 텍스트 선택자를 재시도하니 성공했습니다. 컨트롤이 없다고 보고하기 전에 한 번 재시도합니다.
- 화면이 바뀐 뒤 stale ref 오류는 새 축약 트리를 함께 보여 줍니다. `not_found`와 `ambiguous_match`는 오류만 출력하므로 다음 선택자를 고르기 전에 `read` 또는 스냅샷을 실행합니다.
