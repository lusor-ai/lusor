# Instagram Android 검색, 프로필 탭, 릴스 및 댓글 (읽기 전용)

실제 Samsung SM-G990B2(Android 16, SDK 36, One UI 8, `1080x2340`)에서 Instagram `460.0.0.45.74`와 `phone-cli 0.7.7`을 USB `adb`로 확인했으며 공개 계정(`@nasa`)만 사용했습니다.

## 하단 내비게이션 바

- 최신 Android 빌드는 하단 바를 `Home`(`feed_tab`), `Reels`(`clips_tab`), `Message`(`direct_tab`), `Search and explore`(`search_tab`), `Profile`(`profile_tab`) 순서로 재배치합니다. `Create`는 상단 바(`action_bar_left_button`)에 있습니다.
- 하단 탭은 모두 콘텐츠 설명만 노출합니다. `Search and explore`와 다른 하단 탭에서는 텍스트 선택자가 `not_found`로 실패합니다. 리소스 ID(예: `com.instagram.android:id/search_tab`)나 새 스냅샷 참조(ref)로 대상을 지정합니다.
- 작업에서 요청하지 않았다면 `Message`, `Notifications`, `Create`, `Profile`을 절대 열지 않습니다.

## 검색 (Meta AI 레이아웃)

- `Search and explore`를 열면 포커스된 `action_bar_search_edit_text` 입력 칸으로 바로 진입할 수 있습니다. 검색창을 탭하기 전에 화면을 다시 읽고, 개인 최근 검색어는 로그에 남기지 않습니다.
- 검색어를 제출하면 Meta AI 검색 화면이 열립니다:
  - 칩 탭은 보이는 텍스트 라벨을 노출하며 텍스트나 ref로 선택할 수 있습니다: `For you`(기본값, `selected: true`), `Accounts`, `Features`, `Audio`, `Tags`(추가 칩은 오른쪽 가장자리 밖으로 스크롤됨).
  - 결과 화면에는 편집 가능한 검색 상자가 동시에 두 개 있습니다: `action_bar_search_edit_text`(상단, 활성 검색어 유지)와 `bottom_bar_search_edit_text`(하단의 떠 있는 `"Ask a follow-up..."` 알약). 검색어를 바꿀 때는 항상 리소스 ID로 상단 상자를 대상으로 합니다.
  - 하단의 떠 있는 알약이 카드와 계정 행의 맨 아래 줄을 실제로 가립니다(`phone-cli`에서 가림으로 표시됨). 아래쪽 근처의 행을 탭하기 전에 위로 스크롤합니다.
  - 결과 그리드 위에 Meta AI 요약 카드(`meta_ai_hcm_body`)가 나타납니다.
- 결과에서 계정을 열려면 `row_search_user_container`를 탭합니다(가운데를 탭하면 양쪽 사이드 컨트롤을 피할 수 있습니다). `row_search_avatar_with_ring`(스토리 열기)와 `row_search_user_follow_button`(계정 팔로우)은 피합니다.

## 프로필 헤더 및 탭

- 헤더 수치는 공백 없는 콘텐츠 설명으로 노출됩니다(`5,076posts`, `104Mfollowers`, `92following`).
- **팔로우 상태 함정:** `profile_header_user_action_follow_button`은 계정을 팔로우하지 않은 상태에서도 `selected: true`를 보고합니다. 팔로우 상태를 확인하려면 자식 `profile_header_follow_button`의 텍스트/설명(`Follow` 대 `Following`)을 읽습니다.
- 프로필 탭은 이제 `com.instagram.android:id/profile_tab_icon_view`를 공유하는 네 개 탭으로 구성됩니다: `Grid view`, `Reels`, `Reposted`, `Photos of you`. 콘텐츠 설명만 노출하므로(`Reels` 텍스트 선택자 조회는 `not_found`로 실패) `desc`나 새 스냅샷 참조(ref)로 일치시키고, 탭한 뒤 `selected: true`를 확인합니다.
- **고정 게시물이 최신순 판단을 덮어씁니다:** 왼쪽 상단 게시물을 최신 게시물로 취급하기 전에 각 그리드 타일 설명에서 `, Pinned`를 확인합니다.

## 게시물 화면 및 Likes 시트

- **협업 게시물의 `"User avatars"` 함정:** 오래된 안내는 Likes를 열려면 `User avatars`(`feed_header_avatar_tap_target`)를 탭하라고 권장합니다. `"Liked by"` 행이 나타나지 않는 게시물에서는 화면에 보이는 다음 `User avatars` 노드가 *아래에* 있는 다음 협업 게시물 헤더에 속하므로 대신 그 협업자의 프로필을 엽니다.
- `"Liked by"` 행이 없는 게시물에서 전체 `Likes` 바텀 시트를 열려면 하트 버튼(`row_feed_button_like`는 게시물에 좋아요를 누름)이 아니라 `row_feed_button_like` 바로 오른쪽의 인라인 좋아요 수 버튼(예: `489K`)을 탭합니다.
- 스냅샷에서 기본 게시물 요소 *뒤에* 나타나는 `Likes` 제목과 `search_edit_text`(`Search username or display name`)를 확인해 `Likes` 시트가 열렸는지 검증합니다. `row_follow_button`은 탭하지 않습니다. 시트를 닫으려면 Back을 한 번 누릅니다.
- 캐시된 수치에 주의합니다: `media_group` 설명은 로케일별 표기로 오래된 수치를 보고할 수 있으며(예: 인도 영어 로케일의 `4,89,228 likes`), 실제 액션 바 버튼은 갱신된 축약 수치(`490K`)를 표시합니다.

## 댓글 바텀 시트

- `row_feed_button_comment`를 탭하면 `layout_container_bottom_sheet`(`Comments`)가 열리며 소프트 키보드가 **자동으로 열려** `sticky_header_list`가 `1769 px`에서 `788 px`로 줄어듭니다.
- **2단계 종료:** Back을 **한 번** 누르면 소프트 키보드만 닫힙니다(`Comments`는 읽고 스크롤할 수 있도록 전체 높이로 열린 상태 유지). Back을 **두 번째로** 누르면 시트가 닫혀 `Posts`로 돌아갑니다.
- **접근성에서 누락된 댓글 텍스트:** `460.0.0.45.74`에서 Litho로 렌더링된 댓글 행은 원본 `uiautomator` XML과 `phone-cli` 스냅샷 모두에서 타임스탬프(`17h`), `Reply`, 좋아요 수, `View N more replies`만 노출합니다. 댓글 본문 텍스트와 댓글 작성자 이름은 트리에 없습니다. 작업에 댓글 문구가 필요하면 스크린샷이나 하이브리드 모드를 사용합니다.
- **가림 처리되지 않은 게시물 헤더 누출:** `Comments`가 전체 화면을 덮고 있을 때(`layout_container_main_panel` `drawing-order=1` 위에 `drawing-order=4`), `phone-cli 0.7.7`은 기본 헤더 컨트롤(`action_bar_button_back`, `action_bar_title`, `follow_button`, `row_feed_photo_profile_name`)에 가림 표시를 붙이지 않습니다. `Comments`가 열려 있는 동안에는 `layout_container_bottom_sheet` / `sticky_header_list` 안의 요소만 조작하고, `Follow`나 기본 `Back`을 탭하지 않습니다.
- 댓글을 스크롤하려면 `sticky_header_list` 안에서 스와이프합니다. 사용자가 댓글 작성을 명시적으로 요청하지 않았다면 `Join the conversation...`이나 빠른 반응 이모지 버튼을 탭하지 않습니다. 임의 댓글 작성자의 사용자명은 로그와 보고서에 남기지 않습니다.

## 릴스 뷰어

- 동영상 재생 중에는 `windows` 플래그를 사용한 원본 `adb` UI 덤프가 `ERROR: could not get idle state.`로 실패할 수 있지만 `phone-cli` 스냅샷은 계속 성공합니다.
- 릴스 오른쪽 레일은 `like_button` / `like_count`(`View likes`), `comment_button` / `comment_count`(`View comments`), `Repost`, `direct_share_button`(`Reshare number`), `save_button`(`Save number`)를 표시하고, 하단에 항상 표시되는 `comment_composer_text_view`(`Add comment...`)가 있습니다. `Save` 아래에 시각적으로 렌더링되는 오른쪽 아래 두 줄 옵션 아이콘은 상호작용 스냅샷에 없습니다.
- Back을 한 번 누르면 프로필의 `Reels` 탭(`selected: true`)으로 돌아갑니다.

## 빠른 증상 복구

| 증상 | 원인 | 조치 |
| --- | --- | --- |
| `Search and explore` 또는 `Reels` 탭에서 `not_found` | 탭이 `text`가 아닌 `content-desc`를 사용 | 리소스 ID(`search_tab`)나 `desc` / 새 ref로 탭 |
| 파란색 `Follow` 버튼의 `selected: true` | 컨테이너 플래그가 팔로우 상태를 반영하지 않음 | 자식 `profile_header_follow_button` 텍스트 확인 |
| 검색 입력이 엉뚱한 상자에 입력됨 | 상단 검색어 상자와 하단 Meta AI 알약이 모두 `EditText` | `action_bar_search_edit_text`를 명시적으로 대상으로 지정 |
| `User avatars`를 탭하면 다른 사용자 프로필이 열림 | 다음 협업 게시물에서 헤더 ID 재사용 | 하트 오른쪽의 인라인 좋아요 수 버튼 탭 |
| `17h`와 `Reply` 외에는 댓글이 비어 보임 | 접근성 XML에 댓글 텍스트가 없음 | 스크린샷 또는 하이브리드 모드로 읽기 |
| 스크롤할 때 댓글 목록이 작음 | 소프트 키보드가 자동으로 열림 | Back 한 번으로 키보드만 닫고 시트 유지 |
| 원본 `uiautomator dump`가 `could not get idle state.` 표시 | 릴스의 라이브 동영상 애니메이션 | `phone-cli snapshot` 또는 스크린샷 사용 |
| `Comments`가 열려 있는데 `Follow` 또는 `Posts`가 보임 | 기본 헤더가 가림 처리 없이 누출 | `Comments` 제목을 확인하고 `sticky_header_list` 안에서만 조작 |

## 권한 게이트

좋아요, 좋아요 취소, 댓글 작성, 답글 작성, 이모지 반응, 리포스트, 공유, 저장, 팔로우, DM 열기, 친구 비공개 스토리 열기, 구독, `Create` 탭을 하기 전에는 멈추고 사용자에게 물어봅니다. 개인 핸들, 상호 친구 행(`Followed by ...`), 알림, 기기 시리얼은 로그와 스크린샷에 남기지 않습니다.
