import {
	Bot,
	ChevronRight,
	Clock3,
	FileText,
	FormInput,
	Globe2,
	History,
	LayoutList,
	MessageSquarePlus,
	MousePointer2,
	Paperclip,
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
import { Logo, MotionOverlay, StatusDot } from '@/components/misc'
import { SkillsPanel } from '@/components/SkillsPanel'
import { TaskRunCard } from '@/components/TaskRunCard'
import { Button } from '@/components/ui/button'
import {
	InputGroup,
	InputGroupAddon,
	InputGroupButton,
	InputGroupTextarea,
} from '@/components/ui/input-group'
import { hideSession, listVisibleSessions, saveSession, type SessionRecord } from '@/lib/db'

import { useAgent, type UploadFile } from '../../agent/useAgent'

type View =
	| { name: 'chat' }
	| { name: 'config' }
	| { name: 'history' }
	| { name: 'skills' }
	| { name: 'history-detail'; sessionId: string }

const quickTasks = [
	{
		icon: FileText,
		label: '总结页面',
		task: '请总结当前页面的核心内容，提取关键信息、重要数据和下一步建议。',
	},
	{
		icon: FormInput,
		label: '填写表单',
		task: '分析当前页面的表单字段，填写你能确定的内容。不要提交，先告诉我填写结果。',
	},
	{
		icon: LayoutList,
		label: '识别 iframe',
		task: '识别当前页面中的所有 iframe，总结每个 iframe 的用途，并列出可操作元素。',
	},
	{
		icon: Globe2,
		label: '打开网页',
		task: '打开 https://www.baidu.com，搜索“Page Agent”，总结前 5 条搜索结果。',
	},
	{
		icon: MousePointer2,
		label: '采集链接',
		task: '采集当前页面中的所有链接，去重后按域名分组，并给出简短摘要。',
	},
]

export default function App() {
	const [view, setView] = useState<View>({ name: 'chat' })
	const [inputValue, setInputValue] = useState('')
	const [taskExpanded, setTaskExpanded] = useState(true)
	const [recentSessions, setRecentSessions] = useState<SessionRecord[]>([])
	const [attachedFiles, setAttachedFiles] = useState<UploadFile[]>([])
	const fileInputRef = useRef<HTMLInputElement>(null)
	const historyRef = useRef<HTMLDivElement>(null)
	const textareaRef = useRef<HTMLTextAreaElement>(null)

	const {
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
				.then(() => refreshRecentSessions())
				.catch((err) => console.error('[SidePanel] Failed to save session:', err))
		}
	}, [status, history, currentTask, refreshRecentSessions])

	// Auto-scroll only while the task details are expanded.
	useEffect(() => {
		if (taskExpanded && historyRef.current) {
			historyRef.current.scrollTop = historyRef.current.scrollHeight
		}
	}, [history, activity, taskExpanded])

	const handleNewTask = useCallback(() => {
		reset()
		setInputValue('')
		setAttachedFiles([])
		setUploadFiles([])
		setTaskExpanded(true)
		setView({ name: 'chat' })
		textareaRef.current?.focus()
	}, [reset, setUploadFiles])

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
					next[index].dataUrl = String(reader.result || '')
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
			setTaskExpanded(true)
			setView({ name: 'chat' })

			execute(normalizedTask).catch((error) => {
				console.error('[SidePanel] Failed to execute task:', error)
			})
		},
		[execute, status]
	)

	const handleSubmit = useCallback(
		(e?: React.SyntheticEvent) => {
			e?.preventDefault()
			runTask(inputValue)
		},
		[inputValue, runTask]
	)

	const handleStop = useCallback(() => {
		void stop()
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
						<Sparkles className="size-2.5" />
						快捷任务
					</div>
					<div className="space-y-1">
						{quickTasks.map(({ icon: Icon, label, task }) => (
							<button
								key={label}
								type="button"
								onClick={() => runTask(task)}
								disabled={isRunning}
								className="flex w-full cursor-pointer items-center gap-1.5 rounded-lg px-1.5 py-2 text-left text-[10px] text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground disabled:cursor-not-allowed disabled:opacity-40"
							>
								<Icon className="size-3 shrink-0" />
								<span className="truncate">{label}</span>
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
											onClick={() =>
												setView({ name: 'history-detail', sessionId: session.id })
											}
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
								onToggle={() => setTaskExpanded((value) => !value)}
							/>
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
		</div>
	)
}
