/**
 * Generate a reusable workflow plan with the configured LLM.
 *
 * The plan describes how to identify page elements and what to do, instead of
 * replaying a previous run's fixed search terms or element indexes.
 */
import { LLM, type LLMConfig, type Message } from '@page-agent/llms'
import { z } from 'zod/v4'

import type { WorkflowEntry } from './useAgent'

const workflowSchema = z.object({
	name: z.string(),
	task: z.string(),
	content: z.string(),
})

export type GeneratedWorkflow = z.infer<typeof workflowSchema>

const SYSTEM_PROMPT = `You design reusable browser-automation workflows for a page agent.

#1 rule — keep the task and the workflow exactly consistent:
- Return the task field verbatim, byte-for-byte identical to the task instruction given. Do not rewrite, shorten, translate, or "improve" it.
- In the execution steps, preserve every concrete value from the task instruction (search terms, names, numbers, URLs) character-for-character. Wrap each value in 「」 quotes, for example: 在搜索框中输入「你的名字」、点击「百度一下」、打开搜索结果中的第一条。
- Never generalize a concrete value into vague wording such as "输入指定的名字", "输入关键词", or "输入任务要求的内容". The executor must see the exact literal value so it can type it verbatim without guessing.
- Add a "## 原文一致性" section stating: 执行时，任务指令与本工作流中的具体值必须逐字使用，不得改写、翻译、补全或替换；尤其不要把「你的名字」理解成 AI 自己的名字（如 AI助手）。

Element guidance:
- Identify elements by role, visible text, placeholder, or label (for example "页面主搜索框", "百度一下按钮", "第一条非广告搜索结果"). Do not rely on fixed element indexes.
- Keep 4-8 concise, ordered, actionable steps.
- Add a "## 复用规则" section that explains which parts to change for similar tasks.
- Write in Simplified Chinese.
Return the result through the save_workflow tool.`

export interface GenerateWorkflowInput {
	config: LLMConfig
	task: string
	/** Current workflow content, when the user edits an existing workflow. */
	previous?: string
	/** Compact log of a previous run, used to infer the page structure. */
	runLog?: string
}

export async function generateWorkflow({
	config,
	task,
	previous,
	runLog,
}: GenerateWorkflowInput): Promise<GeneratedWorkflow> {
	const llm = new LLM(config)
	const messages: Message[] = [
		{ role: 'system', content: SYSTEM_PROMPT },
		{
			role: 'user',
			content: [
				`任务指令 / Task:\n${task}`,
				previous ? `\n已有工作流 / Previous workflow:\n${previous}` : '',
				runLog ? `\n上次执行记录 / Previous run log:\n${runLog}` : '',
			]
				.filter(Boolean)
				.join('\n'),
		},
	]

	const tool = {
		description: 'Save the rewritten reusable workflow plan.',
		inputSchema: workflowSchema,
		execute: async (args: GeneratedWorkflow) => args,
	}

	const result = await llm.invoke(messages, { save_workflow: tool }, new AbortController().signal, {
		toolChoiceName: 'save_workflow',
	})

	// The task field is the source of truth for what gets executed. Force it to
	// equal the input task verbatim so the stored workflow can never drift from
	// the instruction the user actually wrote (the LLM must not "improve" it).
	const parsed = workflowSchema.parse(result.toolCall.args)
	return { ...parsed, task: task.trim() }
}

/**
 * Deterministic fallback used when the LLM is unavailable. It still describes
 * element-oriented steps, so the workflow is useful instead of a raw replay.
 */
export function fallbackWorkflow(task: string): GeneratedWorkflow {
	const name = task.trim().slice(0, 24) || '未命名工作流'
	return {
		name,
		task,
		content: [
			`# ${name}`,
			'',
			'## 任务指令',
			task,
			'',
			'## 原文一致性',
			'- 执行时，任务指令中的具体值（名称、关键词、数字、URL 等）必须逐字输入，不得改写、翻译、补全或替换。',
			'- 例如任务指令写「在输入框输入你的名字」，就在输入框中输入「你的名字」四个字，不要输入 AI 自己的名字（如 AI助手），也不要意译。',
			'- 工作流与任务指令必须保持一致：改了任务词就点「一键修改」让步骤同步重写。',
			'',
			'## 执行步骤',
			'1. 观察当前页面，识别与任务相关的输入框、按钮和链接（按角色、文本或 placeholder 定位）。',
			'2. 在对应输入框中输入任务指令中的具体值（逐字照抄，用「」标出），只输入一次。',
			'3. 输入后立即点击页面上的搜索 / 提交 / 确认按钮，等待页面响应。',
			'4. 检查页面变化，按任务要求选择目标结果或目标元素。',
			'5. 如果点击会打开新标签页，进入新标签页后继续执行。',
			'',
			'## 复用规则',
			'- 同类任务只替换任务指令中的关键词、名称或数值，改完点「一键修改」让步骤同步。',
			'- 页面结构变化时，先重新识别页面元素，再执行对应步骤。',
			'- 不要重复输入同一内容；输入后必须提交。',
		].join('\n'),
	}
}

export function toWorkflowEntry(generated: GeneratedWorkflow): WorkflowEntry {
	return {
		id: crypto.randomUUID(),
		name: generated.name,
		task: generated.task,
		content: generated.content,
		createdAt: Date.now(),
	}
}
