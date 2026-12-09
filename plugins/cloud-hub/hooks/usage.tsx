import { savvyTurnComplete } from './savvy'
import { onTurnComplete, onTurnStart } from './workflows'
import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Lim, UsageState } from '../types'
import { addLog } from './log'

const EMPTY: UsageState = { limits: [], ctx: null, run: { on: false, since: 0, startLimits: [], startTokens: 0 }, last: null, total: { prompts: 0, ms: 0, tokens: 0, pcts: [] } }
const state = atom({ plugin: 'cloud-hub', key: 'usage' } as const, EMPTY, { shape: 'usage-2' })

const limitsOf = (rl: any[]): Lim[] =>
  (rl ?? []).map(r => {
    const at = r.resetsAt ? Date.parse(r.resetsAt) : NaN

    return { kind: String(r.kind), pct: Number(r.percentUsed), resetsAt: Number.isFinite(at) ? at : null }
  })
const ctxOf = (c: any) =>
  c && c.window > 0 ? { tokens: c.tokens ?? 0, window: c.window, pct: c.percent ?? ((c.tokens ?? 0) / c.window) * 100 } : null
const nameOf = (kind: string) =>
  kind === 'five_hour' ? '5h' : kind === 'seven_day' ? '7d' : kind.replace(/^seven_day_/, '7d ').replace('_', ' ')
const k = (n: number) => (Math.abs(n) >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(Math.round(n)))
const round1 = (n: number) => Math.round(n * 10) / 10
const fmtIn = (at: number | null, now: number) => {
  if (at === null || at <= now) return ''
  const m = Math.max(1, Math.floor((at - now) / 60000))
  if (m < 60) return `${m}m`
  if (m < 1440) return `${Math.floor(m / 60)}h ${m % 60}m`

  return `${Math.floor(m / 1440)}d ${Math.floor((m % 1440) / 60)}h`
}
const dur = (ms: number) => (ms < 60000 ? `${Math.round(ms / 1000)}s` : `${Math.floor(ms / 60000)}m ${Math.round((ms % 60000) / 1000)}s`)
const signed = (n: number) => (n <= 0 ? '<0.1' : `+${n.toFixed(1)}`)

async function refresh($: any) {
  const u = await $.session.usage().catch(() => null)
  if (!u) return
  await update($, state, s => ({ ...s, limits: limitsOf(u.rateLimits), ctx: ctxOf(u.context) }))
}

export async function startUsage($: any) {
  void refresh($)
  $.clock.every(30000, () => refresh($))
}

export async function usageStatus($: any): Promise<string> {
  const s = await read($, state)
  if (s.run.on) return 'prompt running…'
  return s.total.prompts === 0 ? 'no prompts yet' : `${s.total.prompts} prompt${s.total.prompts === 1 ? '' : 's'}`
}

export async function renderUsage($: any, e: any) {
  const { Box, Text } = $.ui.resolve(e) as any
  const s = await read($, state)
  const now = Date.now()
  const deltas = s.run.on
    ? s.limits.map(l => ({ kind: l.kind, pct: round1(l.pct - (s.run.startLimits.find(x => x.kind === l.kind)?.pct ?? l.pct)) }))
    : (s.last?.deltas ?? [])
  const tokens = s.run.on ? (s.ctx?.tokens ?? 0) - s.run.startTokens : (s.last?.tokens ?? 0)
  const convo = (s.limits.length > 0 ? s.limits.map(l => l.kind) : s.total.pcts.map(p => p.kind)).map(kind => ({
    kind,
    pct: round1((s.total.pcts.find(x => x.kind === kind)?.pct ?? 0) + (s.run.on ? Math.max(0, deltas.find(d => d.kind === kind)?.pct ?? 0) : 0)),
  }))
  const took = s.run.on ? now - s.run.since : (s.last?.ms ?? 0)

  return (
    <Box flexDirection="column" gap={1}>
      <Box flexDirection="row" flexWrap="wrap" columnGap={4} rowGap={1}>
        <Box flexDirection="column">
          <Text dimColor size="caption" weight="semibold">
            {s.run.on ? 'THIS PROMPT · ESTIMATE, RUNNING' : 'LAST PROMPT · ESTIMATE'}
          </Text>
          {!s.run.on && s.last === null && <Text dimColor>Send a prompt to see what it used.</Text>}
          {(s.run.on || s.last !== null) && (
            <Box flexDirection="column">
              <Text weight="bold">
                {deltas.length === 0 ? 'no plan limits to measure' : deltas.map(d => `${signed(d.pct)}% of ${nameOf(d.kind)}`).join('  ·  ')}
              </Text>
              <Text dimColor size="caption">
                {tokens > 0 ? `${k(tokens)} tokens added to context · ` : ''}
                {took > 0 ? `${dur(took)}` : ''}
                {!s.run.on && s.last ? ` · ${new Date(s.last.at).toLocaleTimeString('en-GB')}` : ''}
              </Text>
            </Box>
          )}
        </Box>
        <Box flexDirection="column">
          <Text dimColor size="caption" weight="semibold">
            CONVERSATION · ESTIMATE
          </Text>
          {s.total.prompts === 0 && !s.run.on && <Text dimColor>No prompts finished yet.</Text>}
          {(s.total.prompts > 0 || s.run.on) && (
            <Box flexDirection="column">
              <Text weight="bold">
                {convo.length === 0 ? 'no plan limits to measure' : convo.map(d => `${d.pct <= 0 ? '<0.1' : `+${d.pct.toFixed(1)}`}% of ${nameOf(d.kind)}`).join('  ·  ')}
              </Text>
              <Text dimColor size="caption">
                {s.total.prompts + (s.run.on ? 1 : 0)} prompt{s.total.prompts + (s.run.on ? 1 : 0) === 1 ? '' : 's'}
                {s.total.tokens + Math.max(0, tokens) > 0 ? ` · ${k(s.total.tokens + (s.run.on ? Math.max(0, tokens) : 0))} tokens` : ''}
                {` · ${dur(s.total.ms + (s.run.on ? took : 0))} working`}
              </Text>
            </Box>
          )}
        </Box>
      </Box>
    </Box>
  )
}

export const registerUsage: Register = on => {
  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) await onTurnStart($, e.turnId)
    const u = await $.session.usage().catch(() => null)
    if (u) {
      const limits = limitsOf(u.rateLimits)
      await update($, state, s => ({
        ...s,
        limits,
        ctx: ctxOf(u.context),
        run: { on: true, since: Date.now(), startLimits: limits.map(l => ({ kind: l.kind, pct: l.pct })), startTokens: u.context.tokens ?? 0 },
      }))
    }

    return next(e)
  })

  on('session.measure', async ($, e, next) => {
    await update($, state, s => ({ ...s, limits: limitsOf(e.rateLimits), ctx: ctxOf(e.context) }))

    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    await savvyTurnComplete($, e)
    await onTurnComplete($, e.answer, e.isAborted, e.agentId, e.turnId)
    const u = await $.session.usage().catch(() => null)
    const now = Date.now()
    const cur = await read($, state)
    if (cur.run.on) {
      const limits = u ? limitsOf(u.rateLimits) : cur.limits
      const ctx = u ? ctxOf(u.context) : cur.ctx
      const deltas = limits.map(l => ({
        kind: l.kind,
        pct: round1(l.pct - (cur.run.startLimits.find(x => x.kind === l.kind)?.pct ?? l.pct)),
      }))
      const last = { at: now, ms: now - cur.run.since, deltas, tokens: (ctx?.tokens ?? 0) - cur.run.startTokens }
      await update($, state, s => ({
        ...s,
        limits,
        ctx,
        last,
        run: { ...s.run, on: false },
        total: {
          prompts: s.total.prompts + 1,
          ms: s.total.ms + last.ms,
          tokens: s.total.tokens + Math.max(0, last.tokens),
          pcts: deltas.map(d => ({ kind: d.kind, pct: round1((s.total.pcts.find(x => x.kind === d.kind)?.pct ?? 0) + Math.max(0, d.pct)) })),
        },
      }))
      void addLog($, 'claude', `prompt ${deltas.map(d => `${signed(d.pct)}% ${nameOf(d.kind)}`).join(' · ') || 'done'} · ${dur(last.ms)}`)
    }

    return next(e)
  })
}
