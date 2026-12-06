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
	/** Reusable task prompt for the skill. Falls back to `content` when empty. */
	task?: string
	content: string
	enabled: boolean
	/** Built-in skills ship with the extension; user skills omit this flag. */
	builtin?: boolean
}

/** A reusable workflow derived from a finished task. Kept separate from skills. */
export interface WorkflowEntry {
	id: string
	name: string
	/** Task instruction executed when the workflow is run. */
	task: string
	/** Element-oriented plan injected into the system prompt. */
	content: string
	createdAt?: number
}

/** Bump this whenever the bundled built-in skill descriptions change, so existing installs get refreshed. */
const BUILTIN_SKILLS_VERSION = 2

/** Built-in skills that used to be hard-coded "quick tasks". */
const DEFAULT_SKILLS: SkillEntry[] = [
	{
		id: 'builtin-summarize-page',
		name: '总结页面',
		task: '请总结当前页面的核心内容，提取关键信息、重要数据和下一步建议。',
		content: `# 总结页面

## 适用场景
用户希望快速了解当前页面讲了什么，不需要逐字阅读。

## 执行步骤
1. 通读当前页面可见内容，判断页面类型（文章、商品、文档、搜索结果、仪表盘等）。
2. 提取关键信息：页面主旨、核心观点、重要数据/指标、时间节点。
3. 忽略导航栏、广告、页脚、推荐位等与主旨无关的内容。
4. 页面较长时先滚动浏览完整结构再总结，避免以偏概全。

## 输出格式
按以下三段输出，简洁明确：
- 核心内容：一句话概括页面主题
- 关键数据：列出 3-5 条最重要的事实 / 数字（保留原始数值和单位）
- 下一步建议：基于内容给出 1-2 条可执行建议

## 规则
- 不要编造页面上没有的信息。
- 数据类内容保留原始数值和单位，不要四舍五入。`,
		enabled: true,
		builtin: true,
	},
	{
		id: 'builtin-fill-form',
		name: '填写表单',
		task: '分析当前页面的表单字段，填写你能确定的内容。不要提交，先告诉我填写结果。',
		content: `# 填写表单

## 适用场景
页面上有需要填写的表单（输入框、下拉、单选、多选等），用户希望自动填充。

## 执行步骤
1. 识别页面中的所有表单字段：输入框（text/email/tel/number）、下拉选择、单选、多选、开关。
2. 对每个字段，根据其 label / placeholder / 名称判断要填什么。
3. 能从任务指令或已知信息确定的字段：调用 input_text / select_dropdown_option 填入，每个字段只填一次。
4. 不能确定的字段：留空，不要猜测、不要编造。
5. 全部处理完后调用 done 汇报：哪些字段已填、填了什么、哪些字段留空及原因。

## 规则
- 默认不提交表单，除非用户明确要求提交。
- 填写前先识别字段的 label / placeholder，避免填错位置。
- 涉及密码、验证码、身份证号等敏感信息时不要填写，告知用户自行处理。
- 同一个字段不要重复输入。`,
		enabled: true,
		builtin: true,
	},
	{
		id: 'builtin-inspect-iframes',
		name: '识别 iframe',
		task: '识别当前页面中的所有 iframe，总结每个 iframe 的用途，并列出可操作元素。',
		content: `# 识别 iframe

## 适用场景
页面包含嵌入的 iframe（登录框、富文本编辑器、支付组件、第三方小组件等），需要了解其内容。

## 执行步骤
1. 读取页面结构，找出所有 frame / iframe 节点及其 role（top / iframe）。
2. 对每个可读取的 iframe，记录其 URL、用途，以及内部的可交互元素（输入框、按钮、链接）及其索引。
3. 对标记为 status="unreadable" 的 iframe，说明无法读取的限制，不要臆造其内部元素。
4. 汇总后调用 done 输出。

## 输出格式
每个 iframe 一段：
- 用途：…
- 可操作元素：[index] 类型 文本 / placeholder
- 状态：可读 / 不可读（原因）

## 规则
- 优先在 top frame 操作；只有用户明确要求时才操作 iframe 内部。
- 不要在不可读的 iframe 中虚构元素索引。`,
		enabled: true,
		builtin: true,
	},
	{
		id: 'builtin-open-page',
		name: '打开网页',
		task: '打开 https://www.example.com，等待页面加载完成，然后总结页面的主要内容。',
		content: `# 打开网页

## 适用场景
用户给了一个 URL，需要打开并查看内容。

## 执行步骤
1. 确认任务指令中的 URL，仅当用户明确给了 URL 或要求打开新页面时，调用 open_new_tab 打开该 URL。
2. 等待新标签页加载完成（status 变为 complete），再读取页面内容。
3. 识别页面主题与主要内容，按「总结页面」的格式输出。

## 规则
- 只有用户明确给了 URL 或要求打开新页面时才打开新标签页；普通浏览用页面内的链接和按钮。
- 不要用搜索引擎（百度 / Google / Bing）作为找不到元素时的兜底。
- 打开后停留在该页面操作，不要随意切走。`,
		enabled: true,
		builtin: true,
	},
	{
		id: 'builtin-collect-links',
		name: '采集链接',
		task: '采集当前页面中的所有链接，去重后按域名分组，并给出简短摘要。',
		content: `# 采集链接

## 适用场景
需要收集当前页面上的所有超链接并整理。

## 执行步骤
1. 读取当前页面可见区域的所有 <a> 链接及其 href、可见文本。
2. 向下滚动采集完整页面的链接（每页滚动后再次读取），直到页面底部。
3. 对链接去重（按 href），并按域名分组。
4. 每个链接给出一句简短摘要（基于其可见文本或上下文）。
5. 汇总后调用 done 输出。

## 输出格式
按域名分组列出：
- 域名
  - 链接文本 (URL) — 摘要

## 规则
- 忽略锚点链接（# 开头）、javascript: 链接和明显的导航 / 页脚重复项。
- 只采集信息，不要点击链接。
- 不要编造页面上不存在的链接。`,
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
	workflows?: WorkflowEntry[]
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
	setWorkflows: (workflows: WorkflowEntry[]) => Promise<void>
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
		chrome.storage.local
			.get(['llmConfig', 'language', 'advancedConfig', 'skillsVersion'])
			.then((result) => {
				const stored = result.llmConfig as LLMConfig | undefined
				const llmConfig = resolveLLMConfig(stored)
				const language = (result.language as SupportedLanguage) || undefined
				const advancedConfig = (result.advancedConfig as AdvancedConfig) ?? {}

				if (llmConfig !== stored) chrome.storage.local.set({ llmConfig })

				// Seed the built-in skills once. They remain editable in the skills panel.
				let seededSkills = advancedConfig.skills ?? DEFAULT_SKILLS

				// When the bundled skill descriptions change (version bump), refresh
				// every built-in skill's name/task/content to the latest copy while
				// preserving the user's enabled flag and any custom skills.
				const storedVersion = result.skillsVersion as number | undefined
				const builtinById = new Map(DEFAULT_SKILLS.map((skill) => [skill.id, skill]))
				const versionChanged = storedVersion !== BUILTIN_SKILLS_VERSION
				if (versionChanged) {
					seededSkills = seededSkills.map((skill) => {
						const latest = builtinById.get(skill.id)
						return latest ? { ...latest, enabled: skill.enabled } : skill
					})
					// A brand-new install with no stored skills yet: seed defaults.
					if (!advancedConfig.skills) seededSkills = DEFAULT_SKILLS.map((skill) => ({ ...skill }))
				}

				const existingWorkflows = advancedConfig.workflows ?? []

				// Older builds stored workflows inside `skills`. Move them out so the
				// skill library only contains skills.
				const migrated: WorkflowEntry[] = []
				const skills: SkillEntry[] = []
				for (const skill of seededSkills) {
					const looksLikeWorkflow = !skill.builtin && /##\s*(执行步骤|复用规则)/.test(skill.content)
					if (looksLikeWorkflow) {
						migrated.push({
							id: skill.id,
							name: skill.name,
							task: skill.task ?? skill.name,
							content: skill.content,
						})
					} else {
						skills.push(skill)
					}
				}

				const knownWorkflowIds = new Set(existingWorkflows.map((workflow) => workflow.id))
				const newWorkflows = migrated.filter((workflow) => !knownWorkflowIds.has(workflow.id))
				const skillsChanged = !advancedConfig.skills || newWorkflows.length > 0 || versionChanged
				if (skillsChanged) {
					advancedConfig.skills = skills
					advancedConfig.workflows = [...existingWorkflows, ...newWorkflows]
					void chrome.storage.local.set({
						advancedConfig,
						skillsVersion: BUILTIN_SKILLS_VERSION,
					})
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
				workflows: prev.workflows,
			}
			void chrome.storage.local.set({ advancedConfig })
			return { ...prev, skills }
		})
	}, [])

	const setWorkflows = useCallback(async (workflows: WorkflowEntry[]) => {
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
				skills: prev.skills,
				workflows,
			}
			void chrome.storage.local.set({ advancedConfig })
			return { ...prev, workflows }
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
			workflows,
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
				workflows,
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
		setWorkflows,
	}
}
