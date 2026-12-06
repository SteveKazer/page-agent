/**
 * background logics for RemotePageController
 * - redirect messages from RemotePageController(Agent, extension pages) to ContentScript
 */

export function handlePageControlMessage(
	message: {
		type: 'PAGE_CONTROL'
		action: string
		payload: any
		targetTabId: number
		targetFrameId?: number
	},
	sender: chrome.runtime.MessageSender,
	sendResponse: (response: unknown) => void
): true | undefined {
	const PREFIX = '[RemotePageController.background]'

	const debug = console.debug.bind(console, `\x1b[90m${PREFIX}\x1b[0m`)

	const { action, payload, targetTabId, targetFrameId } = message

	if (action === 'get_my_tab_id') {
		debug('get_my_tab_id', sender.tab?.id, sender.frameId)
		sendResponse({ tabId: sender.tab?.id || null, frameId: sender.frameId ?? 0 })
		return
	}

	if (action === 'get_frames_browser_state') {
		getFramesBrowserState(targetTabId)
			.then(sendResponse)
			.catch((error) => {
				console.error(PREFIX, error)
				sendResponse({
					success: false,
					error: error instanceof Error ? error.message : String(error),
				})
			})
		return true
	}

	// proxy to the content script in the frame that owns the element index
	sendMessageToTab(
		targetTabId,
		{
			type: 'PAGE_CONTROL',
			action,
			payload,
		},
		targetFrameId ?? 0
	)
		.then((result) => {
			sendResponse(result)
		})
		.catch((error) => {
			console.error(PREFIX, error)
			sendResponse({
				success: false,
				error: error instanceof Error ? error.message : String(error),
			})
		})

	return true // async response
}

interface FrameState {
	frameId: number
	parentFrameId: number
	url: string
	state: any
	elementCount: number
	indexOffset: number
	error?: string
}

/**
 * Build one globally indexed browser state across the top document and every
 * readable frame. Each frame keeps its own PageController; the offset makes an
 * element index unambiguous without relying on cross-origin DOM access.
 */
async function getFramesBrowserState(tabId: number) {
	const frames = await chrome.webNavigation.getAllFrames({ tabId })
	const readableFrames = (frames || [])
		.filter((frame) => frame.frameId === 0 || !isRestrictedFrameUrl(frame.url))
		.sort((a, b) => a.frameId - b.frameId || a.parentFrameId - b.parentFrameId)

	// A freshly opened tab may not have its content script injected yet.
	// Retry briefly so the first observation after navigation can still succeed.
	const readFrameState = async (frameId: number, attempts = 3): Promise<any> => {
		let last: any = null
		for (let i = 0; i < attempts; i++) {
			try {
				const state = await sendMessageToTab(
					tabId,
					{ type: 'PAGE_CONTROL', action: 'get_browser_state', payload: [] },
					frameId
				)
				if (state && state.success !== false) return state
				last = state
			} catch (error) {
				last = error
			}
			if (i < attempts - 1) await new Promise((resolve) => setTimeout(resolve, 250))
		}
		return last
	}

	const results = await Promise.all(
		readableFrames.map(async (frame): Promise<FrameState | null> => {
			const state = await readFrameState(frame.frameId)
			const failed =
				!state ||
				state.success === false ||
				state instanceof Error ||
				typeof state?.content !== 'string'
			if (failed) {
				return {
					frameId: frame.frameId,
					parentFrameId: frame.parentFrameId,
					url: frame.url || '',
					state: null,
					elementCount: 0,
					indexOffset: 0,
					error:
						(typeof state?.error === 'string' && state.error) ||
						(state instanceof Error ? state.message : 'Frame is not readable'),
				}
			}
			const elementCount = countIndexedElements(state.content || '')
			return {
				frameId: frame.frameId,
				parentFrameId: frame.parentFrameId,
				url: state.url || frame.url || '',
				state,
				elementCount,
				indexOffset: 0,
			}
		})
	)

	let offset = 0
	const frameStates: FrameState[] = []
	for (const result of results) {
		if (!result) continue
		result.indexOffset = offset
		offset += result.elementCount
		frameStates.push(result)
	}

	const top = frameStates.find((frame) => frame.frameId === 0)
	if (!top?.state) {
		// Graceful degradation: return a readable, retryable placeholder instead of
		// failing the whole task. The agent can then `wait` or navigate to a page.
		return {
			success: true,
			url: top?.url || '',
			title: '',
			header:
				'Frames detected: 0 readable. The top-level page is not readable yet — it may still be loading, or the current tab is not a normal web page.',
			content:
				'(empty page. The current page is not readable yet. If you just navigated, use wait a moment and observe again; if this tab is a browser/internal page, use open_new_tab to open a regular https:// page first.)',
			footer: '',
			frameCount: frameStates.length,
			readableFrameCount: 0,
			indexRanges: [],
		}
	}

	const frameSections = frameStates.map((frame) => {
		const role = frame.frameId === 0 ? 'top' : 'iframe'
		const relation = frame.parentFrameId >= 0 ? ` parent_frame=${frame.parentFrameId}` : ''
		if (!frame.state) {
			return `<frame id="${frame.frameId}" role="${role}"${relation} url="${escapeXml(frame.url)}" status="unreadable">\n${escapeXml(frame.error || 'Frame is not readable')}\n</frame>`
		}
		const shifted = shiftElementIndexes(frame.state.content || '', frame.indexOffset)
		const indexRange = frame.elementCount
			? `${frame.indexOffset}-${frame.indexOffset + frame.elementCount - 1}`
			: 'none'
		return `<frame id="${frame.frameId}" role="${role}"${relation} url="${escapeXml(frame.url)}" status="ready" index_range="${indexRange}">\n${shifted}\n</frame>`
	})

	return {
		...top.state,
		header:
			`Frames detected: ${frameStates.length} (${frameStates.filter((frame) => frame.state).length} readable). ` +
			`Element indexes are globally unique across frames.\n\n` +
			top.state.header,
		content: frameSections.join('\n\n'),
		frameCount: frameStates.length,
		readableFrameCount: frameStates.filter((frame) => frame.state).length,
		indexRanges: frameStates
			.filter((frame) => frame.elementCount > 0)
			.map((frame) => ({
				frameId: frame.frameId,
				url: frame.url,
				start: frame.indexOffset,
				end: frame.indexOffset + frame.elementCount - 1,
			})),
	}
}

function countIndexedElements(content: string): number {
	const indexes = new Set<number>()
	for (const match of content.matchAll(/(?:^|\n)\s*\*?\[(\d+)\]/g)) {
		indexes.add(Number(match[1]))
	}
	return indexes.size
}

function shiftElementIndexes(content: string, offset: number): string {
	if (!offset) return content
	return content.replace(/(^|\n)(\s*)\*?\[(\d+)\]/g, (_match, lineStart, indent, index) => {
		return `${lineStart}${indent}[${Number(index) + offset}]`
	})
}

function isRestrictedFrameUrl(url: string): boolean {
	return /^(about|chrome|edge|brave|opera|vivaldi|devtools|file|view-source):/i.test(url)
}

function escapeXml(value: string): string {
	return value
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')
}

/* -------------------------------------------------------------------------- */
/* Content script recovery                                                    */
/*                                                                            */
/* After the extension is reloaded, tabs that were already open do not have   */
/* the content script. Inject it on demand instead of asking the user to      */
/* refresh every page.                                                        */
/* -------------------------------------------------------------------------- */

const pendingInjections = new Map<number, Promise<void>>()

function isMissingReceiver(error: unknown): boolean {
	const message = error instanceof Error ? error.message : String(error)
	return /Receiving end does not exist|Could not establish connection|message port closed/i.test(
		message
	)
}

function getContentScriptFiles(): string[] {
	const manifest = chrome.runtime.getManifest()
	const files = (manifest.content_scripts || []).flatMap((entry) => entry.js || [])
	return [...new Set(files)]
}

async function pingContentScript(tabId: number, frameId: number): Promise<boolean> {
	try {
		const response = await chrome.tabs.sendMessage(
			tabId,
			{ type: 'PAGE_CONTROL', action: 'ping' },
			{ frameId }
		)
		return Boolean((response as { ok?: boolean } | undefined)?.ok)
	} catch {
		return false
	}
}

async function injectContentScript(tabId: number): Promise<void> {
	const tab = await chrome.tabs.get(tabId)
	const url = tab.url || ''
	if (/^(chrome|edge|brave|opera|vivaldi|devtools|about|view-source|file):/i.test(url)) {
		throw new Error(`Cannot inject the content script into ${url || 'this page'}`)
	}

	const files = getContentScriptFiles()
	if (!files.length) throw new Error('No content script registered in the manifest')

	try {
		await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files })
	} catch {
		// Some frames may be restricted; the top frame is still worth injecting.
		await chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, files })
	}
}

async function ensureContentScript(tabId: number, frameId: number): Promise<void> {
	if (await pingContentScript(tabId, frameId)) return

	const pending = pendingInjections.get(tabId)
	if (pending) {
		await pending
		return
	}

	const task = injectContentScript(tabId).finally(() => pendingInjections.delete(tabId))
	pendingInjections.set(tabId, task)
	await task
	// Give the freshly injected content script a moment to register its listener.
	await new Promise((resolve) => setTimeout(resolve, 120))
}

async function sendMessageToTab(tabId: number, message: unknown, frameId = 0): Promise<any> {
	try {
		return await chrome.tabs.sendMessage(tabId, message, { frameId })
	} catch (error) {
		if (!isMissingReceiver(error)) throw error
		await ensureContentScript(tabId, frameId)
		return chrome.tabs.sendMessage(tabId, message, { frameId })
	}
}
