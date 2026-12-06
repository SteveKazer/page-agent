import { handlePageControlMessage } from '@/agent/RemotePageController.background'
import { handleTabControlMessage } from '@/agent/TabsController.background'
import { handleCdpInputMessage, initCdpInput } from '@/agent/cdp.background'
import { initSidePanelScope } from '@/agent/sidePanel.background'

export default defineBackground(() => {
	console.log('[Background] Service Worker started')
	initCdpInput()

	// generate user auth token

	chrome.storage.local.get('PageAgentExtUserAuthToken').then((result) => {
		if (result.PageAgentExtUserAuthToken) return

		const userAuthToken = crypto.randomUUID()
		chrome.storage.local.set({ PageAgentExtUserAuthToken: userAuthToken })
	})

	// message proxy

	chrome.runtime.onMessage.addListener((message, sender, sendResponse): true | undefined => {
		if (message.type === 'TAB_CONTROL') {
			return handleTabControlMessage(message, sender, sendResponse)
		} else if (message.type === 'PAGE_CONTROL') {
			return handlePageControlMessage(message, sender, sendResponse)
		} else if (message.type === 'CDP_INPUT') {
			return handleCdpInputMessage(message, sender, sendResponse)
		} else {
			sendResponse({ error: 'Unknown message type' })
			return
		}
	})

	// external messages (from localhost launcher page via externally_connectable)

	chrome.runtime.onMessageExternal.addListener((message, sender, sendResponse) => {
		if (message.type === 'OPEN_HUB') {
			openOrFocusHubTab(message.wsPort).then(() => {
				if (sender.tab?.id) chrome.tabs.remove(sender.tab.id)
				sendResponse({ ok: true })
			})
			return true
		}
	})

	// setup

	// Let Chrome open the panel natively on a toolbar click. This is the only
	// reliable path: `sidePanel.open()` needs a user gesture that a service
	// worker loses across an await, and the click fires no `action.onClicked`
	// when this behavior is on.
	chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {})
	initSidePanelScope({ endActiveTask: endTask })

	// On startup / install, clear stale task markers left by an interrupted run
	// (e.g. the side panel closed mid-task). This only resets task state; it
	// never affects whether the panel can open.
	void resetStaleTaskState()
	chrome.runtime.onInstalled.addListener(() => void resetStaleTaskState())

	// Closing the task's tab group ends the task.
	chrome.tabGroups.onRemoved.addListener((group) => {
		void endTaskIfGroupMatches(group.id)
	})

	// The side panel keeps a long-lived port open. When it disconnects (user
	// closed the panel / clicked the close button), treat the task as ended so
	// the next click starts fresh.
	chrome.runtime.onConnect.addListener((port) => {
		if (port.name !== SIDE_PANEL_PORT) return
		sidePanelPort = port
		port.onDisconnect.addListener(() => {
			if (sidePanelPort === port) sidePanelPort = null
			void endTask()
		})
	})
})

const SIDE_PANEL_PORT = 'page-agent-sidepanel'
const TASK_MARKERS = ['taskGroupId', 'isAgentRunning', 'agentHeartbeat']
const HEARTBEAT_FRESH_MS = 5_000

/** Live panel port: lets the background stop an agent that is still mounted. */
let sidePanelPort: chrome.runtime.Port | null = null

/**
 * If the agent is marked running but there is no fresh heartbeat (the side
 * panel that owns the task is gone), drop the stale markers.
 */
async function resetStaleTaskState() {
	try {
		const { isAgentRunning, agentHeartbeat } = (await chrome.storage.local.get([
			'isAgentRunning',
			'agentHeartbeat',
		])) as { isAgentRunning?: boolean; agentHeartbeat?: number }
		const fresh =
			typeof agentHeartbeat === 'number' && Date.now() - agentHeartbeat < HEARTBEAT_FRESH_MS
		if (isAgentRunning && !fresh) {
			await chrome.storage.local.remove(TASK_MARKERS)
		}
	} catch {
		/* ignore */
	}
}

async function endTaskIfGroupMatches(groupId: number) {
	try {
		const { taskGroupId } = (await chrome.storage.local.get('taskGroupId')) as {
			taskGroupId?: number
		}
		if (taskGroupId === groupId) await endTask()
	} catch {
		/* ignore */
	}
}

async function endTask() {
	try {
		// The panel page may still be alive (e.g. it was only hidden when the
		// user switched tabs). Tell it to stop its agent before we allocate a
		// fresh instance somewhere else.
		try {
			sidePanelPort?.postMessage({ type: 'END_TASK' })
		} catch {
			/* port already gone */
		}

		const { taskGroupId } = (await chrome.storage.local.get('taskGroupId')) as {
			taskGroupId?: number
		}

		// Clear the task markers first. This (a) tells the content scripts to
		// drop the mask/highlights immediately, and (b) prevents re-entrancy:
		// dissolving the group fires tabGroups.onRemoved, whose listener routes
		// back here — by then taskGroupId is already gone so it won't match.
		await chrome.storage.local.set({ isAgentRunning: false })
		await chrome.storage.local.remove(['taskGroupId', 'agentHeartbeat'])

		// Dissolve the task's tab group so closing the panel doesn't leave an
		// orphaned "PageAgent(...)" group in the tab strip. The tabs stay open;
		// we pull them out of the group and Chrome deletes the now-empty group.
		// Note: chrome.tabGroups exposes no remove() method — ungroup() is the
		// correct API (Chrome 88+).
		if (typeof taskGroupId === 'number') {
			try {
				const tabs = await chrome.tabs.query({ groupId: taskGroupId })
				const tabIds = tabs.map((t) => t.id).filter((id): id is number => typeof id === 'number')
				if (tabIds.length > 0) await chrome.tabs.ungroup(tabIds as [number, ...number[]])
			} catch {
				/* group may already be gone */
			}
		}
	} catch {
		/* ignore */
	}
}

async function openOrFocusHubTab(wsPort: number) {
	const hubUrl = chrome.runtime.getURL('hub.html')
	const existing = await chrome.tabs.query({ url: `${hubUrl}*` })

	if (existing.length > 0 && existing[0].id) {
		await chrome.tabs.update(existing[0].id, {
			active: true,
			url: `${hubUrl}?ws=${wsPort}`,
		})
		return
	}

	await chrome.tabs.create({ url: `${hubUrl}?ws=${wsPort}`, pinned: true })
}
