# Android 특이 동작: Google Maps

phone-cli 0.7.5에서 Android Emulator(Medium_Phone_API_35, Android 15 / API 35)와 실제 Samsung Galaxy A13(SM-A135F, Android 14, Google Maps 26.50.01.1037654286)에서 확인했습니다.

## 1. 검색 결과 가려짐

검색 후 지도 위의 결과 하단 시트가 가려진 상태로 보고됩니다. `phone snapshot -i` 출력에서 결과 컨테이너와 카드에 `[occluded by eNNN]`이 표시되고, 카드 안의 장소 이름과 평점이 UI 트리에서 아예 빠지는 경우가 많습니다. 그래도 카드가 화면에 보이는데 텍스트 선택자로 `phone tap`을 실행하면 `not_found`로 실패합니다. 결과를 연 뒤 장소 시트에도 같은 가려짐 표시가 나타납니다. ref로 탭하는 경우에는 장소 시트 컨트롤에 여전히 닿습니다.

**우회 방법:** `phone screenshot`을 찍어 화면에 보이는 결과 카드를 좌표로 탭하거나, 결과 시트에 "View map"이 있으면 이를 탭해 지도 핀을 드러낸 뒤 핀을 탭합니다. 결과 카드 텍스트가 스냅샷에 있을 것이라고 의존하지 않습니다.

실제 기기 실행 예시:
- "coffee shop"을 검색했더니 결과 시트가 e99에 가려졌고, "Grapi"를 텍스트로 탭하면 `not_found`가 반환됨
- 화면에 보이는 첫 번째 카드를 화면 위치에서 탭했더니 Grapi 장소 시트가 열림
- 장소 시트에 e161에 가려진 ref가 표시됐지만 "Directions to Grapi..." ref는 여전히 길찾기를 열었음

## 2. 목록에 저장하려면 로그인이 필요함

로그아웃된 기기에서 장소 시트의 "Save [place] to lists"를 탭하면 "Add account" 대화상자가 열리고, 계정이 아닌 선택지는 "Cancel"뿐입니다. Google 계정이 없으면 저장이 진행되지 않습니다. 로그인된 기기에서는 Save를 탭하면 대신 목록 선택기가 열리므로, 작업에서 저장을 요청하지 않았다면 Save를 탭하지 않습니다.

**우회 방법:** Add account 대화상자에서 "Cancel"을 탭합니다. 작업이 명시적으로 요청하지 않았다면 로그인하지 않습니다. 작업에 저장이 필요하면 멈추고 사용자에게 묻습니다.

에뮬레이터 평가 예시:
- Empire State Building 장소 시트 열기 → "Save Empire State Building to lists" 탭 → "Add account" 대화상자 표시 → Cancel 탭 → 규칙에 따라 저장 중단

## 3. 길찾기 로그인 유도 (차단 아님)

로그아웃된 기기에서 길찾기 화면에 가려진 "Sign in" 버튼이 표시될 수 있습니다(예: `[occluded by e77]`). 이 버튼은 경로, 이동 수단, 거리 보기를 막지 않습니다. 작업에 저장된 경로 옵션이나 계정 연동 기능이 필요하지 않으면 무시합니다.
