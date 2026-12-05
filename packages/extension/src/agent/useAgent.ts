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
	content: string
	enabled: boolean
}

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
	const [config, setConfig] = useState<ExtConfig | null>(null)
	const [agentGeneration, setAgentGeneration] = useState(0)

	useEffect(() => {
		chrome.storage.local.get(['llmConfig', 'language', 'advancedConfig']).then((result) => {
			const stored = result.llmConfig as LLMConfig | undefined
			const llmConfig = resolveLLMConfig(stored)
			const language = (result.language as SupportedLanguage) || undefined
			const advancedConfig = (result.advancedConfig as AdvancedConfig) ?? {}

			if (llmConfig !== stored) chrome.storage.local.set({ llmConfig })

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
		config,
		execute,
		stop,
		configure,
		reset,
		setUploadFiles,
		setSkills,
	}
}
