import { atom, read, update } from 'claude-code'

import type { LogEntry } from '../types'

export const log = atom({ plugin: 'cloud-hub', key: 'log' } as const, [] as LogEntry[], { shape: 'log-1' })

export async function addLog($: any, who: string, text: string) {
  await update($, log, list => [...list, { at: Date.now(), who, text }].slice(-40))
}

export async function readLog($: any): Promise<LogEntry[]> {
  return read($, log)
}
