import type { HistoricalEvent } from '@page-agent/core'
import { type DBSchema, type IDBPDatabase, openDB } from 'idb'

const DB_NAME = 'page-agent-ext'
const DB_VERSION = 1

export interface SessionRecord {
	id: string
	task: string
	history: HistoricalEvent[]
	status: 'completed' | 'error' | 'stopped'
	createdAt: number
	/** Soft-delete flag: removed from "recent", but still kept in full history. */
	hidden?: boolean
}

interface PageAgentDB extends DBSchema {
	sessions: {
		key: string
		value: SessionRecord
		indexes: { 'by-created': number }
	}
}

let dbPromise: Promise<IDBPDatabase<PageAgentDB>> | null = null

function getDB() {
	if (!dbPromise) {
		dbPromise = openDB<PageAgentDB>(DB_NAME, DB_VERSION, {
			upgrade(db) {
				const store = db.createObjectStore('sessions', { keyPath: 'id' })
				store.createIndex('by-created', 'createdAt')
			},
		})
	}
	return dbPromise
}

export async function saveSession(
	session: Omit<SessionRecord, 'id' | 'createdAt'>
): Promise<SessionRecord> {
	const db = await getDB()
	const record: SessionRecord = {
		...session,
		id: crypto.randomUUID(),
		createdAt: Date.now(),
	}
	await db.put('sessions', record)
	return record
}

/** List all sessions (including soft-deleted), newest first */
export async function listSessions(): Promise<SessionRecord[]> {
	const db = await getDB()
	const all = await db.getAllFromIndex('sessions', 'by-created')
	return all.reverse()
}

/** List only sessions that are not soft-deleted, newest first */
export async function listVisibleSessions(): Promise<SessionRecord[]> {
	return (await listSessions()).filter((session) => !session.hidden)
}

export async function getSession(id: string): Promise<SessionRecord | undefined> {
	const db = await getDB()
	return db.get('sessions', id)
}

/** Soft delete: hide from recent list but keep in full history */
export async function hideSession(id: string): Promise<void> {
	const db = await getDB()
	const record = await db.get('sessions', id)
	if (record) {
		await db.put('sessions', { ...record, hidden: true })
	}
}

/** Restore a soft-deleted session */
export async function unhideSession(id: string): Promise<void> {
	const db = await getDB()
	const record = await db.get('sessions', id)
	if (record) {
		await db.put('sessions', { ...record, hidden: false })
	}
}

/** Hard delete a single session */
export async function deleteSession(id: string): Promise<void> {
	const db = await getDB()
	await db.delete('sessions', id)
}

/** Hard delete all sessions */
export async function clearSessions(): Promise<void> {
	const db = await getDB()
	await db.clear('sessions')
}
