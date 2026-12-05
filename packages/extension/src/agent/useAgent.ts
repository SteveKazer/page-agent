/**
 * React hook for using AgentController
 */
import type {
	AgentActivity,
	AgentStatus,
	ContextCompressionConfig,
	ExecutionResult,
	HistoricalEvent,
	SupportedLanguage,
} from '@page-agent/core'
import type { LLMConfig } from '@page-agent/llms'
import { useCallback, useEffect, useRef, useState } from 'react'

import { MultiPageAgent } from './MultiPageAgent'
import { resolveLLMConfig } from './constants'

/** Language preference: undefined means follow system */
export type LanguagePreference = SupportedLanguage | undefined

export interface UploadFile {
	fileId: string
	name: string
	dataUrl: string
	type?: string
	size?: number
}

export interface SkillEntry {
	id: string
	name: string
	/** Reusable task prompt for workflows. Falls back to `content` when empty. */
	task?: string
	content: string
	enabled: boolean
	/** Built-in skills ship with the extension; user workflows omit this flag. */
	builtin?: boolean
}

/** Built-in skills that used to be hard-coded "quick tasks". */
const DEFAULT_SKILLS: SkillEntry[] = [
	{
		id: 'builtin-summarize-page',
		name: '总结页面',
		task: '请总结当前页面的核心内容，提取关键信息、重要数据和下一步建议。',
		content: '阅读当前页面，按「核心内容 / 关键数据 / 下一步建议」三段输出。',
		enabled: true,
		builtin: true,
	},
	{
		id: 'builtin-fill-form',
		name: '填写表单',
		task: '分析当前页面的表单字段，填写你能确定的内容。不要提交，先告诉我填写结果。',
		content: '识别表单字段，填写能确定的内容；提交前先向用户确认。',
		enabled: true,
		builtin: true,
	},
	{
		id: 'builtin-inspect-iframes',
		name: '识别 iframe',
		task: '识别当前页面中的所有 iframe，总结每个 iframe 的用途，并列出可操作元素。',
		content: '列出每个 iframe 的 URL、用途和可操作元素索引。',
		enabled: true,
		builtin: true,
	},
	{
		id: 'builtin-open-page',
		name: '打开网页',
		task: '打开 https://www.baidu.com，搜索“Page Agent”，总结前 5 条搜索结果。',
		content: '打开指定页面，完成搜索并总结前 5 条结果。',
		enabled: true,
		builtin: true,
	},
	{
		id: 'builtin-collect-links',
		name: '采集链接',
		task: '采集当前页面中的所有链接，去重后按域名分组，并给出简短摘要。',
		content: '采集页面链接，去重后按域名分组并给出摘要。',
		enabled: true,
		builtin: true,
	},
]

export interface AdvancedConfig {
	maxSteps?: number
	systemInstruction?: string
	experimentalLlmsTxt?: boolean
	experimentalIncludeAllTabs?: boolean
	disableNamedToolChoice?: boolean
	contextCompression?: ContextCompressionConfig
	uploadFiles?: UploadFile[]
	skills?: SkillEntry[]
}

export interface ExtConfig extends LLMConfig, AdvancedConfig {
	language?: LanguagePreference
}

export interface UseAgentResult {
	status: AgentStatus
	history: HistoricalEvent[]
	activity: AgentActivity | null
	currentTask: string
	startedAt: number | null
	config: ExtConfig | null
	execute: (task: string) => Promise<ExecutionResult>
	stop: () => void
	configure: (config: ExtConfig) => Promise<void>
	reset: () => void
	setUploadFiles: (files: UploadFile[]) => void
	setSkills: (skills: SkillEntry[]) => Promise<void>
}

export function useAgent(): UseAgentResult {
	const agentRef = useRef<MultiPageAgent | null>(null)
	const [status, setStatus] = useState<AgentStatus>('idle')
	const [history, setHistory] = useState<HistoricalEvent[]>([])
	const [activity, setActivity] = useState<AgentActivity | null>(null)
	const [currentTask, setCurrentTask] = useState('')
	const [startedAt, setStartedAt] = useState<number | null>(null)
	const [config, setConfig] = useState<ExtConfig | null>(null)
	const [agentGeneration, setAgentGeneration] = useState(0)

	useEffect(() => {
		chrome.storage.local.get(['llmConfig', 'language', 'advancedConfig']).then((result) => {
			const stored = result.llmConfig as LLMConfig | undefined
			const llmConfig = resolveLLMConfig(stored)
			const language = (result.language as SupportedLanguage) || undefined
			const advancedConfig = (result.advancedConfig as AdvancedConfig) ?? {}

			if (llmConfig !== stored) chrome.storage.local.set({ llmConfig })

			// Seed the built-in skills once. They remain editable in the skills panel.
			if (!advancedConfig.skills) {
				advancedConfig.skills = DEFAULT_SKILLS
				void chrome.storage.local.set({ advancedConfig })
			}

			setConfig({ ...llmConfig, ...advancedConfig, language })
		})
	}, [])

	useEffect(() => {
		if (!config) return

		const { systemInstruction, ...agentConfig } = config
		const agent = new MultiPageAgent({
			...agentConfig,
			instructions: systemInstruction ? { system: systemInstruction } : undefined,
		})
		agentRef.current = agent

		const handleStatusChange = (e: Event) => {
			const newStatus = agent.status as AgentStatus
			setStatus(newStatus)
			if (newStatus !== 'running') {
				setActivity(null)
			}
		}

		const handleHistoryChange = (e: Event) => {
			setHistory([...agent.history])
		}

		const handleActivity = (e: Event) => {
			const newActivity = (e as CustomEvent).detail as AgentActivity
			setActivity(newActivity)
		}

		agent.addEventListener('statuschange', handleStatusChange)
		agent.addEventListener('historychange', handleHistoryChange)
		agent.addEventListener('activity', handleActivity)

		return () => {
			agent.removeEventListener('statuschange', handleStatusChange)
			agent.removeEventListener('historychange', handleHistoryChange)
			agent.removeEventListener('activity', handleActivity)
			agent.dispose()
			if (agentRef.current === agent) agentRef.current = null
		}
	}, [config, agentGeneration])

	const execute = useCallback(async (task: string) => {
		const agent = agentRef.current
		if (!agent) throw new Error('Agent not initialized')

		setCurrentTask(task)
		setStartedAt(Date.now())
		setHistory([])
		return agent.execute(task)
	}, [])

	const stop = useCallback(() => {
		agentRef.current?.stop()
	}, [])

	/** Start a genuinely new task session: tear down the old agent, clear all UI state. */
	const reset = useCallback(() => {
		const agent = agentRef.current
		if (agent?.status === 'running') agent.stop()
		setCurrentTask('')
		setStartedAt(null)
		setHistory([])
		setActivity(null)
		setStatus('idle')
		setAgentGeneration((value) => value + 1)
	}, [])

	const setUploadFiles = useCallback((files: UploadFile[]) => {
		setConfig((prev) => (prev ? { ...prev, uploadFiles: files } : prev))
	}, [])

	const setSkills = useCallback(async (skills: SkillEntry[]) => {
		setConfig((prev) => {
			if (!prev) return prev
			const advancedConfig: AdvancedConfig = {
				maxSteps: prev.maxSteps,
				systemInstruction: prev.systemInstruction,
				experimentalLlmsTxt: prev.experimentalLlmsTxt,
				experimentalIncludeAllTabs: prev.experimentalIncludeAllTabs,
				disableNamedToolChoice: prev.disableNamedToolChoice,
				contextCompression: prev.contextCompression,
				uploadFiles: prev.uploadFiles,
				skills,
			}
			void chrome.storage.local.set({ advancedConfig })
			return { ...prev, skills }
		})
	}, [])

	const configure = useCallback(
		async ({
			language,
			maxSteps,
			systemInstruction,
			experimentalLlmsTxt,
			experimentalIncludeAllTabs,
			disableNamedToolChoice,
			contextCompression,
			uploadFiles,
			skills,
			...llmConfig
		}: ExtConfig) => {
			await chrome.storage.local.set({ llmConfig })
			if (language) {
				await chrome.storage.local.set({ language })
			} else {
				await chrome.storage.local.remove('language')
			}
			const advancedConfig: AdvancedConfig = {
				maxSteps,
				systemInstruction,
				experimentalLlmsTxt,
				experimentalIncludeAllTabs,
				disableNamedToolChoice,
				contextCompression,
				uploadFiles,
				skills,
			}
			await chrome.storage.local.set({ advancedConfig })
			setConfig({ ...llmConfig, ...advancedConfig, language })
		},
		[]
	)

	return {
		status,
		history,
		activity,
		currentTask,
		startedAt,
		config,
		execute,
		stop,
		configure,
		reset,
		setUploadFiles,
		setSkills,
	}
}
