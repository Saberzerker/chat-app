# Style guide

All values live in `css/tokens.css`. This page says what they are for.

## Colors

Three themes, switched with `data-theme` on `<html>`. Graphite is the default. Only these tokens change between themes; everything else stays the same.

| Token | Graphite | Midnight | Ember | Use |
|---|---|---|---|---|
| `--color-ground` | #101011 | #0D1019 | #13100D | Page background |
| `--color-surface` | #19191A | #161922 | #1C1916 | Received bubbles, rows, cards, sheets |
| `--color-raised` | #222324 | #1F232C | #25221F | Hover, secondary buttons, menus, banner |
| `--color-line` | #2D2E2F | #2A2E37 | #302D2A | Dividers and rings |
| `--color-text` | #EEF0F3 | #ECF0FB | #F6EFE8 | Body text, sent bubbles, primary buttons |
| `--color-muted` | #A5A8AB | #A2A7B7 | #AFA69C | Times, previews, help text |
| `--color-accent` | #D6D9DE ash | #97C1F7 ice blue | #F8B793 apricot | Your avatar, focus ring, read ticks, `{ }` |
| `--color-attention` | #F5C518 pencil yellow | #97C1F7 | #F8B793 | Only for things that need you: Review changes, unread counts, Suggested |
| `--color-waiting` | #B8BCC3 ash | #F5B544 | #F5B544 | Waiting status, reconnecting spinner. Always paired with a text label |

The same in every theme:
- **Status colors:**
  - passing #4ADE80
  - failed #FF7B72, with error text in #FF9D96
  - merged #B392F0
- **Secret chats:**
  - #F28CC4, on surface #241A1F
  - line #5E3A4C, raised #3A2430
- **Avatar fills:**
  - teal #9FD8C6 with ink #0E2A22
  - violet #C9B8F5 with ink #21183D

Contrast: muted text measures 6.5:1 on Raised, and pencil yellow measures 10.5:1 with its text. Red and green never carry meaning alone; there is always a word beside them ("Not sent", "passing").

## Type

- **Onest** (400, 500, 600) for everything. **JetBrains Mono** (400, 500) for code, usernames, repo names and branches.
- **Phone sizes:**
  - Display 40/1.05, tracking −0.04em (sign-in headline)
  - Title 34–36/1.05 (step titles)
  - Heading 22, weight 600 (Chats)
  - Body 15.5, or 15 on desktop
  - Small 13.5–14.5
  - Caption 12–12.5
- Inputs are 16 px on phones so iOS does not zoom.
- Other scripts use the device font. Noto Sans Arabic is included for the screenshots only.

## Spacing, sizes, corners

- **Spacing:** gaps mostly step 4, 6, 8, 10, 12, 14, 16, 20, 24. Screen edges are 12–20 px on phone and 20–28 px on desktop.
- **Touch targets:** at least 44 px.
- **Corners:**
  - 8: small buttons
  - 12: inputs and desktop rows
  - 14: chat rows and composer
  - 20: bubbles
  - 24: sheets and cards
  - pill: chips and buttons
  - full: avatars
- Bubble tails are a 6 px corner on the last message of a group.
- **Depth** comes from lighter surfaces and thin rings, not borders: `--shadow-ring-line`, `--shadow-divider-*`. Floating layers use `--shadow-elevation-card`, `-menu`, `-dialog` and `-sheet`.

## Motion

- **Press:** scale 0.97 over 160 ms on `--ease-out` (cubic-bezier(0.23, 1, 0.32, 1)).
- **Menus and dialogs:** enter from scale 0.96 over 200 ms. **Phone sheets:** rise over 420 ms on `--ease-drawer` (cubic-bezier(0.32, 0.72, 0, 1)).
- **Desktop intro:** the app behind the card sharpens step by step: blur 28, 18, 10, 4, then 0.
- **Keyboard:** nothing animates when opened from the keyboard.
- **Reduced motion:** turns these off and slows the spinner.

## Icons

Inline SVG with a 2 px stroke on a 24 px grid, colored with `currentColor` or `.icon-stroke-*`. No emoji as icons. Back arrows and other directional icons mirror in right to left.
