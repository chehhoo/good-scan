import { applyMockDate } from './utils/mockDate'
applyMockDate()

import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import PracticeQrSheet from './practice/PracticeQrSheet'
import './index.css'

const params = new URLSearchParams(window.location.search)
const isQrSheet = params.get('practice') === 'qr'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {isQrSheet ? <PracticeQrSheet /> : <App />}
  </React.StrictMode>,
)
