# Brief for coding agents: dev chat app, Stage 2

Rebuild these screens in React. The HTML here is the design, not production code. Match it closely, then structure it your own way.

## What is in this folder

| Path | What it is |
|---|---|
| `phone/*.html` | 22 phone states at 390 × 844 |
| `desktop/*.html` | 21 desktop states at 1440 × 900 |
| `screenshots/` | One PNG per state (phone at 2×, desktop at 1×) |
| `css/tokens.css` | Every design value: colors for the three themes, type, spacing, sizes, corners, shadows, motion |
| `css/components.css` | Repeated parts (buttons, chips, inputs, avatars, badges, chat rows, bubbles, banner, sheet, dialog, tab bar, rail) with hover, pressed, focus and disabled states |
| `css/layout.css` | One-off placement per screen (`.x-…` classes). Rebuild with your own layout code; keep the values |
| `css/fonts.css`, `fonts/` | Onest, JetBrains Mono, Noto Sans Arabic (all SIL Open Font License 1.1) |
| `screens.md` | Every state: what it is for, and where each button leads |
| `components.md` | Component table for React: class, variants, props, states |
| `style-guide.md` | One-page summary of colors, type, spacing and motion |

Open any HTML file directly in a browser; no build step.

## Rules to keep

1. **Tokens only.** Use the variables in `tokens.css`; don't type raw hex or px values in components.
2. **Themes.** `data-theme` on `<html>`: `graphite` (default), `midnight`, `ember`. Only color tokens change between themes. In Graphite, the attention color is pencil yellow and the "waiting" status is ash grey; in the other two, waiting is yellow.
3. **Attention color** (`--color-attention`) is only for things that need the person: Review changes, unread counts, Suggested. Nothing else.
4. **Right to left.** All CSS uses logical properties (start and end, never left and right). Arabic pages set `dir="rtl"` on `<html>` and the layout mirrors by itself. Code, links, usernames and repo names stay left to right: wrap them in `<bdi>` or `dir="ltr"`.
5. **Text grows.** The UI runs in about 100 languages by automatic translation. No fixed heights or widths on text. Labels may wrap to 2 lines, then cut with "…", with the full text on hover or long-press.
6. **GitHub words stay in English** in every language: pull request, issue, fork, commit, branch, repo.
7. **Hover only with a mouse.** Hover styles sit inside `@media (hover:hover) and (pointer:fine)`. Touch gets press feedback instead: scale 0.97 over 160 ms.
8. **Motion.**
   - Nothing animates when opened from the keyboard; set `data-opened-by="keyboard"` and the menu skips its animation.
   - Menus open from 0.96 scale over 200 ms with `--ease-out`.
   - Phone sheets rise over 420 ms with `--ease-drawer` and can be dragged down.
   - Reduced motion turns these off.
9. **Inputs are 16 px on phones,** so iOS does not zoom.
10. **Secret chats are never translated,** and have no attach button.

## Flows

- **Order:** language (before sign-in) → sign-in → profile setup → Get started → chats.
- **Desktop:** language, sign-in, profile and Get started sit on a card over the app, which is blurred and gets sharper at each step: 28, 18, 10, 4 px, then the reveal.
- **Phone:** the same steps slide up, with no blur.
- **Google sign-in:** Connect GitHub is optional. Without it, Repo rooms shows "Open an invite link" or "Connect GitHub".
- **New chat:** a bottom sheet on phone and a centered dialog on desktop, both with the Secret switch.
- **Returning users** see a short splash, then their chats.

## Known gaps: please don't invent these, ask

- Loading skeletons, the demo banner for Alice and Bob, the notification prompt after the first message, translating and translation-failed states, device-offline wording.
- Everything on the canvas page "Still to design": secret chat, groups, threads, settings, search, notes, repo room views, media viewer, forward picker.
- The product name is a placeholder: `[App name]`.

## Honest notes

- **Spacing and corner tokens are named by their pixel value** (`--space-14`, `--radius-20`) because the design uses irregular steps. Keep them for this stage so screens match; folding them onto a smaller scale is a separate task.
- **Pixel check:** 42 of 43 pages are pixel-identical to the design canvas. The one difference is the reconnecting spinner, caught at a different angle.
- **Arabic font:** Onest has no Arabic letters. The decided product rule is the device font for Arabic and other scripts. Noto Sans Arabic is included only so the screenshots match the canvas.
