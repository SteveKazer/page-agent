const attachedTabs = new Set<number>()
const attachingTabs = new Map<number, Promise<void>>()

export interface CdpInputMessage {
	type: 'CDP_INPUT'
	action: 'click' | 'key'
	x?: number
	y?: number
	key?: string
}

/** Keep the attached-tab set in sync when the user or Chrome detaches a debugger. */
export function initCdpInput() {
	chrome.debugger.onDetach.addListener((source) => {
		if (source.tabId != null) attachedTabs.delete(source.tabId)
	})
}

export function handleCdpInputMessage(
	message: CdpInputMessage,
	sender: chrome.runtime.MessageSender,
	sendResponse: (response: unknown) => void
): true | undefined {
	const tabId = sender.tab?.id
	if (tabId == null) {
		sendResponse({ success: false, error: 'CDP input requires a sender tab.' })
		return
	}

	void (async () => {
		await ensureAttached(tabId)
		if (message.action === 'click') {
			if (typeof message.x !== 'number' || typeof message.y !== 'number') {
				throw new Error('CDP click requires numeric x and y coordinates.')
			}
			await dispatchClick(tabId, sender.frameId ?? 0, message.x, message.y)
		} else if (message.action === 'key') {
			if (message.key !== 'Enter') throw new Error(`Unsupported CDP key: ${message.key}`)
			await dispatchEnter(tabId)
		} else {
			throw new Error(`Unknown CDP input action: ${String(message.action)}`)
		}
		sendResponse({ success: true })
	})().catch((error) => {
		sendResponse({
			success: false,
			error: error instanceof Error ? error.message : String(error),
		})
	})

	return true
}

async function ensureAttached(tabId: number): Promise<void> {
	if (attachedTabs.has(tabId)) return
	const pending = attachingTabs.get(tabId)
	if (pending) return pending

	const task = chrome.debugger
		.attach({ tabId }, '1.3')
		.then(() => {
			attachedTabs.add(tabId)
		})
		.finally(() => attachingTabs.delete(tabId))
	attachingTabs.set(tabId, task)
	return task
}

async function dispatchClick(tabId: number, frameId: number, x: number, y: number) {
	const point = await toTopFramePoint(tabId, frameId, x, y)
	const target = { tabId }
	await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', {
		type: 'mouseMoved',
		...point,
		button: 'none',
		buttons: 0,
	})
	await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', {
		type: 'mousePressed',
		...point,
		button: 'left',
		buttons: 1,
		clickCount: 1,
	})
	await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', {
		type: 'mouseReleased',
		...point,
		button: 'left',
		buttons: 0,
		clickCount: 1,
	})
}

/** CDP mouse coordinates use the top-level viewport, including for iframe elements. */
async function toTopFramePoint(tabId: number, frameId: number, x: number, y: number) {
	if (frameId === 0) return { x, y }

	await chrome.debugger.sendCommand({ tabId }, 'DOM.enable')
	const frameTree = (await chrome.debugger.sendCommand({ tabId }, 'Page.getFrameTree'))! as {
		frameTree: CdpFrameTreeNode
	}
	let currentFrameId = frameId
	while (currentFrameId !== 0) {
		const frame = await chrome.webNavigation.getFrame({ tabId, frameId: currentFrameId })
		// webNavigation's numeric frameId is NOT CDP's Page.FrameId. Resolve the
		// protocol id before asking DOM for the iframe's owner element.
		const cdpFrameId = findCdpFrameId(frameTree.frameTree, frame?.url)
		if (!cdpFrameId) throw new Error(`Cannot resolve CDP frame ${currentFrameId}`)
		const owner = await chrome.debugger.sendCommand({ tabId }, 'DOM.getFrameOwner', {
			frameId: cdpFrameId,
		})
		if (!owner?.backendNodeId)
			throw new Error(`Cannot locate iframe owner for frame ${currentFrameId}`)
		const result = await chrome.debugger.sendCommand({ tabId }, 'DOM.getBoxModel', {
			backendNodeId: owner.backendNodeId,
		})
		const content = (result as { model?: { content?: number[] } } | undefined)?.model?.content
		if (!content || content.length < 2) {
			throw new Error(`Cannot locate iframe bounds for frame ${currentFrameId}`)
		}
		x += content[0]
		y += content[1]
		currentFrameId = frame?.parentFrameId ?? 0
	}
	return { x, y }
}

interface CdpFrameTreeNode {
	frame: { id: string; url: string }
	childFrames?: CdpFrameTreeNode[]
}

function findCdpFrameId(node: CdpFrameTreeNode, url: string | undefined): string | null {
	if (url && node.frame.url === url) return node.frame.id
	for (const child of node.childFrames || []) {
		const match = findCdpFrameId(child, url)
		if (match) return match
	}
	return null
}

async function dispatchEnter(tabId: number) {
	const target = { tabId }
	const key = {
		key: 'Enter',
		code: 'Enter',
		windowsVirtualKeyCode: 13,
		nativeVirtualKeyCode: 13,
	}
	await chrome.debugger.sendCommand(target, 'Input.dispatchKeyEvent', {
		type: 'keyDown',
		...key,
		text: '\r',
		unmodifiedText: '\r',
	})
	await chrome.debugger.sendCommand(target, 'Input.dispatchKeyEvent', {
		type: 'keyUp',
		...key,
	})
}
