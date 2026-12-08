// Was the last thing the person did a key press? Dialogs opened from the keyboard skip their opening animation.
let keyboard = false
if (typeof document !== 'undefined') {
  document.addEventListener('keydown', () => (keyboard = true), true)
  document.addEventListener('pointerdown', () => (keyboard = false), true)
}
export const lastInputWasKeyboard = () => keyboard
