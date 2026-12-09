# Components for React: new in Stages 3 to 7

Stage 2's components (button, chip, input, avatar, badge, chat row, bubble, banner, sheet, dialog, tab bar, rail, spinner, key hint, icons) are used here unchanged. CSS classes are in `css/components.css`; classes marked "layout" are built from `css/layout.css` values.

| Component | CSS class | Variants | Props | States |
|---|---|---|---|---|
| Destructive button | `.btn-primary` plus layout (danger fill, `--color-on-danger` text) | Delete message, Log out | `label`, `onClick` | Same as button |
| Switch and checkbox | layout | Switch on or off; round checkbox in pickers | `checked`, `label`, `description` | Focus ring |
| Segmented control | layout | Mine and Shared with me | `items`, `value` | `role="tablist"`, selected tab raised |
| Person picker row | `.row` plus layout | With checkbox, with remove button (chips) | `person`, `selected`, `onToggle` | Hover (mouse), selected |
| Member row | `.row` plus layout | Admin label, remove, make admin | `person`, `role`, `onRemove`, `onMakeAdmin` | Hover |
| Message menu | `.pop` plus layout (desktop), `.sheet-panel` (phone) | Own or other message; reactions row on top | `items`, `reactions`, `onSelect` | Up and down keys; Esc closes; no animation from keyboard |
| Hover toolbar (desktop) | layout, `role="toolbar"` | Reactions, reply, forward, edit, more | `actions` | Shows on message hover and focus |
| Reply quote | layout | In a bubble, above the composer (with ×) | `author`, `text`, `deleted`, `onCancel` | "Message deleted" in italics when the original is gone |
| Edit-in-place field | layout | — | `value`, `minutesLeft`, `onSave`, `onCancel` | Enter saves, Esc cancels |
| Typing bubble | layout plus `.dot` | — | — | Three dots, staggered; no animation under reduced motion |
| Tick | inline SVG | Sent, delivered, read | `status` | Accent color when read |
| File card | layout | Sent (inverted), received | `name`, `size`, `kind` | Hover |
| Upload progress | layout plus `.spin` | Overlay on image or file | `percent`, `onCancel` | `role="status"` |
| Media viewer | layout, `role="dialog"` | Phone full screen, desktop with hover arrows | `items`, `index`, `onClose` | Arrow keys, Esc |
| Mention list | layout, `role="listbox"` | — | `people`, `onPick` | Up and down keys, Enter |
| Format toolbar | layout, `role="toolbar"` | Composer (floating), note editor (inline) | `actions` | Focus ring |
| Code block | layout plus `.mono` | With language label and Copy | `lang`, `code` | Hover on Copy |
| Notification prompt | layout, `role="dialog"` | Desktop card, phone sheet | `onAllow`, `onLater` | — |
| Repo card | layout plus `.mono` | In New room, in invitation | `repo`, `description`, `stats` | — |
| Repo tabs | layout, `role="tablist"` | Phone: Chat, Overview, last-used third tab; desktop: five tabs | `tabs`, `active` | `aria-current="page"` |
| PR, issue and file rows | `.row` plus layout | Status label in passing, waiting, merged, failed colors | `title`, `status`, `author`, `labels` | Hover |
| Status label | layout | Passing, waiting, merged, failed, always with text | `status` | — |
| Event row | layout | Colored dot per kind | `kind`, `text`, `time` | — |
| Invite link field | layout plus `.mono` | With Copy and Replace link | `url`, `expiresIn` | — |
| Join request row | layout | Approve, Decline | `person`, `askedAt` | — |
| GitHub-busy banner | `.banner` | — | `message`, `onRetry` | `role="status"` |
| Note card | `.row` plus layout | Mine (with linked chat or room), shared (with Read only label) | `title`, `snippet`, `link`, `from` | Hover, selected |
| Note editor | layout | Editable, read-only (with banner) | `title`, `blocks`, `readOnly` | Autosave label |
| Checklist item | layout | Checked (struck through), unchecked | `checked`, `text` | Focus ring |
| Translation note | layout | Translating (spinner), done (Show original), failed (Try again) | `status`, `fromLanguage` | `role="status"` or `role="alert"` |
| Search results | `.row` plus layout, `mark` | Grouped by type; highlights | `query`, `groups` | Hover |
| Filter chip group | layout | Single or multi select | `label`, `options`, `value` | — |
| Quick search (desktop) | `.pop` plus layout, `role="dialog"` | Empty (recent) and with results | `query`, `results` | Up and down keys, Enter, Esc |
| Secret frame | layout | 3 px pink ring inside the screen edge | — | Always on in secret chats |
| Secret chat bubble | layout (`--color-secret-chat-*`) | In, out | `text` | — |
| Blurred unavailable panel | layout | Desktop secret chat right panel | `reason` | `aria-hidden` content behind |
