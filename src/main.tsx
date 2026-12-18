import { applyMockDate } from './utils/mockDate'
applyMockDate()

import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import PracticeQrSheet from './practice/PracticeQrSheet'
import './index.css'

const params = new URLSearchParams(window.location.search)
const isQrSheet = params.get('practice') === 'qr'

// Scans not yet uploaded live only on this phone: ask the browser not to clear them when space runs low.
// It may refuse, and there is nothing to do if it does.
void navigator.storage?.persist?.().catch(() => {})

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {isQrSheet ? <PracticeQrSheet /> : <App />}
  </React.StrictMode>,
)
