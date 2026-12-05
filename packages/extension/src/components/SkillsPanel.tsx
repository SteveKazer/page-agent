import { ArrowLeft, CornerUpLeft, Plus, Save, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import type { SkillEntry } from '@/agent/useAgent'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'

interface SkillsPanelProps {
	skills: SkillEntry[]
	onSave: (skills: SkillEntry[]) => Promise<void>
	onClose: () => void
}

const EXAMPLE_SKILL = `# 技能名称

在这里写清楚这个技能的步骤、规则和输出格式。
Agent 会在相关任务中参考这些内容。`

export function SkillsPanel({ skills, onSave, onClose }: SkillsPanelProps) {
	const [draft, setDraft] = useState<SkillEntry[]>(skills)
	const [saving, setSaving] = useState(false)

	useEffect(() => setDraft(skills), [skills])

	const addSkill = useCallback(() => {
		setDraft((prev) => [
			...prev,
			{
				id: crypto.randomUUID(),
				name: `新技能 ${prev.length + 1}`,
				task: '',
				content: EXAMPLE_SKILL,
				enabled: true,
			},
		])
	}, [])

	const updateSkill = useCallback((id: string, patch: Partial<SkillEntry>) => {
		setDraft((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)))
	}, [])

	const removeSkill = useCallback((id: string) => {
		setDraft((prev) => prev.filter((s) => s.id !== id))
	}, [])

	const handleSave = async () => {
		setSaving(true)
		try {
			await onSave(draft)
			onClose()
		} finally {
			setSaving(false)
		}
	}

	return (
		<div className="flex h-screen flex-col bg-background">
			<header className="flex items-center gap-2 border-b px-3 py-2">
				<Button
					variant="ghost"
					size="icon-sm"
					onClick={onClose}
					className="cursor-pointer"
					aria-label="返回"
				>
					<ArrowLeft className="size-3.5" />
				</Button>
				<span className="flex-1 text-sm font-medium">技能库 (Skills)</span>
				<Button
					size="sm"
					onClick={handleSave}
					disabled={saving}
					className="h-7 cursor-pointer text-[10px]"
				>
					{saving ? (
						'保存中…'
					) : (
						<>
							<Save className="mr-1 size-3" />
							保存
						</>
					)}
				</Button>
			</header>

			<div className="flex-1 space-y-3 overflow-y-auto p-3">
				<p className="rounded-lg bg-muted/50 p-2.5 text-[10px] leading-relaxed text-muted-foreground">
					工作流 = 任务指令 + 执行步骤。点击左侧技能会用「任务指令」发起任务，执行步骤会注入到 Agent
					系统提示中，指导它按你的流程操作。启用后才会出现在左侧列表。
				</p>

				{draft.length === 0 && (
					<div className="flex flex-col items-center justify-center gap-2 py-10 text-muted-foreground">
						<p className="text-xs">还没有技能</p>
					</div>
				)}

				{draft.map((skill) => (
					<div key={skill.id} className="rounded-xl border bg-card p-2.5">
						<div className="flex items-center gap-2">
							<Input
								value={skill.name}
								onChange={(e) => updateSkill(skill.id, { name: e.target.value })}
								className="h-8 flex-1 text-xs"
								placeholder="技能名称"
							/>
							<Switch
								checked={skill.enabled}
								onCheckedChange={(value) => updateSkill(skill.id, { enabled: value })}
							/>
							<Button
								variant="ghost"
								size="icon-sm"
								onClick={() => removeSkill(skill.id)}
								className="cursor-pointer text-muted-foreground hover:text-destructive"
								aria-label="删除技能"
							>
								<Trash2 className="size-3.5" />
							</Button>
						</div>
						<Input
							value={skill.task ?? ''}
							onChange={(e) => updateSkill(skill.id, { task: e.target.value })}
							className="mt-2 h-8 text-xs"
							placeholder="任务指令，例如：在百度搜索“关键词”并打开第一条结果"
						/>
						<textarea
							value={skill.content}
							onChange={(e) => updateSkill(skill.id, { content: e.target.value })}
							rows={8}
							className="mt-2 w-full resize-y rounded-md border border-input bg-background px-2.5 py-2 font-mono text-[11px] leading-relaxed"
							placeholder="技能内容（Markdown）"
						/>
					</div>
				))}

				<Button
					variant="outline"
					onClick={addSkill}
					className="w-full cursor-pointer border-dashed text-xs"
				>
					<Plus className="mr-1 size-3.5" />
					添加技能
				</Button>
			</div>
		</div>
	)
}
