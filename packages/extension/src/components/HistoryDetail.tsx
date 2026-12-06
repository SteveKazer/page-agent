import type { AgentStatus } from '@page-agent/core'
import { ArrowLeft } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import { type SessionRecord, deleteSession, getSession } from '@/lib/db'

import { TaskRunCard } from './TaskRunCard'

export function HistoryDetail({
	sessionId,
	onBack,
	onRerun,
}: {
	sessionId: string
	onBack: () => void
	onRerun: (task: string) => void
}) {
	const [session, setSession] = useState<SessionRecord | null>(null)
	const [expanded, setExpanded] = useState(true)

	useEffect(() => {
		setExpanded(true)
		getSession(sessionId).then((s) => setSession(s ?? null))
	}, [sessionId])

	if (!session) {
		return (
			<div className="flex items-center justify-center h-screen text-xs text-muted-foreground">
				Loading...
			</div>
		)
	}

	const handleDelete = async () => {
		await deleteSession(sessionId)
		onBack()
	}

	return (
		<div className="flex flex-col h-screen bg-background">
			{/* Header */}
			<header className="flex items-center gap-2 border-b px-3 py-2">
				<Button variant="ghost" size="icon-sm" onClick={onBack} className="cursor-pointer">
					<ArrowLeft className="size-3.5" />
				</Button>
				<span className="text-sm font-medium truncate flex-1">上次对话</span>
			</header>

			{/* Conversation — same collapsible card style as the live chat view */}
			<div className="flex-1 overflow-y-auto p-3">
				<TaskRunCard
					task={session.task}
					status={session.status as AgentStatus}
					history={session.history}
					activity={null}
					maxSteps={Number.POSITIVE_INFINITY}
					expanded={expanded}
					elapsedMs={0}
					onToggle={() => setExpanded((v) => !v)}
					onRerun={() => onRerun(session.task)}
					onDelete={handleDelete}
				/>
			</div>
		</div>
	)
}
