import React from 'react'
import ReactDOM from 'react-dom/client'

import { ErrorBoundary } from '@/components/ErrorBoundary'

import App from './App'

import '@/assets/index.css'

// Keep a long-lived port to the background while the side panel is open.
// When the user closes the panel (or the popup window), this page is destroyed
// and the port disconnects — the background treats that as "task ended" and
// clears the stale task markers, so the next click starts completely fresh.
// The reference is held at module scope so the port is never GC'd prematurely.
const sidePanelPort = chrome.runtime.connect({ name: 'page-agent-sidepanel' })

// The background may end this instance (switching to another tab and allocating
// a new one). Forward it to React so a still-mounted agent stops instead of
// running invisibly.
sidePanelPort.onMessage.addListener((message) => {
	if (message?.type === 'END_TASK') window.dispatchEvent(new Event('page-agent:end-task'))
})

// Sync dark mode with system preference
const syncDarkMode = () => {
	document.documentElement.classList.toggle(
		'dark',
		matchMedia('(prefers-color-scheme: dark)').matches
	)
}
syncDarkMode()
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', syncDarkMode)

ReactDOM.createRoot(document.getElementById('root')!).render(
	<React.StrictMode>
		<ErrorBoundary>
			<App />
		</ErrorBoundary>
	</React.StrictMode>
)
