# Style guide: what is new in Stages 3 to 7

Everything from Stage 2's `style-guide.md` still applies (themes, type, spacing, corners, motion, icons). All values live in `css/tokens.css`. This page lists only the additions.

## New fixed colors (same in every theme)

- **Secret chat screen** (Stage 3 to 7 design):
  - ground #140E12, surface #1D1319, received bubble #2A1B24
  - sent bubble and frame #F28CC4 with text #2B0F1F
  - soft text #D6B5C7, muted text #C9A3B8, line #5E3A4C
  - These differ from the lighter Stage 2 set. Confirm which one is final.
- **Danger:** destructive buttons use #FF7B72 with text #2A0A08; the strong danger ring is #5A3431.
- **Avatar fills** added: peach #F5C9A0 (ink #2E1A08), blue #A8C8F0 (ink #0E1E33), rose #F0B8C8 (ink #33101D), lime #D9E3A0 (ink #222A06), next to Stage 2's teal and violet.
- **Overlays:** scrim light, medium and strong (black at 0.35, 0.55, 0.6), viewer backdrop (#060607 at 0.94).
- **Mock images:** two greys, `--color-placeholder-high` and `-low`, stand in for photos.
- **Appearance swatches** use fixed hex values for each theme's ground and accent (`--color-swatch-…`) so a theme can be previewed while another is active.
- **Search highlight:** `mark` uses the attention color at 30% over transparent, so it follows the theme.

## Use rules for the new colors

- Red and green never carry meaning alone; PR, issue and CI states always have a word beside the color.
- The secret palette is used only inside secret chats and their list rows. Do not use pink anywhere else.
- Attention color stays reserved: unread counts, Review changes, Suggested.

## Layout patterns

- **Dialog widths on desktop:** 440 (confirmations), 480 to 520 (pickers and forms), 560 (edit group, join requests), 640 (quick search), 900 by 620 (settings with a section list).
- **Desktop panels:** right panel 320 to 380 wide, with a 64 px header and a close button; the chat list column is 340 wide; the rail is 68.
- **Repo room on desktop:** rooms list 280, repo views flexible, room chat 400 to 440, optional details panel 320.
- **Phone sheets:** top margin 54 to 200 depending on content; always a drag handle and a close button.
- **Touch targets** are at least 44 px; some desktop icon buttons are 36 to 40 px and are mouse-only.

## Motion additions

- Typing dots: staggered, 1.1 s loop (`.dot`); off under reduced motion.
- Dialogs, quick search and menus use the same `.pop` entrance as Stage 2.
