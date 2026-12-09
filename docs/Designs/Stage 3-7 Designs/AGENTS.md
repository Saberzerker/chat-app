# Brief for coding agents: dev chat app, Stages 3 to 7

Rebuild these screens in React. The HTML here is the design, not production code. Match it closely, then structure it your own way. This package continues the Stage 2 package: same themes, same token names, same rules.

## What is in this folder

| Path | What it is |
|---|---|
| `phone/*.html` | 56 phone states at 390 × 844 |
| `desktop/*.html` | 59 desktop states at 1440 × 900 |
| `screenshots/` | One PNG per state (phone at 2×, desktop at 1×) |
| `css/tokens.css` | Every design value: colors for the three themes, type, spacing, sizes, corners, shadows, motion |
| `css/components.css` | Repeated parts, with hover, pressed, focus and disabled states |
| `css/layout.css` | One-off placement per screen (`.x-…` classes). Rebuild with your own layout code; keep the values |
| `css/fonts.css`, `fonts/` | Onest and JetBrains Mono (SIL Open Font License 1.1) |
| `screens.md` | Every state: what it is for, and where each button leads |
| `components.md` | New components for React, on top of Stage 2's |
| `style-guide.md` | What is new in colors and tokens since Stage 2 |

Open any HTML file directly in a browser; no build step.

## Using this with the Stage 2 package

- Token names are the same. Build one `tokens` file for the app: take the union of both `tokens.css` files. Where a token name exists in both, the value is the same.
- `components.css` and `layout.css` are generated per package. A component rule here is whatever every element in this package shares, so a class such as `.dialog` can differ slightly from Stage 2's. Build each component once in React so that it matches both sets of screenshots.
- Layout class names (`.x-…`) are content hashes and are only meaningful inside their own package.

## Rules to keep (same as Stage 2)

1. **Tokens only.** Use the variables in `tokens.css`; don't type raw hex or px values in components.
2. **Themes.** `data-theme` on `<html>`: `graphite` (default), `midnight`, `ember`. Only color tokens change between themes. The pages here are drawn in Graphite; check Midnight and Ember by changing `data-theme`.
3. **Attention color** (`--color-attention`) is only for things that need the person: unread counts, Review changes, Suggested.
4. **Right to left.** All CSS uses logical properties. Arabic was drawn only for Stage 2; none of these screens are drawn mirrored yet, but they use start and end throughout, so mirroring should work. Code, links, usernames and repo names stay left to right.
5. **Text grows.** No fixed heights or widths on text. Labels may wrap to 2 lines, then cut with "…".
6. **GitHub words stay in English**: pull request, issue, fork, commit, branch, repo.
7. **Hover only with a mouse**, inside `@media (hover:hover) and (pointer:fine)`. Touch gets press feedback.
8. **Motion.** Nothing animates when opened from the keyboard (`data-opened-by="keyboard"`). Menus and dialogs open from scale 0.96 over 200 ms. Phone sheets rise over 420 ms and can be dragged down. Reduced motion turns these off.
9. **Inputs are 16 px on phones.**
10. **Secret chats** are never translated, have no attach button and are text only.

## Patterns that are new in these stages

- **Phone uses sheets, desktop uses dialogs and the right panel:** thread, group info, forward picker, filters are bottom sheets on phone; thread and group info are a right panel on desktop; pickers and settings are centered dialogs.
- **Message menu:** long-press on phone; on desktop a hover toolbar and right-click menu.
- **Edit in place** works for 1 hour after sending. **Delete always asks first** and removes the message; "Message deleted" shows only inside quotes and threads.
- **Group ticks:** one tick sent, two delivered, filled when everyone has read. Groups show no "Seen by".
- **Forward** takes up to 5 chats.
- **Notification permission** is asked after the first message is sent.
- **Repo rooms:** phone has Chat, Overview and a third tab that shows the last view used. Desktop shows the rooms list, the repo views, and the room chat side by side, with an optional details panel (the rooms list hides while it is open).
- **Secret chat:** pink frame around the whole screen, lock and "Secret" label in the header, tinted bubbles. On desktop, the chat list takes the tint and the right panel shows the normal options blurred and marked unavailable.

## Placeholders and assumptions: please ask before relying on them

- File size limit **25 MB** and invite link lifetime **7 days** are placeholders (lifetime is still an open decision).
- Shared notes are drawn as **read-only copies**. The decisions doc says no live shared editing.
- Log out copy says secret chats are deleted on that device; this is inferred from "secret chats live on one device".
- Group tick meaning (filled when everyone has read) is an assumption.
- Translation examples use Spanish. Hindi and other scripts need a font that is not included.
- The product name is a placeholder: `[App name]`.

## Known gaps: please don't invent these, ask

- Loading skeletons, empty folders (Unread, Archived), unread divider and Jump to latest, returning-user splash, demo banner (Alice and Bob).
- Repo views Branches, Commits, Releases, Contributors; the repo side panel from a GitHub link in any chat; a "Discuss" action on repo items.
- Another person's profile card, the Join step of an invite link, the photo picker.
- Mirrored (Arabic) versions of these screens.

## Honest notes

- **Pixel check:** 114 of 115 pages match the design canvas within 0.3% of pixels. The exception is the phone "Reply quotes" page, where text sits 1 px lower than on the canvas; I did not find the cause.
- **Spacing and corner tokens are named by their pixel value** (`--space-14`, `--radius-20`), as in Stage 2.
- **Some tokens have generated names.** Colors used once (for example the Appearance swatches) are named `--color-swatch-…`, and a few ring shadows are named `--shadow-auto-…`. Rename them when you fold the scale.
- **Mock images** are gradient placeholders (`--color-placeholder-high` and `-low`).
- **Secret chat colors** are new tokens (`--color-secret-chat-…`); Stage 2 had a different, lighter set (`--color-secret-surface`). The canvas here is the later design; confirm which one wins before building.
