# YouTube iOS 플레이어, 설명, 댓글, 미니 플레이어 및 Shorts

실제 iPhone 13, iOS 27.2.1에서 `phone-cli` 0.7.7의 Xcode 없이 동작하는 네이티브 드라이버로 USB 연결 상태에서 확인했습니다.

## 동영상 플레이어 컨트롤 및 Subscribe 안전 함정
- 플레이어 아래에서 `id.player.scrubber.slider`(`Track Position`)가 제목, 축약 조회수, 축약 좋아요, 업로드 경과 시간, `more`를 합친 단일 버튼 위에 놓입니다.
- **중요한 안전 함정:** 채널 작업 행에서 `id.ui.compact_channel_bar`(너비 `32 pt` 아바타/라벨)가 **이름 없는 `Other` 노드**(`[52, 335, 84, 48]`) 바로 옆에 있습니다. 시각적으로 그 이름 없는 노드가 **Subscribe** 버튼입니다. 채널 바 옆의 이름 없는 `Other` 노드는 절대 탭하지 않습니다.
- 정확한 좋아요 수는 설명 시트를 열지 않고도 `Switch` `id.video.like.button` 설명에서 직접 읽습니다(예: `like this video along with 1,172 other people`). 확장된 설명 시트의 스냅샷 캐시(`1,171 likes`)와 1 차이날 수 있습니다.
- 작업 행의 `Ask`와 `More actions`는 둘 다 리소스 ID `id.elements.button`을 공유합니다. 현재 시퀀스 번호와 함께 라벨과 참조로 일치시킵니다.
- `@handle`(예: `@letsgetrusty`)은 플레이어 페이지에 시각적으로 표시되지만, 접근성 라벨에는 표시 이름과 구독자 수(`Let's Get Rusty 180K subscribers`)가 표시됩니다.
- 접힌 댓글 헤더는 `id.ui.carousel_header`(예: `Comments, 34`)이며 시트를 열기 전에 전체 댓글 수를 알려줍니다.

## 자동으로 숨겨지는 플레이어 오버레이 및 프리롤 광고
- 플레이어 컨트롤은 대략 2~3초 뒤 숨겨집니다. 콜드 CLI 호출(턴마다 `npx` 시작: 탭 `2.3 s`에 스냅샷 `3.7 s`, 합계 `5.9 s`)은 오버레이를 계속 놓칩니다. 컨트롤이 아직 보이는 동안 스냅샷이 찍히도록 웜(warm) 로컬 데몬으로 실행합니다(탭 `132 ms`에 스냅샷 `2.7 s`, 합계 `2.9 s`).
- 보이는 동안에도 오버레이 컨트롤은 리소스 ID가 없는 `StaticText`로 저하될 수 있습니다. `Collapse video`, `Cast`, `More actions`, `overflow vertical 24pt`(라벨로 노출되는 내부 아이콘 이름), `Pause`, `Fullscreen`이 그 예입니다. `More actions`가 비디오 아래에도 나타나므로 라벨과 상단 플레이어 영역(`y < 260`)으로 일치시킵니다.
- 프리롤 광고는 `Ad info` 버튼(`id.player.ad_info.button`)과 `Close ad panel`(`eml.ad_panel_header_close_button`), `Learn more` (`eml.ad_buttons.secondary`), `Install` (`eml.ad_buttons.primary`)이 있는 광고 참여 패널을 렌더링할 수 있습니다. `Learn more`, `Install`, 광고주 링크는 절대 탭하지 않습니다.

## 설명 시트, 고정 푸터 가림 및 Transcript
- 스크러버 아래의 제목/통계/`more` 결합 버튼을 탭해 설명 시트를 엽니다.
- 시각적으로 시트는 반올림된 통계(`1.1K Likes`, `78K Views`, `Nov 17 2026`)를 표시하지만, 접근성 트리는 정확한 미반올림 `StaticText` 값(`1,171 likes`, `78,082 views`, `Nov 17, 2026`)을 노출합니다.
- **고정 푸터 가림 함정:** 하단 `Summarize the video` 알약(`390x844` 화면에서 `y=760..808`)은 스크롤 콘텐츠 위에 고정되어 남습니다. `Google Lens`(`y=753..793`) 같은 컨트롤과 스크롤된 채널 바 행(`y=761..815`의 `id.ui.compact_channel_bar`와 이름 없는 `Subscribe` `Other` 노드)은 `Summarize the video` 바로 뒤의 접근성 트리에 그대로 남아 있습니다. 대상을 탭하기 전에 대상의 하단 가장자리가 `y=755` 위에 깔끔하게 놓이도록 스크롤합니다.
- Transcript 섹션은 `Show transcript` 버튼을 제공합니다. 열면 `Back` (`id.ui.browse.back.button`), `Transcript settings` (`id.ui.generic.button`), `Close` (`id.ui.browse.close.button`), `Search transcript` (`id.elements.components._text_input`, `StaticText`로 노출)가 표시됩니다.
- **한 번 탭 Close (Android와 다름):** 중첩된 Transcript 패널의 `Close` (`id.ui.browse.close.button`)를 탭하면 참여 패널 스택 전체가 한 번에 비디오 플레이어로 바로 닫힙니다. 부모 설명 시트로 돌아가려는 경우에만 `Back` (`id.ui.browse.back.button`)을 사용합니다.

## 댓글 시트
- `id.ui.carousel_header`(`Comments, <count>`)를 탭해 댓글 시트를 엽니다.
- 정렬 칩 `Top`과 `Newest`는 리소스 ID `id.elements.components.chip.primary_tap_container`를 공유합니다. 압축된 Android 스냅샷과 달리 iOS는 활성 정렬 칩에 `selected: true`를 노출합니다. 현재 시퀀스 번호로 텍스트/참조를 탭하고 `Newest`가 `selected: true`로 바뀌었는지 확인합니다.
- `Newest`로 정렬해도 `Pinned by @handle` 댓글은 최신 시간순 댓글 위에 고정되어 남습니다.
- 댓글 행 안의 작은 이름 없는 `Other` 노드(예: `[24, 774, 75, 18]`)는 작업/답글 대상입니다. 탭하기 전에 시각적으로 확인합니다.
- 시트는 `Close` (`id.ui.browse.close.button`)로 닫습니다.

## 미니 플레이어
- 상단 비디오 플레이어 영역을 가로질러 아래로 스와이프합니다(예: `390x844` 화면에서 `(195, 100)`에서 `(195, 600)`까지). 재생이 플로팅 미니 플레이어로 축소됩니다.
- iOS는 `Minimized player` 라벨을 노출하지 않습니다. `id.player.pause.button`(`Pause`)과 `id.miniplayer.close.button`(`Close`)으로 미니 플레이어를 확인합니다.
- 플로팅 미니 플레이어(`y=638..694`)는 하단 검색 결과 카드와 시각적으로 겹칩니다. 그 아래의 카드를 탭하기 전에 `id.miniplayer.close.button`으로 미니 플레이어를 닫습니다.

## Shorts 피드 (읽기 전용)
- iOS 27.2.1에서 Shorts 메타데이터는 접근성 트리에서 직접 읽을 수 있습니다: `decorated-avatar-id` (`Go to channel @handle`), `eml.compact_subscribe_button`, `eml.shorts-video-title-new`, `id.reel_like_button`, `id.reel_comment_button`, `id.reel_share_button`, `id.reel_remix_button`, `id.reel_pivot_button`(사운드), `id.reel_more_button`(`More actions`).
- Short가 좋아요 수를 숨기면 `id.reel_like_button`은 `like this video along with <count> other people` 대신 숫자 없이 `Like this video`로 읽힙니다.
- **이름 없는 숫자 버튼**(예: `656` 또는 `14K`)이 `id.reel_comment_button`과 `id.reel_share_button` 사이에 의미 라벨 없이 놓입니다. 시각적으로 확인하지 않고 이 버튼의 동작을 추정하거나 탭하지 않습니다.
- 있는 경우 `id.reel_multi_format_link`(`y=704..728`)가 `id.player.scrubber.slider`(`y=706..746`)와 겹칩니다.
- 상단 바에서 `Ask`와 `Search`는 리소스 ID `id.elements.button`을 공유합니다(`Ask`는 모든 Short에 표시되지는 않습니다).
- 위로 스와이프(예: `(195, 650)`에서 `(195, 200)`)해 다음 Short로 이동하고, 읽기 전용 실행은 Like, Subscribe, Comment, Share, Remix를 절대 건드리지 않습니다.
