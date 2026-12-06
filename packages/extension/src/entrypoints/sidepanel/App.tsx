import type { HistoricalEvent } from '@page-agent/core'
import {
	Bot,
	ChevronRight,
	Clock3,
	History,
	Maximize2,
	MessageSquarePlus,
	Paperclip,
	Play,
	Save,
	Send,
	Settings,
	Sparkles,
	Square,
	WandSparkles,
	X,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { ConfigPanel } from '@/components/ConfigPanel'
import { HistoryDetail } from '@/components/HistoryDetail'
import { HistoryList } from '@/components/HistoryList'
import { SkillsPanel } from '@/components/SkillsPanel'
import { TaskRunCard } from '@/components/TaskRunCard'
import { Logo, MotionOverlay, StatusDot } from '@/components/misc'
import { Button } from '@/components/ui/button'
import {
	InputGroup,
	InputGroupAddon,
	InputGroupButton,
	InputGroupTextarea,
} from '@/components/ui/input-group'
import { type SessionRecord, hideSession, listVisibleSessions, saveSession } from '@/lib/db'

import { type UploadFile, type WorkflowEntry, useAgent } from '../../agent/useAgent'
import { fallbackWorkflow, generateWorkflow, toWorkflowEntry } from '../../agent/workflow'

type View =
	| { name: 'chat' }
	| { name: 'config' }
	| { name: 'history' }
	| { name: 'skills' }
	| { name: 'history-detail'; sessionId: string }

/** Compact run log used only to infer the page structure for the LLM. */
function summarizeRun(history: HistoricalEvent[]): string {
	return history
		.filter((event) => event.type === 'step' && event.action?.name !== 'done')
		.slice(-10)
		.map((event) => {
			if (event.type !== 'step') return ''
			const output = (event.action.output || '').replace(/\s+/g, ' ').slice(0, 120)
			const goal = event.reflection?.next_goal || ''
			return `- ${event.action.name}: ${output}${goal ? ` (next: ${goal})` : ''}`
		})
		.filter(Boolean)
		.join('\n')
}

export default function App() {
	const [view, setView] = useState<View>({ name: 'chat' })
	const [inputValue, setInputValue] = useState('')
	const [taskExpanded, setTaskExpanded] = useState(false)
	const [workflowSaved, setWorkflowSaved] = useState(false)
	const [workflowDraft, setWorkflowDraft] = useState<WorkflowEntry | null>(null)
	const [workflowSaving, setWorkflowSaving] = useState(false)
	const [workflowRewriting, setWorkflowRewriting] = useState(false)
	const [workflowError, setWorkflowError] = useState<string | null>(null)
	const [now, setNow] = useState(Date.now())
	const [recentSessions, setRecentSessions] = useState<SessionRecord[]>([])
	const [lastSessionId, setLastSessionId] = useState<string | null>(null)
	const [attachedFiles, setAttachedFiles] = useState<UploadFile[]>([])
	const fileInputRef = useRef<HTMLInputElement>(null)
	const historyRef = useRef<HTMLDivElement>(null)
	const textareaRef = useRef<HTMLTextAreaElement>(null)

	const {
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
	} = useAgent()

	const refreshRecentSessions = useCallback(async () => {
		try {
			setRecentSessions((await listVisibleSessions()).slice(0, 6))
		} catch (error) {
			console.error('[SidePanel] Failed to list sessions:', error)
		}
	}, [])

	useEffect(() => {
		void refreshRecentSessions()
	}, [refreshRecentSessions])

	// Persist session when task finishes
	const prevStatusRef = useRef(status)
	useEffect(() => {
		const prev = prevStatusRef.current
		prevStatusRef.current = status

		if (
			prev === 'running' &&
			(status === 'completed' || status === 'error' || status === 'stopped') &&
			history.length > 0 &&
			currentTask
		) {
			saveSession({ task: currentTask, history, status })
				.then((rec) => {
					setLastSessionId(rec.id)
					refreshRecentSessions()
				})
				.catch((err) => console.error('[SidePanel] Failed to save session:', err))
		}
	}, [status, history, currentTask, refreshRecentSessions])

	// Auto-scroll only while the task details are expanded.
	useEffect(() => {
		if (taskExpanded && historyRef.current) {
			historyRef.current.scrollTop = historyRef.current.scrollHeight
		}
	}, [history, activity, taskExpanded])

	// The background ended this instance (a new one was allocated elsewhere):
	// stop any mounted agent and clear the UI.
	useEffect(() => {
		const handleEndTask = () => reset()
		window.addEventListener('page-agent:end-task', handleEndTask)
		return () => window.removeEventListener('page-agent:end-task', handleEndTask)
	}, [reset])

	// Live elapsed timer while the task is running.
	useEffect(() => {
		if (status !== 'running') return
		const id = window.setInterval(() => setNow(Date.now()), 1000)
		return () => window.clearInterval(id)
	}, [status])

	// Collapse the process automatically: running and finished tasks show the
	// compact card; the user expands it manually when they want the details.
	useEffect(() => {
		if (
			status === 'running' ||
			status === 'completed' ||
			status === 'error' ||
			status === 'stopped'
		) {
			setTaskExpanded(false)
		}
		if (status === 'running') setWorkflowSaved(false)
	}, [status])

	const elapsedMs = startedAt ? Math.max(0, now - startedAt) : 0

	const upsertWorkflow = useCallback(
		async (workflow: WorkflowEntry) => {
			const workflows = config?.workflows ?? []
			const next = workflows.some((item) => item.id === workflow.id)
				? workflows.map((item) => (item.id === workflow.id ? workflow : item))
				: [...workflows, workflow]
			await setWorkflows(next)
		},
		[config?.workflows, setWorkflows]
	)

	const handleSaveWorkflow = useCallback(async () => {
		if (!currentTask || workflowSaved || !config) return
		setWorkflowSaving(true)
		setWorkflowError(null)
		let generated = fallbackWorkflow(currentTask)
		try {
			generated = await generateWorkflow({
				config,
				task: currentTask,
				runLog: summarizeRun(history),
			})
		} catch (error) {
			console.warn('[SidePanel] Failed to generate workflow with LLM, using fallback:', error)
		}
		const workflow = toWorkflowEntry(generated)
		await upsertWorkflow(workflow)
		setWorkflowSaved(true)
		setWorkflowSaving(false)
		// Open the editor so the workflow can be adjusted before it is executed.
		setWorkflowDraft(workflow)
	}, [config, currentTask, history, upsertWorkflow, workflowSaved])

	const openWideWindow = useCallback(() => {
		chrome.windows.create({
			url: chrome.runtime.getURL('sidepanel.html'),
			type: 'popup',
			width: 460,
			height: 860,
		})
	}, [])

	const handleNewTask = useCallback(() => {
		reset()
		setLastSessionId(null)
		setInputValue('')
		setAttachedFiles([])
		setUploadFiles([])
		setTaskExpanded(false)
		setWorkflowSaved(false)
		setView({ name: 'chat' })
		textareaRef.current?.focus()
	}, [reset, setUploadFiles])

	const handleDeleteCurrent = useCallback(async () => {
		if (lastSessionId) {
			try {
				await hideSession(lastSessionId)
			} catch (err) {
				console.error('[SidePanel] Failed to hide session:', err)
			}
		}
		setLastSessionId(null)
		reset()
		setTaskExpanded(false)
		refreshRecentSessions()
	}, [lastSessionId, reset, refreshRecentSessions])

	const handleFilesSelected = useCallback(
		(e: React.ChangeEvent<HTMLInputElement>) => {
			const files = Array.from(e.target.files || [])
			if (!files.length) return
			const next: UploadFile[] = files.map((file) => ({
				fileId: crypto.randomUUID().slice(0, 8),
				name: file.name,
				type: file.type,
				size: file.size,
				dataUrl: '',
			}))

			let remaining = files.length
			files.forEach((file, index) => {
				const reader = new FileReader()
				reader.onload = () => {
					next[index].dataUrl = typeof reader.result === 'string' ? reader.result : ''
					remaining -= 1
					if (remaining === 0) {
						setAttachedFiles((prev) => {
							const merged = [...prev, ...next]
							setUploadFiles(merged)
							return merged
						})
					}
				}
				reader.onerror = () => {
					remaining -= 1
				}
				reader.readAsDataURL(file)
			})

			if (fileInputRef.current) fileInputRef.current.value = ''
		},
		[setUploadFiles]
	)

	const handleRemoveFile = useCallback(
		(fileId: string) => {
			setAttachedFiles((prev) => {
				const merged = prev.filter((f) => f.fileId !== fileId)
				setUploadFiles(merged)
				return merged
			})
		},
		[setUploadFiles]
	)

	const handleDeleteRecent = useCallback(
		async (e: React.MouseEvent, id: string) => {
			e.stopPropagation()
			await hideSession(id)
			await refreshRecentSessions()
		},
		[refreshRecentSessions]
	)

	const runTask = useCallback(
		(task: string) => {
			const normalizedTask = task.trim()
			if (!normalizedTask || status === 'running') return

			setInputValue('')
			setTaskExpanded(false)
			setWorkflowSaved(false)
			setNow(Date.now())
			setView({ name: 'chat' })

			execute(normalizedTask).catch((error) => {
				console.error('[SidePanel] Failed to execute task:', error)
			})
		},
		[execute, status]
	)

	const closeWorkflowEditor = useCallback(() => setWorkflowDraft(null), [])

	const patchWorkflowDraft = useCallback((patch: Partial<WorkflowEntry>) => {
		setWorkflowDraft((prev) => (prev ? { ...prev, ...patch } : prev))
	}, [])

	const handleSaveDraft = useCallback(async () => {
		if (!workflowDraft) return
		await upsertWorkflow(workflowDraft)
		setWorkflowDraft(null)
	}, [upsertWorkflow, workflowDraft])

	const handleRewriteDraft = useCallback(async () => {
		if (!workflowDraft || !config) return
		setWorkflowRewriting(true)
		setWorkflowError(null)
		try {
			const generated = await generateWorkflow({
				config,
				task: workflowDraft.task,
				previous: workflowDraft.content,
			})
			patchWorkflowDraft({ name: generated.name, content: generated.content })
		} catch (error) {
			console.warn('[SidePanel] Failed to rewrite workflow:', error)
			setWorkflowError('AI 修改失败，请检查模型配置后重试；下面的步骤保留未变。')
		} finally {
			setWorkflowRewriting(false)
		}
	}, [config, patchWorkflowDraft, workflowDraft])

	const handleRunDraft = useCallback(async () => {
		if (!workflowDraft) return
		const task = (workflowDraft.task || workflowDraft.content).trim()
		if (!task) return
		await upsertWorkflow(workflowDraft)
		setWorkflowDraft(null)
		runTask(task)
	}, [runTask, upsertWorkflow, workflowDraft])

	const handleSubmit = useCallback(
		(e?: React.SyntheticEvent) => {
			e?.preventDefault()
			runTask(inputValue)
		},
		[inputValue, runTask]
	)

	const handleStop = useCallback(() => {
		stop()
	}, [stop])

	const handleKeyDown = (e: React.KeyboardEvent) => {
		if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
			e.preventDefault()
			handleSubmit()
		}
	}

	// --- View routing ---

	if (view.name === 'config') {
		return (
			<ConfigPanel
				config={config}
				onSave={async (newConfig) => {
					await configure(newConfig)
					setView({ name: 'chat' })
				}}
				onClose={() => setView({ name: 'chat' })}
			/>
		)
	}

	if (view.name === 'skills') {
		return (
			<SkillsPanel
				skills={config?.skills ?? []}
				onSave={setSkills}
				onClose={() => setView({ name: 'chat' })}
			/>
		)
	}

	if (view.name === 'history') {
		return (
			<HistoryList
				onSelect={(id) => setView({ name: 'history-detail', sessionId: id })}
				onBack={() => setView({ name: 'chat' })}
				onRerun={runTask}
			/>
		)
	}

	if (view.name === 'history-detail') {
		return (
			<HistoryDetail
				sessionId={view.sessionId}
				onBack={() => setView({ name: 'history' })}
				onRerun={runTask}
			/>
		)
	}

	// --- Chat view ---

	const isRunning = status === 'running'
	const showEmptyState = !currentTask && history.length === 0 && !isRunning
	const userWorkflows = config?.workflows ?? []

	return (
		<div className="relative flex h-screen overflow-hidden bg-background">
			<MotionOverlay active={isRunning} />

			{/* Left conversation / shortcut rail */}
			<aside className="relative z-10 flex w-[124px] shrink-0 flex-col border-r bg-sidebar">
				<div className="border-b px-2.5 py-3">
					<div className="flex items-center gap-1.5">
						<Logo className="size-5 shrink-0" />
						<span className="truncate text-[11px] font-semibold">Page Agent</span>
					</div>
					<p className="mt-1 text-[9px] text-muted-foreground">任务模式 · 跨 iframe</p>
				</div>

				<div className="flex-1 overflow-y-auto p-2">
					<button
						type="button"
						onClick={handleNewTask}
						className="mb-3 flex w-full cursor-pointer items-center gap-1.5 rounded-lg bg-primary px-2 py-2 text-[10px] font-medium text-primary-foreground transition-opacity hover:opacity-90"
					>
						<MessageSquarePlus className="size-3.5 shrink-0" />
						新任务
					</button>

					<div className="mb-1.5 flex items-center gap-1 px-1 text-[9px] font-medium uppercase tracking-wide text-muted-foreground">
						<WandSparkles className="size-2.5" />
						常用工作流
					</div>
					<div className="space-y-1">
						{userWorkflows.length === 0 && (
							<p className="px-1.5 py-1.5 text-[9px] leading-relaxed text-muted-foreground">
								任务结束后可保存为工作流，点击可编辑后再执行
							</p>
						)}
						{userWorkflows.map((workflow) => (
							<button
								key={workflow.id}
								type="button"
								onClick={() => {
									setWorkflowError(null)
									setWorkflowDraft(workflow)
								}}
								title="点击编辑工作流"
								className="flex w-full cursor-pointer items-center gap-1.5 rounded-lg px-1.5 py-2 text-left text-[10px] text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
							>
								<WandSparkles className="size-3 shrink-0" />
								<span className="truncate">{workflow.name}</span>
							</button>
						))}
					</div>

					{recentSessions.length > 0 && (
						<>
							<div className="mb-1.5 mt-4 flex items-center gap-1 px-1 text-[9px] font-medium uppercase tracking-wide text-muted-foreground">
								<Clock3 className="size-2.5" />
								最近对话
							</div>
							<div className="space-y-1">
								{recentSessions.map((session) => (
									<div
										key={session.id}
										className="group flex items-start gap-1 rounded-lg px-1.5 py-1.5 transition-colors hover:bg-sidebar-accent"
									>
										<button
											type="button"
											onClick={() => setView({ name: 'history-detail', sessionId: session.id })}
											className="flex min-w-0 flex-1 cursor-pointer items-start gap-1 text-left"
											title={session.task}
										>
											<span className="mt-1 size-1 shrink-0 rounded-full bg-muted-foreground/40" />
											<span className="line-clamp-2 flex-1 text-[9px] leading-relaxed text-muted-foreground group-hover:text-sidebar-accent-foreground">
												{session.task}
											</span>
										</button>
										<button
											type="button"
											onClick={(e) => handleDeleteRecent(e, session.id)}
											className="mt-0.5 shrink-0 cursor-pointer rounded p-0.5 text-muted-foreground/50 opacity-0 transition-opacity hover:text-destructive group-hover:opacity-100"
											title="从最近对话移除（全部记录仍保留）"
											aria-label="删除最近对话"
										>
											<X className="size-3" />
										</button>
									</div>
								))}
							</div>
						</>
					)}
				</div>

				<div className="border-t p-2">
					<button
						type="button"
						onClick={() => setView({ name: 'skills' })}
						className="flex w-full cursor-pointer items-center gap-1.5 rounded-lg px-1.5 py-2 text-[10px] text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
					>
						<WandSparkles className="size-3" />
						技能库
					</button>
					<button
						type="button"
						onClick={() => setView({ name: 'history' })}
						className="flex w-full cursor-pointer items-center gap-1.5 rounded-lg px-1.5 py-2 text-[10px] text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
					>
						<History className="size-3" />
						全部记录
					</button>
					<button
						type="button"
						onClick={() => setView({ name: 'config' })}
						className="flex w-full cursor-pointer items-center gap-1.5 rounded-lg px-1.5 py-2 text-[10px] text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
					>
						<Settings className="size-3" />
						设置
					</button>
				</div>
			</aside>

			{/* Main task workspace */}
			<main className="relative z-10 flex min-w-0 flex-1 flex-col">
				<header className="flex items-center justify-between border-b bg-background/90 px-3 py-2.5 backdrop-blur">
					<div className="min-w-0">
						<div className="flex items-center gap-1.5">
							<Bot className="size-3.5 text-blue-500" />
							<h1 className="truncate text-xs font-semibold">浏览器任务助手</h1>
						</div>
						<p className="mt-0.5 truncate text-[9px] text-muted-foreground">
							自动规划 · 分步执行 · 跨页面与 iframe
						</p>
					</div>
					<div className="flex items-center gap-1.5">
						<button
							type="button"
							onClick={openWideWindow}
							title="在独立宽窗口打开"
							aria-label="在独立宽窗口打开"
							className="flex size-6 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
						>
							<Maximize2 className="size-3" />
						</button>
						<StatusDot status={status} />
						<span className="text-[9px] text-muted-foreground">
							{isRunning ? '运行中' : status === 'completed' ? '已完成' : '就绪'}
						</span>
					</div>
				</header>

				<div ref={historyRef} className="flex-1 space-y-3 overflow-y-auto p-3">
					{showEmptyState && (
						<div className="flex min-h-[300px] flex-col items-center justify-center rounded-2xl border border-dashed bg-gradient-to-b from-blue-500/[0.04] to-transparent p-5 text-center">
							<div className="mb-3 flex size-11 items-center justify-center rounded-2xl bg-blue-500/10 text-blue-500">
								<Sparkles className="size-5" />
							</div>
							<h2 className="text-sm font-semibold">告诉我你想完成什么</h2>
							<p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
								我可以自由打开网页、识别 iframe、点击元素、填写表单，并把执行过程整理成清晰的步骤。
							</p>
							<div className="mt-4 flex flex-wrap justify-center gap-1.5">
								{['总结当前页面', '填写当前表单', '识别 iframe'].map((label) => (
									<button
										key={label}
										type="button"
										onClick={() => setInputValue(label)}
										className="cursor-pointer rounded-full border bg-background px-2.5 py-1 text-[9px] text-muted-foreground transition-colors hover:border-blue-500/30 hover:text-foreground"
									>
										{label}
									</button>
								))}
							</div>
						</div>
					)}

					{currentTask && (
						<>
							<div className="flex items-center justify-between px-0.5">
								<span className="text-[9px] font-medium uppercase tracking-wider text-muted-foreground">
									当前任务
								</span>
								<button
									type="button"
									onClick={() => setTaskExpanded((value) => !value)}
									className="flex cursor-pointer items-center gap-0.5 text-[9px] text-muted-foreground hover:text-foreground"
								>
									{taskExpanded ? '折叠过程' : '展开过程'}
									<ChevronRight
										className={`size-3 transition-transform ${taskExpanded ? 'rotate-90' : ''}`}
									/>
								</button>
							</div>
							<TaskRunCard
								task={currentTask}
								status={status}
								history={history}
								activity={activity}
								maxSteps={config?.maxSteps ?? Number.POSITIVE_INFINITY}
								expanded={taskExpanded}
								elapsedMs={elapsedMs}
								onToggle={() => setTaskExpanded((value) => !value)}
								onRerun={
									status !== 'running' && status !== 'idle' ? () => runTask(currentTask) : undefined
								}
								onDelete={
									status !== 'running' && status !== 'idle' ? handleDeleteCurrent : undefined
								}
							/>
							{status !== 'running' &&
								status !== 'idle' &&
								history.some((event) => event.type === 'step' && event.action?.name !== 'done') && (
									<button
										type="button"
										onClick={handleSaveWorkflow}
										disabled={workflowSaved || workflowSaving}
										className="flex w-full cursor-pointer items-center justify-center gap-1 rounded-xl border border-dashed bg-muted/20 py-2 text-[10px] text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground disabled:cursor-default disabled:opacity-60"
									>
										<Save className="size-3" />
										{workflowSaving
											? 'AI 生成工作流中…'
											: workflowSaved
												? '已保存为工作流'
												: '保存为工作流'}
									</button>
								)}
						</>
					)}
				</div>

				<footer className="border-t bg-background p-2.5">
					<input
						ref={fileInputRef}
						type="file"
						multiple
						className="hidden"
						onChange={handleFilesSelected}
					/>
					{attachedFiles.length > 0 && (
						<div className="mb-2 flex flex-wrap gap-1">
							{attachedFiles.map((file) => (
								<span
									key={file.fileId}
									className="flex items-center gap-1 rounded-full border bg-muted/50 py-0.5 pl-2 pr-1 text-[9px] text-muted-foreground"
								>
									<Paperclip className="size-2.5" />
									<span className="max-w-[110px] truncate">{file.name}</span>
									<button
										type="button"
										onClick={() => handleRemoveFile(file.fileId)}
										className="cursor-pointer rounded-full p-0.5 hover:bg-destructive/10 hover:text-destructive"
										aria-label={`移除 ${file.name}`}
									>
										<X className="size-2.5" />
									</button>
								</span>
							))}
						</div>
					)}
					<InputGroup className="relative rounded-xl border-muted bg-muted/30">
						<InputGroupTextarea
							ref={textareaRef}
							placeholder="描述任务，例如：打开网页并上传附件、填写表单…"
							value={inputValue}
							onChange={(e) => setInputValue(e.target.value)}
							onKeyDown={handleKeyDown}
							disabled={isRunning}
							className="min-h-[42px] pr-16 text-[11px] leading-relaxed"
						/>
						<InputGroupAddon align="inline-end" className="absolute bottom-1 right-1">
							<InputGroupButton
								size="icon-sm"
								variant="ghost"
								onClick={() => fileInputRef.current?.click()}
								disabled={isRunning}
								className="size-7 cursor-pointer"
								aria-label="附加文件"
								title="附加文件（可上传）"
							>
								<Paperclip className="size-3" />
							</InputGroupButton>
							{isRunning ? (
								<InputGroupButton
									size="icon-sm"
									variant="destructive"
									onClick={handleStop}
									className="size-7"
									aria-label="停止任务"
									title="停止任务"
								>
									<Square className="size-3" />
								</InputGroupButton>
							) : (
								<InputGroupButton
									size="icon-sm"
									variant="default"
									onClick={() => handleSubmit()}
									disabled={!inputValue.trim()}
									className="size-7 cursor-pointer"
									aria-label="发送任务"
									title="发送任务"
								>
									<Send className="size-3" />
								</InputGroupButton>
							)}
						</InputGroupAddon>
					</InputGroup>
					<p className="mt-1 text-center text-[8px] text-muted-foreground">
						Enter 发送 · Shift + Enter 换行 · 回形针上传附件 · 步骤无上限
					</p>
				</footer>
			</main>

			{workflowDraft && (
				<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-3">
					<div className="flex max-h-[90vh] w-full flex-col rounded-2xl border bg-background shadow-xl">
						<header className="flex items-center justify-between border-b px-3 py-2.5">
							<span className="text-xs font-semibold">常用工作流</span>
							<button
								type="button"
								onClick={closeWorkflowEditor}
								className="cursor-pointer rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
								aria-label="关闭"
							>
								<X className="size-4" />
							</button>
						</header>
						<div className="flex-1 space-y-2 overflow-y-auto p-3">
							<label className="block text-[10px] text-muted-foreground">名称</label>
							<input
								value={workflowDraft.name}
								onChange={(e) => patchWorkflowDraft({ name: e.target.value })}
								className="w-full rounded-lg border bg-background px-2 py-1.5 text-[11px] focus:outline-none focus:ring-2 focus:ring-blue-500/30"
							/>
							<label className="block text-[10px] text-muted-foreground">
								任务指令（执行时发送给 Agent）
							</label>
							<textarea
								value={workflowDraft.task ?? ''}
								onChange={(e) => patchWorkflowDraft({ task: e.target.value })}
								placeholder="例如：搜索“安红，我爱你”，打开第一条结果"
								className="min-h-[56px] w-full resize-y rounded-lg border bg-background p-2 text-[11px] leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-500/30"
							/>
							<label className="block text-[10px] text-muted-foreground">
								工作流步骤（会注入到系统提示）
							</label>
							<textarea
								value={workflowDraft.content}
								onChange={(e) => patchWorkflowDraft({ content: e.target.value })}
								className="min-h-[200px] w-full resize-y rounded-lg border bg-background p-2 text-[11px] leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-500/30"
							/>
							<Button
								variant="outline"
								size="sm"
								className="w-full"
								onClick={handleRewriteDraft}
								disabled={workflowRewriting || !workflowDraft.task.trim()}
							>
								<WandSparkles className="mr-1 size-3" />
								{workflowRewriting ? 'AI 正在重写步骤…' : '一键修改'}
							</Button>
							<p className="text-[9px] leading-relaxed text-muted-foreground">
								修改任务词后，点「一键修改」让 AI 重新识别页面元素并重写步骤，确认后再执行。
							</p>
							{workflowError && (
								<p className="text-[9px] leading-relaxed text-destructive">{workflowError}</p>
							)}
						</div>
						<footer className="flex items-center justify-end gap-2 border-t p-3">
							<Button variant="outline" size="sm" onClick={closeWorkflowEditor}>
								取消
							</Button>
							<Button variant="outline" size="sm" onClick={handleSaveDraft}>
								保存
							</Button>
							<Button
								size="sm"
								onClick={handleRunDraft}
								disabled={
									workflowRewriting ||
									!((workflowDraft.task ?? '').trim() || workflowDraft.content.trim())
								}
							>
								<Play className="mr-1 size-3" />
								执行
							</Button>
						</footer>
					</div>
				</div>
			)}
		</div>
	)
}
