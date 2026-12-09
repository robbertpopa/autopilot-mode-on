export type Option = { value: string; label: string }
export type Account = { ok: boolean; line1: string; line2: string; current: string; options: Option[] }
export type Accounts = { github: Account; azure: Account; at: number }

export type Sub = { id: string; name: string }
export type Line = { resource: string; kind: string; category: string; meter: string; cost: number }
export type Costs = {
  rg: string
  loading: boolean
  error: string
  currency: string
  lines: Line[]
  at: number
}
export type Lim = { kind: string; pct: number; resetsAt: number | null }
export type Last = { at: number; ms: number; deltas: { kind: string; pct: number }[]; tokens: number }
export type UsageState = {
  limits: Lim[]
  ctx: { tokens: number; window: number; pct: number } | null
  run: { on: boolean; since: number; startLimits: { kind: string; pct: number }[]; startTokens: number }
  last: Last | null
  total: { prompts: number; ms: number; tokens: number; pcts: { kind: string; pct: number }[] }
}
export type LogEntry = { at: number; who: string; text: string }
export type View = { sub: Sub; groups: string[]; error: string; selected: string; costs: Costs }

export type Step = { id: string; kind: 'chat' | 'agent' | 'orch' | 'gate'; title: string; text: string; model?: string; onlyIf?: 'feature'; phase?: string }
export type Workflow = { id: string; name: string; steps: Step[] }
export type Run = {
  wf: string
  i: number
  status: 'idle' | 'sent' | 'running' | 'waiting' | 'done' | 'stopped'
  input: string
  agentId: string
  turnId: string
  results: string[]
}

export type Phase = 'plan' | 'design' | 'delegate' | 'review' | 'close'

export type PlannedTask = {
  title: string
  tier: string
  after: number[]
}

export type Flow = {
  title: string
  total: number
  done: number
  running: number
  phase: Phase
  isFinished: boolean
  tasks: PlannedTask[]
}

export type AgentStatus = 'running' | 'done' | 'failed'

export type AgentRun = {
  id: string
  agentId?: string
  type: string
  description: string
  model: string
  effort?: string
  status: AgentStatus
  startedAt: number
  endedAt?: number
  contextTokens: number
  contextMax: number
  tokens: number
  costUsd: number
  steps: number
  round: number
  /** Self-reported by the worker through the `step` tool. */
  stepDone?: number
  stepTotal?: number
  stepNote?: string
}

export type Panel = {
  isCompact: boolean
  isDoneCollapsed: boolean
  autoOpenedFor: string
}

declare module 'claude-code' {
  interface PluginState {
    'cloud-hub': { view: Shaped<View>; accounts: Shaped<Accounts>; gate: boolean; open: string[]; collapsed: string[]; log: Shaped<LogEntry[]>; usage: Shaped<UsageState>; workflows: Shaped<Workflow[]>; wfRun: Shaped<Run>; wfSel: string; wfOpen: string; wfLive: { since: number; tools: number; last: string }; savvyFlow: Flow | null; savvyAgents: AgentRun[]; savvyPanel: Panel; savvyNow: number }
  }
}
