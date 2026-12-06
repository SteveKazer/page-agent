/** Same path as `side_panel.default_path` in the manifest. */
const SIDE_PANEL_PATH = 'sidepanel.html'

const WINDOW_CLOSE_DELAY_MS = 1_200
const pendingWindowClose = new Map<number, ReturnType<typeof setTimeout>>()

/**
 * Scope the side panel to the running task's tab group.
 *
 * Chrome opens the panel itself when the toolbar icon is clicked
 * (`openPanelOnActionClick` in the background entrypoint). That native path
 * needs no user gesture, so the icon always responds even after a service
 * worker restart — unlike `sidePanel.open()`, whose gesture is lost as soon as
 * the click handler awaits anything.
 *
 * The panel is still one per window, so switching to a tab outside the task
 * group would leave the panel (and the task) visible there. Close it shortly
 * after such a switch; the close unmounts the panel page, which drops its
 * port and ends the task.
 */
export function initSidePanelScope(options: { endActiveTask: () => Promise<void> }) {
	// Clear any per-tab flag left by an older build that disabled the panel on
	// tabs outside the group. A disabled tab-specific panel would make Chrome
	// ignore the toolbar click on that tab.
	void enablePanelOnAllTabs()

	chrome.tabs.onActivated.addListener(({ tabId, windowId }) => {
		cancelScheduledClose(windowId)
		void isOutsideTaskGroup(tabId)
			.then((outside) => {
				if (outside) scheduleWindowClose(windowId)
			})
			.catch(() => {})
	})

	// A new instance was just allocated for `tabId`: a task running in another
	// group belongs to the previous instance and must not keep its state.
	chrome.sidePanel.onOpened?.addListener(({ tabId, windowId }) => {
		cancelScheduledClose(windowId)
		if (tabId == null) return
		void isOutsideTaskGroup(tabId)
			.then((outside) => {
				if (outside) return options.endActiveTask()
			})
			.catch(() => {})
	})

	// Closing the panel (the header's X, or the automatic close above) hides
	// the extension page without destroying it, so its port stays connected.
	// End the task here explicitly instead of waiting for a disconnect.
	chrome.sidePanel.onClosed?.addListener(({ windowId }) => {
		cancelScheduledClose(windowId)
		void options.endActiveTask()
	})
}

/** True when a task group is recorded and the tab does not belong to it. */
async function isOutsideTaskGroup(tabId: number): Promise<boolean> {
	const [{ taskGroupId }, tab] = await Promise.all([
		chrome.storage.local.get('taskGroupId') as Promise<{ taskGroupId?: number }>,
		chrome.tabs.get(tabId),
	])
	if (typeof taskGroupId !== 'number') return false
	return tab.groupId !== taskGroupId
}

function scheduleWindowClose(windowId: number) {
	cancelScheduledClose(windowId)
	const timer = setTimeout(() => {
		pendingWindowClose.delete(windowId)
		void closeWindowPanelIfOutside(windowId).catch(() => {})
	}, WINDOW_CLOSE_DELAY_MS)
	pendingWindowClose.set(windowId, timer)
}

function cancelScheduledClose(windowId: number) {
	const timer = pendingWindowClose.get(windowId)
	if (timer) clearTimeout(timer)
	pendingWindowClose.delete(windowId)
}

/** Close the window's panel when the active tab is outside the task group. */
export async function closeWindowPanelIfOutside(windowId: number): Promise<void> {
	const [active] = await chrome.tabs.query({ windowId, active: true })
	if (!active?.id) return
	if (!(await isOutsideTaskGroup(active.id))) return
	try {
		await chrome.sidePanel.close({ windowId })
	} catch {
		// No panel open in this window.
	}
}

async function enablePanelOnAllTabs(): Promise<void> {
	const tabs = await chrome.tabs.query({})
	await Promise.allSettled(
		tabs.flatMap((tab) =>
			tab.id != null
				? [chrome.sidePanel.setOptions({ tabId: tab.id, path: SIDE_PANEL_PATH, enabled: true })]
				: []
		)
	)
}
