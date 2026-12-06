import { afterEach, describe, expect, it, vi } from 'vitest'

async function setup(tabGroupId: number, taskGroupId?: number) {
	vi.resetModules()
	const tab = { id: 7, groupId: tabGroupId, windowId: 1 }
	const setOptions = vi.fn(async () => {})
	const close = vi.fn(async () => {})
	const activationListeners: ((info: { tabId: number; windowId: number }) => void)[] = []
	const openedListeners: ((info: { tabId?: number; windowId: number }) => void)[] = []
	const closedListeners: ((info: { windowId: number }) => void)[] = []
	vi.stubGlobal('chrome', {
		tabs: {
			get: vi.fn(async () => tab),
			query: vi.fn(async () => [tab]),
			onActivated: {
				addListener: (listener: (typeof activationListeners)[number]) =>
					activationListeners.push(listener),
			},
		},
		storage: {
			local: { get: vi.fn(async () => ({ taskGroupId })) },
		},
		sidePanel: {
			setOptions,
			close,
			onOpened: {
				addListener: (listener: (typeof openedListeners)[number]) => openedListeners.push(listener),
			},
			onClosed: {
				addListener: (listener: (typeof closedListeners)[number]) => closedListeners.push(listener),
			},
		},
	})
	const module = await import('./sidePanel.background')
	return {
		...module,
		setOptions,
		close,
		activationListeners,
		openedListeners,
		closedListeners,
		tab,
	}
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

afterEach(() => {
	vi.useRealTimers()
	vi.unstubAllGlobals()
})

describe('side panel task-group scope', () => {
	it('enables the panel on every tab at startup, with a path', async () => {
		const { initSidePanelScope, setOptions } = await setup(-1)
		initSidePanelScope({ endActiveTask: vi.fn(async () => {}) })
		await vi.waitFor(() =>
			expect(setOptions).toHaveBeenCalledWith({ tabId: 7, path: 'sidepanel.html', enabled: true })
		)
	})

	it('closes the window panel after switching to a tab outside the group', async () => {
		vi.useFakeTimers()
		const { initSidePanelScope, activationListeners, close } = await setup(12, 11)
		initSidePanelScope({ endActiveTask: vi.fn(async () => {}) })
		activationListeners[0]({ tabId: 7, windowId: 1 })
		await vi.advanceTimersByTimeAsync(1_200)
		expect(close).toHaveBeenCalledWith({ windowId: 1 })
	})

	it('keeps the panel on a tab inside the group', async () => {
		vi.useFakeTimers()
		const { initSidePanelScope, activationListeners, close } = await setup(11, 11)
		initSidePanelScope({ endActiveTask: vi.fn(async () => {}) })
		activationListeners[0]({ tabId: 7, windowId: 1 })
		await vi.advanceTimersByTimeAsync(1_200)
		expect(close).not.toHaveBeenCalled()
	})

	it('cancels the pending close when the user returns to the group tab', async () => {
		vi.useFakeTimers()
		let groupId = 12
		vi.resetModules()
		const close = vi.fn(async () => {})
		const activationListeners: ((info: { tabId: number; windowId: number }) => void)[] = []
		vi.stubGlobal('chrome', {
			tabs: {
				get: vi.fn(async () => ({ id: 7, groupId, windowId: 1 })),
				query: vi.fn(async () => [{ id: 7, groupId, windowId: 1 }]),
				onActivated: {
					addListener: (listener: (typeof activationListeners)[number]) =>
						activationListeners.push(listener),
				},
			},
			storage: { local: { get: vi.fn(async () => ({ taskGroupId: 11 })) } },
			sidePanel: { setOptions: vi.fn(async () => {}), close, onOpened: { addListener: vi.fn() } },
		})
		const { initSidePanelScope } = await import('./sidePanel.background')
		initSidePanelScope({ endActiveTask: vi.fn(async () => {}) })

		activationListeners[0]({ tabId: 7, windowId: 1 })
		groupId = 11
		activationListeners[0]({ tabId: 7, windowId: 1 })
		await vi.advanceTimersByTimeAsync(1_500)
		expect(close).not.toHaveBeenCalled()
	})

	it('closes nothing when no task is running', async () => {
		vi.useFakeTimers()
		const { initSidePanelScope, activationListeners, close } = await setup(-1)
		initSidePanelScope({ endActiveTask: vi.fn(async () => {}) })
		activationListeners[0]({ tabId: 7, windowId: 1 })
		await vi.advanceTimersByTimeAsync(1_500)
		expect(close).not.toHaveBeenCalled()
	})

	it('ends the previous task when a new instance opens on a tab outside the group', async () => {
		const { initSidePanelScope, openedListeners } = await setup(12, 11)
		const endActiveTask = vi.fn(async () => {})
		initSidePanelScope({ endActiveTask })
		openedListeners[0]({ tabId: 7, windowId: 1 })
		await vi.waitFor(() => expect(endActiveTask).toHaveBeenCalledTimes(1))
	})

	it('keeps the task when the panel opens on a tab inside the group', async () => {
		const { initSidePanelScope, openedListeners } = await setup(11, 11)
		const endActiveTask = vi.fn(async () => {})
		initSidePanelScope({ endActiveTask })
		openedListeners[0]({ tabId: 7, windowId: 1 })
		await flush()
		expect(endActiveTask).not.toHaveBeenCalled()
	})

	it('ends the task when the panel closes', async () => {
		const { initSidePanelScope, closedListeners } = await setup(11, 11)
		const endActiveTask = vi.fn(async () => {})
		initSidePanelScope({ endActiveTask })
		closedListeners[0]({ windowId: 1 })
		await vi.waitFor(() => expect(endActiveTask).toHaveBeenCalledTimes(1))
	})
})

describe('closeWindowPanelIfOutside', () => {
	it('closes the window panel when the active tab is outside the group', async () => {
		const { closeWindowPanelIfOutside, close } = await setup(12, 11)
		await closeWindowPanelIfOutside(1)
		expect(close).toHaveBeenCalledWith({ windowId: 1 })
	})

	it('keeps the window panel when the active tab is inside the group', async () => {
		const { closeWindowPanelIfOutside, close } = await setup(11, 11)
		await closeWindowPanelIfOutside(1)
		expect(close).not.toHaveBeenCalled()
	})

	it('leaves the window panel alone when no task is running', async () => {
		const { closeWindowPanelIfOutside, close } = await setup(12)
		await closeWindowPanelIfOutside(1)
		expect(close).not.toHaveBeenCalled()
	})

	it('tolerates a close failure', async () => {
		const { closeWindowPanelIfOutside, close } = await setup(12, 11)
		close.mockRejectedValueOnce(new Error('No active side panel'))
		await expect(closeWindowPanelIfOutside(1)).resolves.toBeUndefined()
	})
})
