import { describe, expect, it, vi } from 'vitest'

async function setup() {
	vi.resetModules()

	const attach = vi.fn(async () => {})
	const sendCommand = vi.fn(async (_target: { tabId: number }, method: string) => {
		if (method === 'Page.getFrameTree') {
			return {
				frameTree: {
					frame: { id: 'top-frame', url: 'http://test/top' },
					childFrames: [{ frame: { id: 'cdp-frame-5', url: 'http://test/frame' } }],
				},
			}
		}
		if (method === 'DOM.getFrameOwner') return { backendNodeId: 99 }
		if (method === 'DOM.getBoxModel') {
			return { model: { content: [100, 200, 300, 200, 300, 400, 100, 400] } }
		}
		return {}
	})
	const addDetachListener = vi.fn()
	const getFrame = vi.fn(async () => ({
		parentFrameId: 0,
		url: 'http://test/frame',
	}))

	vi.stubGlobal('chrome', {
		debugger: {
			attach,
			sendCommand,
			onDetach: { addListener: addDetachListener },
		},
		webNavigation: { getFrame },
	})

	const module = await import('./cdp.background')
	return { ...module, attach, sendCommand, addDetachListener, getFrame }
}

async function waitForResponse(sendResponse: ReturnType<typeof vi.fn>) {
	await vi.waitFor(() => expect(sendResponse).toHaveBeenCalled())
}

describe('CDP native input', () => {
	it('dispatches a real mouse click at viewport coordinates', async () => {
		const { initCdpInput, handleCdpInputMessage, attach, sendCommand } = await setup()
		initCdpInput()
		const sendResponse = vi.fn()

		const result = handleCdpInputMessage(
			{ type: 'CDP_INPUT', action: 'click', x: 20, y: 30 },
			{ tab: { id: 7 } as chrome.tabs.Tab, frameId: 0 },
			sendResponse
		)

		expect(result).toBe(true)
		await waitForResponse(sendResponse)
		expect(attach).toHaveBeenCalledWith({ tabId: 7 }, '1.3')
		expect(sendCommand).toHaveBeenCalledWith(
			{ tabId: 7 },
			'Input.dispatchMouseEvent',
			expect.objectContaining({ type: 'mousePressed', x: 20, y: 30, button: 'left' })
		)
		expect(sendCommand).toHaveBeenCalledWith(
			{ tabId: 7 },
			'Input.dispatchMouseEvent',
			expect.objectContaining({ type: 'mouseReleased', x: 20, y: 30, button: 'left' })
		)
		expect(sendResponse).toHaveBeenCalledWith({ success: true })
	})

	it('translates iframe coordinates before dispatching the click', async () => {
		const { handleCdpInputMessage, sendCommand } = await setup()
		const sendResponse = vi.fn()

		handleCdpInputMessage(
			{ type: 'CDP_INPUT', action: 'click', x: 20, y: 30 },
			{ tab: { id: 7 } as chrome.tabs.Tab, frameId: 5 },
			sendResponse
		)

		await waitForResponse(sendResponse)
		expect(sendCommand).toHaveBeenCalledWith({ tabId: 7 }, 'DOM.getFrameOwner', {
			frameId: 'cdp-frame-5',
		})
		expect(sendCommand).toHaveBeenCalledWith(
			{ tabId: 7 },
			'Input.dispatchMouseEvent',
			expect.objectContaining({ type: 'mousePressed', x: 120, y: 230 })
		)
	})

	it('dispatches Enter as real key down and key up events', async () => {
		const { handleCdpInputMessage, sendCommand } = await setup()
		const sendResponse = vi.fn()

		handleCdpInputMessage(
			{ type: 'CDP_INPUT', action: 'key', key: 'Enter' },
			{ tab: { id: 7 } as chrome.tabs.Tab, frameId: 0 },
			sendResponse
		)

		await waitForResponse(sendResponse)
		expect(sendCommand).toHaveBeenCalledWith(
			{ tabId: 7 },
			'Input.dispatchKeyEvent',
			expect.objectContaining({
				type: 'keyDown',
				key: 'Enter',
				code: 'Enter',
				windowsVirtualKeyCode: 13,
			})
		)
		expect(sendCommand).toHaveBeenCalledWith(
			{ tabId: 7 },
			'Input.dispatchKeyEvent',
			expect.objectContaining({ type: 'keyUp', key: 'Enter', code: 'Enter' })
		)
	})

	it('reports an error instead of falling back to synthetic input without a tab', async () => {
		const { handleCdpInputMessage } = await setup()
		const sendResponse = vi.fn()

		handleCdpInputMessage({ type: 'CDP_INPUT', action: 'key', key: 'Enter' }, {}, sendResponse)

		await waitForResponse(sendResponse)
		expect(sendResponse).toHaveBeenCalledWith(
			expect.objectContaining({ success: false, error: expect.any(String) })
		)
	})
})
