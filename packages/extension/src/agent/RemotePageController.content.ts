/**
 * content script for RemotePageController
 */
import { PageController } from '@page-agent/page-controller'

/**
 * How long the side panel may stay silent (no heartbeat) before the content
 * script treats the task as dead and wipes the mask + highlights.
 *
 * Keep this generous: a short gap is normal during long LLM "thinking" calls,
 * when the side panel's 1s timer gets throttled or its main thread is busy
 * rendering history. A tight threshold (e.g. 2s) made the poll wipe every
 * highlight box and hide the cursor on every thinking pause, so the on-screen
 * overlays flickered on/off. Closing the panel cleanly is handled immediately
 * by the background port-disconnect handler (it sets isAgentRunning=false), so
 * this is only a crash-recovery fallback.
 */
const HEARTBEAT_DEAD_MS = 25_000

export function initPageController() {
	let pageController: PageController | null = null
	let intervalID: number | null = null

	const myIdentityPromise = chrome.runtime
		.sendMessage({ type: 'PAGE_CONTROL', action: 'get_my_tab_id' })
		.then((response) => response as { tabId: number | null; frameId: number })
		.catch((error) => {
			// After the extension is reloaded/updated this content script's context
			// is invalidated and messaging throws. Don't log it as an error.
			if (/context invalidated/i.test(error?.message ?? '')) return null
			console.error('[RemotePageController.ContentScript]: Failed to get my tab id', error)
			return null
		})

	/**
	 * Stop polling and release resources. Used when the extension context is
	 * invalidated (extension reloaded/updated) so the orphaned content script
	 * doesn't keep throwing "Extension context invalidated" every 500ms.
	 */
	function teardown() {
		if (intervalID != null) {
			clearInterval(intervalID)
			intervalID = null
		}
		if (pageController) {
			try {
				pageController.dispose()
			} catch {
				/* ignore */
			}
			pageController = null
		}
	}

	function getPC(): PageController {
		if (!pageController) {
			pageController = new PageController({
				enableMask: false,
				// Extract the FULL page, not just the (narrowed) viewport. The
				// side panel docks beside the tab and shrinks `window.innerWidth`,
				// which made elementFromPoint-based viewport filtering drop every
				// element on the right side — the agent then "couldn't see" them.
				// -1 disables viewport filtering so all in-DOM elements are indexed
				// regardless of how narrow the side panel makes the page.
				viewportExpansion: -1,
				// Route every agent click and Enter press through the browser's trusted
				// CDP input pipeline instead of synthetic, popup-blocked DOM events.
				nativeInput: {
					click: async (x, y) => {
						const response = await chrome.runtime.sendMessage({
							type: 'CDP_INPUT',
							action: 'click',
							x,
							y,
						})
						if (!response?.success) throw new Error(response?.error || 'CDP click failed')
					},
					key: async (key) => {
						const response = await chrome.runtime.sendMessage({
							type: 'CDP_INPUT',
							action: 'key',
							key,
						})
						if (!response?.success) throw new Error(response?.error || 'CDP key press failed')
					},
				},
			})
		}
		return pageController
	}

	intervalID = window.setInterval(async () => {
		try {
			// If the extension was reloaded/updated, this content script's context
			// is invalidated: chrome.runtime.id is gone and every chrome.* call
			// throws. Tear down and stop polling instead of throwing forever.
			if (!chrome?.runtime?.id) {
				teardown()
				return
			}

			const agentHeartbeat = (await chrome.storage.local.get('agentHeartbeat')).agentHeartbeat
			const now = Date.now()
			const agentInTouch =
				typeof agentHeartbeat === 'number' && now - agentHeartbeat < HEARTBEAT_DEAD_MS

			const isAgentRunning = (await chrome.storage.local.get('isAgentRunning')).isAgentRunning
			const currentTabId = (await chrome.storage.local.get('currentTabId')).currentTabId

			const identity = (await myIdentityPromise) ?? { tabId: null, frameId: -1 }
			const shouldShowMask =
				isAgentRunning && agentInTouch && currentTabId === identity.tabId && identity.frameId === 0

			if (shouldShowMask) {
				const pc = getPC()
				pc.initMask()
				await pc.showMask()
			} else {
				// await getPC().hideMask()
				if (pageController) {
					pageController.hideMask()
					pageController.cleanUpHighlights()
				}
			}

			if (!isAgentRunning && agentInTouch) {
				if (pageController) {
					pageController.dispose()
					pageController = null
				}
			}
		} catch (error) {
			const msg = error instanceof Error ? error.message : String(error)
			if (/context invalidated/i.test(msg)) {
				teardown()
				return
			}
			console.error('[RemotePageController.ContentScript] poll error', error)
		}
	}, 500)

	chrome.runtime.onMessage.addListener((message, sender, sendResponse): true | undefined => {
		if (message.type !== 'PAGE_CONTROL') {
			// sendResponse({
			// 	success: false,
			// 	error: `[RemotePageController.ContentScript]: Invalid message type: ${message.type}`,
			// })
			return
		}

		const { action, payload } = message

		if (action === 'ping') {
			sendResponse({ ok: true })
			return true
		}

		const methodName = getMethodName(action)

		const pc = getPC() as any

		switch (action) {
			case 'get_last_update_time':
			case 'get_browser_state':
			case 'update_tree':
			case 'clean_up_highlights':
			case 'click_element':
			case 'input_text':
			case 'press_enter':
			case 'select_option':
			case 'scroll':
			case 'scroll_horizontally':
			case 'execute_javascript':
			case 'upload_file':
				invokePageAction(pc, methodName, payload || [])
					.then((result: any) => sendResponse(result))
					.catch((error: any) =>
						sendResponse({
							success: false,
							error: error instanceof Error ? error.message : String(error),
						})
					)
				break

			default:
				sendResponse({
					success: false,
					error: `Unknown PAGE_CONTROL action: ${action}`,
				})
		}

		return true
	})
}

/** Translate a global cross-frame index back to the local frame index. */
function invokePageAction(pc: any, methodName: string, args: any[]): Promise<any> {
	const meta = args.at(-1)
	const indexOffset =
		meta && typeof meta === 'object' && typeof meta.indexOffset === 'number' ? meta.indexOffset : 0
	const localArgs = [...args]

	if (['clickElement', 'inputText', 'selectOption', 'uploadFile'].includes(methodName)) {
		localArgs[0] = Number(localArgs[0]) - indexOffset
	}

	if (methodName === 'scroll' || methodName === 'scrollHorizontally') {
		const options = localArgs[0]
		if (options && typeof options === 'object' && typeof options.index === 'number') {
			localArgs[0] = { ...options, index: options.index - indexOffset }
		}
	}

	return pc[methodName](...localArgs)
}

function getMethodName(action: string): string {
	switch (action) {
		case 'get_last_update_time':
			return 'getLastUpdateTime' as const
		case 'get_browser_state':
			return 'getBrowserState' as const
		case 'update_tree':
			return 'updateTree' as const
		case 'clean_up_highlights':
			return 'cleanUpHighlights' as const

		// DOM actions

		case 'click_element':
			return 'clickElement' as const
		case 'input_text':
			return 'inputText' as const
		case 'press_enter':
			return 'pressEnter' as const
		case 'select_option':
			return 'selectOption' as const
		case 'scroll':
			return 'scroll' as const
		case 'scroll_horizontally':
			return 'scrollHorizontally' as const
		case 'execute_javascript':
			return 'executeJavascript' as const
		case 'upload_file':
			return 'uploadFile' as const

		default:
			return action
	}
}
