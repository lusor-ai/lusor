# X Android navigation and recovery

Tested with phone-cli 0.7.6 on a Pixel 6a, Android 16 (SDK 36), against X
12.54.3-prod.01, signed in, over Wi-Fi ADB with a warm local daemon. This
guide covers reaching screens and recovering from missed taps on X for
Android. Data extraction (profiles, post counts, trends, the feed) was
accurate once on the right screen, so the friction below is all about
getting there. Labels and refs come from the accessibility tree unless a
line says screenshot.

Selector notes: this file avoids double hyphens, so it names flags in words.
Where it says text selector, pass the quoted label to the text option of
`phone tap`. The desc selector uses the desc option and matches the node
content description. A ref means a snapshot ref such as e156 with its current
sequence number. Read mode tree means `phone read` or `phone snapshot` with
the tree reader, and hybrid means the vision fused reader.

## The bottom nav disappears when the feed is scrolled

X auto hides the bottom tab bar (Home, Explore, Grok, Notifications,
Messages) on scroll down. While hidden it is not on screen and not in the
accessibility tree; only the compose button stays. An agent that snapshots a
scrolled Home feed and looks for an Explore or Search node finds nothing and
can wrongly conclude the tab does not exist.

Recovery: run `phone scroll up` once to bring the feed back toward the top.
The tab bar reappears and its nodes return to the tree. Snapshot again before
you try to tap a tab.

## Refs go stale across settle animations

The bottom bar slides back in with an animation, and the feed keeps settling
for a moment after a scroll. A ref captured during that settle is rejected on
the next turn.

Observed: after `phone scroll up`, a snapshot at sequence 7 exposed the
Explore container as e156. The screen was still settling, so by the time
`phone tap` ran against e156 the tree had advanced to sequence 8 and the tap
failed with `stale_ref`. Between those two sequences the Explore label also
moved from e157 to e153, so a cached ref from the earlier snapshot would have
hit the wrong node even if it had not been rejected. This is the classic
missed tap that traces to a stale selector after a mid run screen change.

Recovery that worked every time: let the screen settle for about one second,
take a fresh snapshot, and tap the tab by a ref from that latest snapshot or
by the desc selector. Do not reuse a ref captured before an animation. By
contrast, tapping a fresh ref on an already settled screen (for example the
author avatar on a static post detail) never produced `stale_ref`, so the
trigger is motion, not the ref mechanism itself.

## The bottom nav is icon only, so the text selector misses it

Each bottom tab on X is an icon with no visible text. Its label lives only in
the node content description. `phone snapshot` prints that description the
same way it prints visible text, so the label looks tappable by text when it
is not.

Observed: with the nav visible, `phone tap` with the text selector "Explore"
returned `error [not_found]`, while `phone tap` with the desc selector
"Explore" returned ok and navigated. The same holds for the other tabs (Home,
Grok, the Notifications tab, Messages), which are all icon only.

Use one of these for the bottom tabs, in order of preference:
1. the desc selector with the tab label, for example the desc selector on
   "Explore",
2. the tab container ref from the current snapshot,
3. coordinates on the icon row as a last resort (see below).

Do not reach for the text selector on a bottom tab first; it will miss. This
is a phone-cli reporting gap as much as an app quirk: snapshot output does not
mark which labels are visible text versus content description, and the text
selector does not fall back to desc, so the natural first attempt fails. Until
that changes, use the desc selector for these tabs.

## Coordinate fallback on the nav row

If you must tap the bottom bar by coordinates, the screen is 1080 by 2400 and
the tab icon row sits near y=2285. Two nearby values fail silently:
- y=2418 is off screen. `phone tap` returned ok but nothing happened, because
  the point is below the display.
- y=2355 lands in the Android gesture pill zone and was also a no op.

So a coordinate tap that reports ok is not proof the tab was hit. Confirm with
a fresh snapshot or screenshot that the screen actually changed, and prefer
the desc selector or a ref over coordinates whenever the tree has the node.

## The search box has no label until it is focused

On the Explore landing screen the search field first reads as bare view nodes
with no usable label, so an early tap by label can miss. Its node settles to a
"Search" ref (observed as e103) only once the trends screen has fully loaded.

Sequence that worked: open Explore, wait for trends to render, then tap the
search field by its ref. Once focused it exposes an input with the placeholder
"Try searching for people, topics or keywords". From there `phone type` with
the query followed by `phone press enter` submitted on the first try with no
dropped characters. Splitting type and enter into two commands was reliable.

## Reading mode: tree is about five times faster for navigation

For moving around, read in tree mode. In testing a tree read took roughly 1.5
to 2.8 seconds, a screenshot 2.5 to 5.3 seconds, and a hybrid vision read
10.4 seconds. The bottom nav, tabs, search field and post rows are all present
in the tree, so hybrid buys nothing for navigation and costs about five times
the latency. Reserve hybrid for screens where the tree is genuinely sparse,
such as an image only reply with no alt text.

## The reply composer occludes the reply at the bottom of the view

On a post detail screen a sticky "Post your reply" composer (input node
"post-detail-reply-text-field") pins to the bottom and overlaps whichever
reply sits lowest in the viewport. Those nodes read as occluded by the
composer and cannot be read in place. When the post is long and only the first
reply peeks in at the bottom, that first reply is the hidden one.

Recovery: scroll the post detail so the occluded reply moves up, clear of the
composer, then snapshot and read it. Never type into the composer; reading
replies does not require touching it.

## The Home tab re-refreshes the feed

Tapping the Home tab jumps to the top and kicks off a feed refresh. A snapshot
taken immediately after catches a half loaded feed. In one pass that returned
a single post before the rest arrived.

Recovery: after tapping Home, wait about one to two seconds for the feed to
settle, then snapshot. When collecting posts across several scroll passes, X
recycles items, so the same post can appear in more than one pass; dedupe by
handle plus the start of the post text rather than trusting each pass to be
new.

## Before reporting

Confirm each navigation step actually landed by reading a fresh snapshot after
it, not by trusting an ok result, because an out of bounds or gesture zone tap
and a `stale_ref` both need the next snapshot to be caught. Never copy long
ref or tracking strings from snapshot output into notes, skills or proof.
