import React from 'react'
import ReactDOM from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import App from './App'
import { queryClient } from './lib/queryClient'
import { applyTheme, useUi } from './store/ui'
import { wireConnectivity } from './offline/sync'
import { markStartup, measureStartup, startStartupDiagnostics } from './lib/startupPerformance'
import './index.css'

startStartupDiagnostics()
markStartup('react-bootstrap')
applyTheme(useUi.getState().theme)
useUi.subscribe((s, p) => { if (s.theme !== p.theme) applyTheme(s.theme) })
useUi.subscribe((s) => { document.documentElement.lang = s.lang })
void measureStartup('indexeddb-queue-hydration', () => wireConnectivity())
  .catch((reason: unknown) => console.error('Could not restore the offline sales queue:', reason))

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><QueryClientProvider client={queryClient}><App /></QueryClientProvider></React.StrictMode>,
)
