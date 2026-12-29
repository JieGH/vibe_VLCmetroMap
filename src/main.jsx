import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import { I18nProvider } from './i18n'
import { Capacitor } from '@capacitor/core'
import { applyUiZoom } from './utils/uiScale'
import { isAndroid } from './utils/platform'
// Before the first render, so the layout is measured at its final size.
applyUiZoom(Capacitor.getPlatform())
// The Android app lifts the top bar to sit just under its status bar (index.css --bar-lift); web and iOS keep their place.
if (isAndroid()) document.documentElement.classList.add('android')

// The Capacitor app draws the same interface as the website and the iOS app. The Material 3 skin
// of ADR-0009 is gone; the Android-only behaviour (location rationale, settings shortcut)
// stays, gated by isAndroid() where it is used. Back is also on the website in Android browsers (isAndroidWebWithBack).
const render = () => createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <I18nProvider>
        <App />
      </I18nProvider>
    </ErrorBoundary>
  </StrictMode>,
)

// DEV only: ?sim=<scenario> installs the GPS emulator (docs/testing/journey-emulation.md) before the app reads the clock or location.
if (import.meta.env.DEV && new URLSearchParams(window.location.search).has('sim')) {
  import('./dev/gpsSim/browser.js').then((m) => m.installSim(window.location.search)).catch((e) => console.error('[gpsSim]', e)).finally(render)
} else render()
