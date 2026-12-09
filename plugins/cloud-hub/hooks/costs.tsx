import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Costs, Line, View } from '../types'
import { FALLBACK, ICONS } from './icons'
import { addLog } from './log'

const PANE = 'cloud-hub'
const noCosts: Costs = { rg: '', loading: false, error: '', currency: '', lines: [], at: 0 }
const view = atom(
  { plugin: 'cloud-hub', key: 'view' } as const,
  {
    sub: { id: '', name: '' },
    groups: [],
    error: '',
    selected: '',
    costs: noCosts,
  } as View,
  { shape: 'view-1' },
)

const open = atom({ plugin: 'cloud-hub', key: 'open' } as const, [] as string[])

const PALETTE = ['#E8A33D', '#3FB8AF', '#7C9EF0', '#E4608A', '#9BCB5A', '#B58AE8']
const REST = '#6B7280'

const BODY = {
  type: 'ActualCost',
  timeframe: 'MonthToDate',
  dataset: {
    granularity: 'None',
    aggregation: { totalCost: { name: 'Cost', function: 'Sum' } },
    grouping: [
      { type: 'Dimension', name: 'ResourceId' },
      { type: 'Dimension', name: 'MeterCategory' },
      { type: 'Dimension', name: 'Meter' },
    ],
  },
}

async function az($: any, argv: string[], stdin?: string) {
  const r = await $.process.run(['az', ...argv], { timeoutMs: 60000, stdin })
  if (r.exitCode !== 0) throw new Error(r.stderr.trim().split('\n').pop() || 'az failed')
  return r.stdout as string
}

async function loadGroups($: any, subId: string) {
  try {
    const out = await az($, ['group', 'list', '--subscription', subId, '--query', '[].name', '-o', 'json'])
    const groups = (JSON.parse(out) as string[]).sort((a, b) => a.localeCompare(b))
    await update($, view, v => (v.sub.id === subId ? { ...v, groups, error: '' } : v))
  } catch (err) {
    await update($, view, v => (v.sub.id === subId ? { ...v, groups: [], error: String((err as Error).message).slice(0, 200) } : v))
  }
}

async function poll($: any) {
  try {
    const out = await az($, ['account', 'show', '--query', '{id:id,name:name}', '-o', 'json'])
    const sub = JSON.parse(out) as { id: string; name: string }
    const cur = await read($, view)
    if (cur.sub.id !== sub.id) {
      await update($, view, () => ({ sub, groups: [], error: '', selected: '', costs: noCosts }))
      void addLog($, 'azure', `subscription: ${sub.name}`)
      await loadGroups($, sub.id)
    }
  } catch (err) {
    await update($, view, v => ({ ...v, error: `az: ${String((err as Error).message).slice(0, 200)}` }))
  }
}

const cache = new Map<string, Costs>()
const TTL = 30 * 60 * 1000
let busy = false

async function loadCosts($: any, rg: string, force = false) {
  const v = await read($, view)
  const subId = v.sub.id
  const hit = cache.get(`${subId}/${rg}`)
  if (hit && !force && Date.now() - hit.at < TTL) {
    await update($, view, x => ({ ...x, selected: rg, costs: hit }))
    return
  }
  if (busy) {
    $.ui.toast('A cost query is already running')
    return
  }
  busy = true
  await update($, view, x => ({ ...x, selected: rg, costs: { ...(hit ?? noCosts), rg, loading: true, error: '' } }))
  try {
    const url = `https://management.azure.com/subscriptions/${subId}/resourceGroups/${rg}/providers/Microsoft.CostManagement/query?api-version=2023-11-01`
    let out = ''
    for (let attempt = 0; ; attempt++) {
      try {
        out = await az($, ['rest', '--method', 'post', '--url', url, '--body', '@-'], JSON.stringify(BODY))
        break
      } catch (err) {
        if (!/429|Too many requests/i.test(String((err as Error).message)) || attempt >= 3) throw err
        const wait = [10, 30, 60][attempt]!
        $.ui.toast(`Azure is throttling cost queries, retrying in ${wait}s`)
        void addLog($, 'costs', `throttled (429), retry in ${wait}s`)
        await $.clock.sleep(wait * 1000)
      }
    }
    const props = JSON.parse(out).properties
    const col = (n: string) => props.columns.findIndex((c: any) => c.name === n)
    const [iCost, iRes, iCat, iMeter, iCur] = ['Cost', 'ResourceId', 'MeterCategory', 'Meter', 'Currency'].map(col)
    const lines: Line[] = props.rows.map((r: any[]) => {
      const parts = String(r[iRes] ?? '').split('/')
      const p = parts.indexOf('providers')
      return {
        resource: parts[parts.length - 1] || '(no resource)',
        kind: p >= 0 ? [parts[p + 1], parts[p + 2], parts[p + 4]].filter(Boolean).join('/') : '',
        category: String(r[iCat] ?? ''),
        meter: String(r[iMeter] ?? ''),
        cost: Number(r[iCost] ?? 0),
      }
    })
    const currency = props.rows[0]?.[iCur] ?? ''
    const fresh: Costs = { rg, loading: false, error: '', currency, lines, at: Date.now() }
    cache.set(`${subId}/${rg}`, fresh)
    void addLog($, 'costs', `${rg}: ${money(lines.reduce((n, l) => n + l.cost, 0), currency)} · ${lines.length} meters`)
    await update($, view, x => (x.sub.id === subId && x.selected === rg ? { ...x, costs: fresh } : x))
  } catch (err) {
    void addLog($, 'costs', `${rg}: ${String((err as Error).message).slice(0, 80)}`)
    await update($, view, x =>
      x.sub.id === subId && x.selected === rg
        ? { ...x, costs: { ...(hit ?? noCosts), rg, loading: false, error: String((err as Error).message).slice(0, 300) } }
        : x,
    )
  } finally {
    busy = false
  }
}

const money = (n: number, cur: string) => `${n.toFixed(2)} ${cur}`.trim()

export async function startCosts($: any) {
  await $.command.register({ name: 'azure-costs', description: 'Show this month\'s Azure costs per resource group' })
  void poll($)
  $.clock.every(5000, () => poll($))

}

const BAR = 32
const GAUGE = 14

export async function renderCosts($: any, e: any, part: 'sub' | 'costs') {
  const { Box, Text, Button, Svg } = $.ui.resolve(e) as any
  const v = await read($, view)
  const expanded = await read($, open)
  const c = v.costs
  const total = c.lines.reduce((s, l) => s + l.cost, 0)
  const byRes = new Map<string, Line[]>()
  for (const l of c.lines) byRes.set(l.resource, [...(byRes.get(l.resource) ?? []), l])
  const groups = [...byRes.entries()]
    .map(([name, ls]) => ({ name, ls: ls.sort((a, b) => b.cost - a.cost), sum: ls.reduce((s, l) => s + l.cost, 0) }))
    .sort((a, b) => b.sum - a.sum)
  const colorOf = (i: number) => (i < PALETTE.length ? PALETTE[i]! : REST)
  const pct = (n: number) => (total > 0 ? Math.round((n / total) * 100) : 0)
  const month = new Date().toLocaleString('en', { month: 'long' })
  const day = new Date().getDate()
  const label = (t: string) => (
    <Text dimColor size="caption" weight="semibold">
      {t}
    </Text>
  )

  if (part === 'sub') {
    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="row" justifyContent="space-between" alignItems="flex-end">
          <Text weight="bold">{v.sub.name || 'No subscription'}</Text>
          <Text dimColor size="caption" mono>
            {v.sub.id.slice(0, 8)}
          </Text>
        </Box>
        {v.error !== '' && <Text color="error">{v.error}</Text>}
        {label(`RESOURCE GROUPS · ${v.groups.length}`)}
        {v.groups.length === 0 && v.error === '' && <Text dimColor>Loading…</Text>}
        <Box flexDirection="row" flexWrap="wrap" columnGap={1} rowGap={1}>
          {v.groups.map(g => (
            <Button key={`rg-${g}`} variant={g === v.selected ? 'primary' : 'secondary'} onPress={() => void loadCosts($, g)}>
              {g}
            </Button>
          ))}
        </Box>
      </Box>
    )
  }

  if (v.selected === '') {
    return <Text dimColor>Choose a resource group to see {month}'s cost per resource.</Text>
  }

  let used = 0
  const segs = groups
    .filter(g => g.sum > 0)
    .map(g => {
      const end = Math.round(((used += g.sum) / total) * BAR)
      return { g, end, color: colorOf(groups.indexOf(g)) }
    })
    .map((s, k, all) => ({ color: s.color, n: Math.max(1, s.end - (k === 0 ? 0 : all[k - 1]!.end)) }))

  return (
    <Box flexDirection="column" gap={1}>
      <Box flexDirection="row" justifyContent="space-between" alignItems="flex-start">
        <Box flexDirection="column">
          {label(`${v.selected.toUpperCase()} · ${month.toUpperCase()} 1–${day}`)}
          <Text weight="bold" size="title" tabular>
            {c.loading && c.lines.length === 0 ? '— —' : money(total, c.currency)}
          </Text>
          <Text dimColor size="caption">
            {c.loading
              ? 'Querying Azure…'
              : c.at > 0
                ? `updated ${new Date(c.at).toLocaleTimeString('en', { hour: '2-digit', minute: '2-digit' })} · ${groups.length} resources`
                : ''}
          </Text>
        </Box>
        <Button key="refresh" plain dimColor onPress={() => void loadCosts($, v.selected, true)}>
          ↻ Refresh
        </Button>
      </Box>

      {c.error !== '' && <Text color="error">{c.error}</Text>}
      {!c.loading && c.error === '' && groups.length === 0 && <Text dimColor>No cost recorded yet this month.</Text>}

      {total > 0 && (
        <Text>
          {segs.map(s => (
            <Text color={s.color}>{'█'.repeat(s.n)}</Text>
          ))}
        </Text>
      )}

      <Box flexDirection="column" gap={1}>
        {groups.map((g, i) => {
          const isOpen = expanded.includes(g.name)
          const on = total > 0 ? Math.round((g.sum / total) * GAUGE) : 0

          return (
            <Box flexDirection="column">
              <Box flexDirection="row" justifyContent="space-between" gap={2}>
                <Box flexDirection="row" alignItems="center" gap={1}>
                  <Text color={g.sum === 0 ? 'inactive' : colorOf(i)}>■</Text>
                  <Svg source={ICONS[(g.ls[0]?.kind ?? '').toLowerCase()] ?? FALLBACK} alt={g.ls[0]?.kind ?? 'resource'} width={18} height={18} />
                  <Button
                    key={`res-${g.name}`}
                    plain
                    onPress={() =>
                      void update($, open, list => (list.includes(g.name) ? list.filter(n => n !== g.name) : [...list, g.name]))
                    }
                  >
                    <Text weight="semibold" dimColor={g.sum === 0}>
                      {g.name}
                    </Text>
                  </Button>
                </Box>
                <Text weight="semibold" tabular dimColor={g.sum === 0}>
                  {money(g.sum, c.currency)}
                </Text>
              </Box>
              <Box flexDirection="row" justifyContent="space-between" gap={2} paddingLeft={2}>
                <Text size="caption" mono>
                  <Text color={colorOf(i)}>{'━'.repeat(on)}</Text>
                  <Text color="subtle">{'·'.repeat(GAUGE - on)}</Text>
                  <Text dimColor>{` ${String(pct(g.sum)).padStart(3)}%`}</Text>
                </Text>
                <Text dimColor size="caption">
                  {g.ls[0]?.kind} · {g.ls.length} {isOpen ? '▾' : '▸'}
                </Text>
              </Box>
              {isOpen &&
                g.ls.map(l => (
                  <Box flexDirection="row" justifyContent="space-between" gap={2} paddingLeft={4}>
                    <Text dimColor size="caption">
                      {l.category} · {l.meter}
                    </Text>
                    <Text dimColor size="caption" tabular>
                      {money(l.cost, c.currency)}
                    </Text>
                  </Box>
                ))}
            </Box>
          )
        })}
      </Box>
    </Box>
  )
}

export const registerCosts: Register = on => {
  on('command.run', { command: 'azure-costs' }, async $ => {
    await $.ui.open({ id: PANE, title: 'Cloud hub' })
    void poll($)

    return { text: 'Azure costs pane opened.' }
  })

}

export async function readView($: any): Promise<View> {
  return read($, view)
}
