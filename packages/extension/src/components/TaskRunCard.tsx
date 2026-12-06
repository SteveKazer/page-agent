import type { AgentActivity, AgentStatus, HistoricalEvent } from '@page-agent/core'
import {
	BrainCircuit,
	CheckCircle2,
	ChevronDown,
	ChevronRight,
	CircleDashed,
	Loader2,
	MessageSquareText,
	OctagonX,
	RotateCcw,
	Square,
	Trash2,
} from 'lucide-react'

import { ActivityCard, EventCard } from '@/components/cards'
import { cn } from '@/lib/utils'

interface TaskRunCardProps {
	task: string
	status: AgentStatus
	history: HistoricalEvent[]
	activity: AgentActivity | null
	maxSteps: number
	expanded: boolean
	elapsedMs: number
	onToggle: () => void
	/** Rerun the task (pinned at the card bottom when provided). */
	onRerun?: () => void
	/** Delete / remove the task (pinned at the card bottom when provided). */
	onDelete?: () => void
}

function formatElapsed(ms: number): string {
	const total = Math.max(0, Math.floor(ms / 1000))
	const days = Math.floor(total / 86400)
	const hours = Math.floor((total % 86400) / 3600)
	const minutes = Math.floor((total % 3600) / 60)
	const seconds = total % 60
	const parts: string[] = []
	if (days > 0) parts.push(`${days}天`)
	if (days > 0 || hours > 0) parts.push(`${hours}时`)
	if (days > 0 || hours > 0 || minutes > 0) parts.push(`${minutes}分`)
	parts.push(`${seconds}秒`)
	return parts.join(' ')
}

const statusText: Record<AgentStatus, string> = {
	idle: '准备就绪',
	running: '正在执行',
	completed: '任务完成',
	error: '执行失败',
	stopped: '已停止',
}

export function TaskRunCard({
	task,
	status,
	history,
	activity,
	maxSteps,
	expanded,
	elapsedMs,
	onToggle,
	onRerun,
	onDelete,
}: TaskRunCardProps) {
	const steps = history.filter((event) => event.type === 'step')
	const lastStep = steps.at(-1)
	const compressed = history.some(
		(event) => event.type === 'observation' && event.content.startsWith('Context compressed:')
	)
	const currentGoal =
		lastStep?.type === 'step' ? lastStep.reflection.next_goal || '' : '正在理解任务与页面…'
	const doneStep = lastStep?.type === 'step' && lastStep.action?.name === 'done' ? lastStep : null
	const lastError = [...history].reverse().find((event) => event.type === 'error')
	const resultText = doneStep
		? ((doneStep.action.input as { text?: string })?.text ?? doneStep.action.output)
		: lastError?.type === 'error'
			? lastError.message
			: ''
	const finished = status !== 'running' && status !== 'idle'
	const phase: 'think' | 'plan' | 'act' =
		activity?.type === 'executing'
			? 'act'
			: activity?.type === 'thinking'
				? steps.length === 0
					? 'think'
					: 'plan'
				: steps.length === 0
					? 'think'
					: 'plan'
	const runningLabel = phase === 'think' ? '思考中' : phase === 'plan' ? '规划中' : '操作页面'
	const unlimited = !Number.isFinite(maxSteps)
	const progress =
		status === 'completed'
			? 100
			: unlimited
				? Math.min(92, 20 + steps.length * 6)
				: Math.min(95, (steps.length / maxSteps) * 100)

	const StatusIcon =
		status === 'running'
			? Loader2
			: status === 'completed'
				? CheckCircle2
				: status === 'error'
					? OctagonX
					: status === 'stopped'
						? Square
						: CircleDashed

	return (
		<section
			className={cn(
				'overflow-hidden rounded-2xl border bg-card shadow-sm transition-colors',
				status === 'running' ? 'border-blue-500/30' : 'border-border'
			)}
		>
			<button
				type="button"
				onClick={onToggle}
				className="w-full cursor-pointer px-3 py-3 text-left transition-colors hover:bg-muted/40"
				aria-expanded={expanded}
			>
				<div className="flex items-start gap-2.5">
					<div
						className={cn(
							'mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full',
							status === 'running' && 'bg-blue-500/10 text-blue-500',
							status === 'completed' && 'bg-emerald-500/10 text-emerald-500',
							status === 'error' && 'bg-destructive/10 text-destructive',
							status === 'stopped' && 'bg-muted text-muted-foreground'
						)}
					>
						<StatusIcon className={cn('size-3.5', status === 'running' && 'animate-spin')} />
					</div>
					<div className="min-w-0 flex-1">
						<div className="flex items-center gap-2">
							<span className="text-xs font-semibold">
								{status === 'running' ? runningLabel : statusText[status]}
							</span>
							<span className="text-[10px] text-muted-foreground">
								{unlimited ? `已执行 ${steps.length} 步` : `${steps.length}/${maxSteps} 步`}
							</span>
							<span className="ml-auto text-[10px] tabular-nums text-muted-foreground">
								已用时 {formatElapsed(elapsedMs)}
							</span>
						</div>
						{status === 'running' && (
							<div className="mt-1 flex items-center gap-0.5 text-[8px] leading-none">
								<span
									className={cn(
										'rounded px-1 py-0.5',
										phase === 'think'
											? 'bg-blue-500/10 font-medium text-blue-500'
											: 'text-muted-foreground/60'
									)}
								>
									思考
								</span>
								<ChevronRight className="size-2.5 text-muted-foreground/30" />
								<span
									className={cn(
										'rounded px-1 py-0.5',
										phase === 'plan'
											? 'bg-blue-500/10 font-medium text-blue-500'
											: 'text-muted-foreground/60'
									)}
								>
									规划
								</span>
								<ChevronRight className="size-2.5 text-muted-foreground/30" />
								<span
									className={cn(
										'rounded px-1 py-0.5',
										phase === 'act'
											? 'bg-blue-500/10 font-medium text-blue-500'
											: 'text-muted-foreground/60'
									)}
								>
									操作页面
								</span>
							</div>
						)}
						<p
							className={cn(
								'mt-1 line-clamp-2 text-[11px] leading-relaxed',
								finished && !expanded ? 'text-foreground' : 'text-muted-foreground'
							)}
						>
							{finished && !expanded && resultText ? (
								<>
									<span className="mr-1 font-medium text-muted-foreground">结果：</span>
									{resultText}
								</>
							) : (
								currentGoal
							)}
						</p>
					</div>
					<ChevronDown
						className={cn(
							'mt-1 size-4 shrink-0 text-muted-foreground transition-transform',
							expanded && 'rotate-180'
						)}
					/>
				</div>
				<div className="mt-2.5 h-1 overflow-hidden rounded-full bg-muted">
					<div
						className={cn(
							'h-full rounded-full transition-all duration-500',
							status === 'error' ? 'bg-destructive' : 'bg-blue-500'
						)}
						style={{ width: `${Math.max(4, progress)}%` }}
					/>
				</div>
			</button>

			{expanded && (
				<div className="max-h-[50vh] overflow-y-auto border-t bg-muted/15 px-3 py-3">
					<div className="mb-3 flex items-start gap-2 rounded-xl bg-background/80 p-2.5">
						<MessageSquareText className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
						<p className="whitespace-pre-wrap text-[11px] leading-relaxed">{task}</p>
					</div>

					{compressed && (
						<div className="mb-2 flex items-center gap-1.5 rounded-lg bg-violet-500/5 px-2 py-1.5 text-[10px] text-violet-600 dark:text-violet-400">
							<BrainCircuit className="size-3" />
							旧上下文已自动压缩，完整步骤仍保留在这里
						</div>
					)}

					{history.length === 0 && status === 'running' && (
						<div className="rounded-lg border border-dashed p-3 text-center text-[11px] text-muted-foreground">
							正在分析页面并规划第一步…
						</div>
					)}

					<div className="space-y-2">
						{history.map((event, index) => (
							<EventCard key={index} event={event} />
						))}
					</div>

					{activity && (
						<div className="mt-2">
							<ActivityCard activity={activity} />
						</div>
					)}
				</div>
			)}

			{(onRerun || onDelete) && (
				<div className="flex items-center gap-2 border-t border-border/60 px-3 py-2.5">
					{onRerun && (
						<button
							type="button"
							onClick={onRerun}
							className="flex cursor-pointer items-center gap-1 rounded-lg border bg-background px-2.5 py-1 text-[10px] text-muted-foreground transition-colors hover:border-blue-500/30 hover:text-foreground"
						>
							<RotateCcw className="size-3" />
							重试
						</button>
					)}
					{onDelete && (
						<button
							type="button"
							onClick={onDelete}
							className="flex cursor-pointer items-center gap-1 rounded-lg border bg-background px-2.5 py-1 text-[10px] text-muted-foreground transition-colors hover:border-destructive/40 hover:text-destructive"
						>
							<Trash2 className="size-3" />
							删除
						</button>
					)}
				</div>
			)}
		</section>
	)
}
