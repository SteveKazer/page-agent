import { type AgentConfig, PageAgentCore } from '@page-agent/core'

import { RemotePageController } from './RemotePageController'
import { TabsController } from './TabsController'
import SYSTEM_PROMPT from './system_prompt.md?raw'
import { createTabTools } from './tabTools'
import type { SkillEntry, UploadFile, WorkflowEntry } from './useAgent'

/** Detect user language from browser settings */
function detectLanguage(): 'en-US' | 'zh-CN' {
	const lang = navigator.language || navigator.languages?.[0] || 'en-US'
	return lang.startsWith('zh') ? 'zh-CN' : 'en-US'
}

interface MultiPageAgentConfig extends AgentConfig {
	includeInitialTab?: boolean
	experimentalIncludeAllTabs?: boolean
	skills?: SkillEntry[]
	workflows?: WorkflowEntry[]
	uploadFiles?: UploadFile[]
}

/**
 * MultiPageAgent
 * - use with extension
 * - can be used from a side panel or a content script
 */
export class MultiPageAgent extends PageAgentCore {
	constructor(config: MultiPageAgentConfig) {
		// multi page controller
		const tabsController = new TabsController()
		const pageController = new RemotePageController(tabsController)
		const customTools = createTabTools(tabsController)

		// system prompt - auto-detect language if not specified
		const language = config.language ?? detectLanguage()
		const targetLanguage = language === 'zh-CN' ? '中文' : 'English'
		const systemPrompt = SYSTEM_PROMPT.replace(
			/Default working language: \*\*.*?\*\*/,
			`Default working language: **${targetLanguage}**`
		)

		// Inject enabled skills as extra system instructions
		const enabledSkills = (config.skills || []).filter((skill) => skill.enabled)
		const skillsSection = enabledSkills.length
			? `\n\n<skills>\nThe following user-defined skills are available. Follow them when relevant to the task:\n${enabledSkills
					.map((skill) => `### ${skill.name}\n${skill.content}`)
					.join('\n\n')}\n</skills>`
			: ''

		// Reusable workflows saved from previous tasks. They describe how to
		// identify page elements and plan the steps, not fixed search terms.
		const enabledWorkflows = config.workflows || []
		const workflowsSection = enabledWorkflows.length
			? `\n\n<workflows>\nThe following reusable workflows were saved by the user. When the current task matches one, identify the page elements it describes and follow its steps, substituting the current task's values:\n${enabledWorkflows
					.map(
						(workflow) =>
							`### ${workflow.name}\nTask template: ${workflow.task}\n${workflow.content}`
					)
					.join('\n\n')}\n</workflows>`
			: ''

		// List files the user attached for this task so the agent can upload them
		const uploadFiles = config.uploadFiles || []
		const filesSection = uploadFiles.length
			? `\n\n<available_files>\nFiles the user has attached and that you may upload with the upload_file tool:\n${uploadFiles
					.map(
						(file) =>
							`<file fileId="${file.fileId}" name="${file.name}" type="${file.type || 'application/octet-stream'}" size="${file.size ?? 0}" />`
					)
					.join('\n')}\n</available_files>`
			: ''

		const includeInitialTab = config.includeInitialTab ?? true
		const experimentalIncludeAllTabs = config.experimentalIncludeAllTabs ?? false

		/**
		 * Project agent status into chrome.storage. The content script polls
		 * `isAgentRunning` + `agentHeartbeat` (eventually consistent by design).
		 *
		 * When the agent is in side-panel and user closed the side-panel.
		 * There is no chance for isAgentRunning to be set false.
		 * (unload event doesn't work well in side panel.)
		 * (I'm trying not to use long-lived connection because the lifecycle of a sw is hard to predict.)
		 * This heartbeat mechanism acts as a backup.
		 */
		let heartBeatInterval: number | null = null

		super({
			...config,
			// Disabled: AbortSignal cannot cross contexts
			experimentalScriptExecutionTool: false,
			pageController: pageController as any,
			customTools: customTools,
			customSystemPrompt: systemPrompt + skillsSection + workflowsSection + filesSection,

			onBeforeTask: async (agent) => {
				// Only expose open_new_tab when the user explicitly asked for a new tab/window.
				// Page clicks that open tabs are handled automatically by TabsController.syncTabs.
				const wantsNewTab =
					/(新标签页|新标签|新窗口|新开|打开.{0,8}(标签页|窗口)|https?:\/\/|new\s+tab|new\s+window|open\s+(a\s+)?(new\s+)?tab)/i.test(
						agent.task
					)
				const agentTools = (agent as any).tools as Map<string, unknown> | undefined
				if (agentTools) {
					if (wantsNewTab) {
						agentTools.set('open_new_tab', customTools.open_new_tab)
					} else {
						agentTools.delete('open_new_tab')
					}
				}
				await tabsController.init(agent.task, { includeInitialTab, experimentalIncludeAllTabs })
			},

			onBeforeStep: async (agent) => {
				// pull latest tab state so that tabs changes can be observed
				await tabsController.syncTabs()
				if (!tabsController.currentTabId) return
				// make sure the current tab is loaded before the step starts
				await tabsController.waitUntilTabLoaded(tabsController.currentTabId)
			},

			onDispose: () => {
				if (heartBeatInterval) {
					clearInterval(heartBeatInterval)
					heartBeatInterval = null
				}
				chrome.storage.local.set({ isAgentRunning: false }).catch(console.error)

				tabsController.dispose()
			},
		})

		// Make attached files available to the upload_file tool at execution time
		;(this as any).__availableFiles = uploadFiles

		this.addEventListener('statuschange', () => {
			const running = this.status === 'running'

			if (running && !heartBeatInterval) {
				heartBeatInterval = window.setInterval(() => {
					void chrome.storage.local.set({ agentHeartbeat: Date.now() })
				}, 1_000)
			} else if (!running && heartBeatInterval) {
				clearInterval(heartBeatInterval)
				heartBeatInterval = null
			}

			chrome.storage.local.set({ isAgentRunning: running }).catch(console.error)
		})
	}
}
