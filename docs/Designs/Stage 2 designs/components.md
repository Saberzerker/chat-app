# Components for React

CSS classes are in `css/components.css`. Sizes and placement that differ per screen are in `css/layout.css`.

| Component | CSS class | Variants | Props | States |
|---|---|---|---|---|
| Button | `.btn-primary`, `.btn-secondary` | Primary (Text fill), secondary (Surface with a line ring). Sizes on the canvas: 52 px (full-width actions), 46 and 40 px (inline), 32 to 34 px (small) | `variant`, `size`, `icon`, `busy`, `disabled`, `onClick` | Hover (mouse only), pressed (scale 0.97, 160 ms), focus ring (2 px accent, keyboard only), disabled (40% opacity), busy (spinner, label "Waiting for GitHub…", stays at full strength) |
| Chip (folder filter) | `.chip` | Active (Text fill), inactive (Surface) | `label`, `count`, `active` | Hover, pressed, focus |
| Text input | `.input` | Default, focused (2 px accent ring), error (2 px danger ring plus message), read-only (Raised fill, "From GitHub") | `label`, `value`, `placeholder`, `error`, `readOnly`, `optional` | Focus, error |
| Search field | `.input` plus layout | With clear button | `value`, `onClear` | Focused |
| Switch | layout classes | Off, on | `checked`, `label`, `description` | Label names the ON state |
| Avatar | `.avatar` plus `.avatar-28` … `.avatar-80` | Person (round), group (rounded square), secret (lock), not on the app (outline), online dot | `name`, `src`, `size`, `kind`, `online` | — |
| Unread badge | `.badge` | — | `count` | — |
| Chat row | `.chat-row` and `.row` | Default, unread (attention time and badge), selected (Raised plus line ring), secret (pink) | `title`, `preview`, `time`, `unread`, `online`, `kind`, `selected` | Hover (mouse), selected (`aria-current="page"`) |
| Message bubble | `.bubble`, `.bubble-in`, `.bubble-out` | Received or sent. The tail goes on the last message of a group, and corners mirror in right to left | `text`, `direction`, `status`, `translatedFrom`, `isFirstInGroup`, `isLastInGroup` | Sending (70% opacity, "Sending…"), failed (danger ring, "Not sent", Retry, Delete), read (double tick in accent) |
| Translated note | layout classes | — | `fromLanguage`, `onShowOriginal` | — |
| GitHub link card | layout classes plus `.mono` | Open pull request (green label), merged (purple label) | `repo`, `number`, `title`, `state` | Hover |
| Composer | layout classes | Empty (Send disabled), typing | `placeholder`, `onSend` | Enter sends, Shift+Enter adds a new line (desktop) |
| Reconnecting banner | `.banner` | — | `message` | `role="status"`; spinner in the waiting color |
| Bottom sheet (phone) | `.sheet-panel` plus `.sheet` | New menu, New chat | `title`, `onClose`, `children` | Rises over 420 ms on `--ease-drawer`; drag down to close |
| Dialog (desktop) | `.dialog` plus `.pop` | New chat | `title`, `onClose`, `children` | Esc closes; opens over 200 ms; no animation when opened from the keyboard |
| Menu (desktop New) | `.pop` plus layout | Items with shortcut keys N, G, R | `items` | Same as dialog |
| Tab bar (phone) | `.tabbar` | 4 tabs: Chats, Repo rooms, Notes, Search | `active` | `aria-current="page"` |
| Rail (desktop) | `.rail`, `.rail-link` | Same 4 items plus the profile avatar | `active` | Hover (mouse) |
| Spinner | `.spin` | — | `size` | Slows under reduced motion |
| Key hint | `kbd` | — | `keys` | — |
| Visually hidden label | `.visually-hidden` | — | — | — |
| Icons | inline SVG, `.icon-stroke-*` | Stroke 2 px, 24 px grid; directional icons mirror in right to left | `name`, `size` | — |
