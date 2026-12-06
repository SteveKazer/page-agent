import { describe, expect, it } from 'vitest'

import { tools } from '../tools'
import { normalizeResponse } from './autoFixer'

function parseArgs(normalized: any) {
	return JSON.parse(normalized.choices[0].message.tool_calls[0].function.arguments)
}

function responseWithArgs(argsStr: string) {
	return {
		choices: [
			{
				message: {
					role: 'assistant' as const,
					tool_calls: [
						{
							id: 'call_1',
							type: 'function' as const,
							function: { name: 'AgentOutput', arguments: argsStr },
						},
					],
				},
			},
		],
	}
}

describe('normalizeResponse', () => {
	it('repairs mangled JSON where a nested object lost its braces', () => {
		// Real failure seen in the wild: provider emitted
		//   "click_element_by_index": "index":1
		// instead of {"index":1}, making the whole arguments string invalid JSON.
		const malformed =
			'{"action": {"click_element_by_index": "index":1}, ' +
			'"evaluation_previous_goal": "not started", "memory": "m", "next_goal": "click [1]"}'

		const normalized = normalizeResponse(responseWithArgs(malformed), tools)
		const args = parseArgs(normalized)

		expect(args.action).toEqual({ click_element_by_index: { index: 1 } })
	})

	it('does not throw when arguments cannot be parsed into an object; falls back to wait', () => {
		// A string that is not JSON and cannot be repaired must not crash the loop
		// with "Cannot create property 'action' on string".
		const normalized = normalizeResponse(responseWithArgs('not json at all'), tools)
		const args = parseArgs(normalized)

		expect(args.action).toEqual({ wait: { seconds: 1 } })
	})

	it('parses a valid AgentOutput arguments string unchanged', () => {
		const valid = JSON.stringify({
			action: { click_element_by_index: { index: 4 } },
			evaluation_previous_goal: 'x',
			memory: 'y',
			next_goal: 'z',
		})

		const normalized = normalizeResponse(responseWithArgs(valid), tools)
		expect(parseArgs(normalized).action).toEqual({ click_element_by_index: { index: 4 } })
	})

	it('unwraps double-stringified arguments', () => {
		// arguments is a JSON string whose own value is again a JSON string.
		const inner = JSON.stringify({
			action: { wait: { seconds: 2 } },
			evaluation_previous_goal: 'x',
			memory: 'y',
			next_goal: 'z',
		})
		const doubled = JSON.stringify(inner)

		const normalized = normalizeResponse(responseWithArgs(doubled), tools)
		expect(parseArgs(normalized).action).toEqual({ wait: { seconds: 2 } })
	})

	it('coerces primitive action input for single-field tools', () => {
		// {"click_element_by_index": 2} should become {"click_element_by_index": {"index": 2}}
		const valid = JSON.stringify({
			action: { click_element_by_index: 2 },
			evaluation_previous_goal: 'x',
			memory: 'y',
			next_goal: 'z',
		})

		const normalized = normalizeResponse(responseWithArgs(valid), tools)
		expect(parseArgs(normalized).action).toEqual({ click_element_by_index: { index: 2 } })
	})
})
