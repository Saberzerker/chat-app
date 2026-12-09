import './demo/joinLink' // first: takes a share link's token out of the address before anything else runs
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { APP_NAME } from './app-name'
import { chosenLanguage, deviceLanguage, setLanguage } from './lang/i18n'
import { applySavedTheme } from './theme/theme'
import { startSession } from './session/session'
import './styles/fonts.css'
import './styles/tokens.css'
import './styles/components.css'
import './styles/app.css'

applySavedTheme()
document.title = APP_NAME
startSession()
// <html lang> and <html dir> are set before the first React render, so the first paint is already right.
void setLanguage(chosenLanguage() ?? deviceLanguage()).then(() =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  ),
)
