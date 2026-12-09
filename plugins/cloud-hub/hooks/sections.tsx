import { readAccounts, renderAccounts } from './accounts'
import { readView, renderCosts } from './costs'
import { readLog } from './log'
import { agentsStatus, renderAgents } from './savvy'
import { renderUsage, usageStatus } from './usage'
import { renderWorkflows, workflowsStatus } from './workflows'

// To add a section: add { id, title, color } to SECTIONS, and a case to renderSection returning { status, body }.
// It gets a bordered card with a collapsible header automatically.
export const SECTIONS = [
  { id: 'workflows', title: 'Workflows', color: 'warning' },
  { id: 'agents', title: 'Agents', color: 'permission' },
  { id: 'claude', title: 'Claude usage', color: 'suggestion' },
  { id: 'accounts', title: 'Accounts', color: 'claude' },
  { id: 'subscription', title: 'Subscription', color: 'merged' },
  { id: 'costs', title: 'Costs this month', color: 'success' },
  { id: 'log', title: 'Activity', color: 'subtle' },
]

const money = (n: number, cur: string) => `${n.toFixed(2)} ${cur}`.trim()

export async function renderSection(id: string, $: any, e: any): Promise<{ status: string; body: any }> {
  const { Box, Text } = $.ui.resolve(e) as any
  switch (id) {
    case 'workflows':
      return { status: await workflowsStatus($), body: await renderWorkflows($, e) }
    case 'agents':
      return { status: await agentsStatus($), body: await renderAgents($, e) }
    case 'claude':
      return { status: await usageStatus($), body: await renderUsage($, e) }
    case 'accounts': {
      const a = await readAccounts($)
      const n = [a.github, a.azure].filter(x => x.ok).length

      return { status: `${n} of 2 signed in`, body: await renderAccounts($, e) }
    }
    case 'subscription': {
      const v = await readView($)

      return { status: `${v.groups.length} groups`, body: await renderCosts($, e, 'sub') }
    }
    case 'costs': {
      const v = await readView($)
      const total = v.costs.lines.reduce((s, l) => s + l.cost, 0)

      return {
        status: v.selected === '' ? 'pick a group' : v.costs.loading ? 'loading…' : money(total, v.costs.currency),
        body: await renderCosts($, e, 'costs'),
      }
    }
    case 'log': {
      const list = await readLog($)
      const hue = (who: string) => (who === 'accounts' ? 'claude' : who === 'costs' ? 'success' : who === 'claude' ? 'suggestion' : 'merged')

      return {
        status: `${list.length} events`,
        body: (
          <Box flexDirection="column">
            {list.length === 0 && <Text dimColor>nothing yet</Text>}
            {list
              .slice(-8)
              .reverse()
              .map(l => (
                <Box flexDirection="row" gap={2}>
                  <Text dimColor size="caption" mono>
                    {new Date(l.at).toLocaleTimeString('en-GB')}
                  </Text>
                  <Text color={hue(l.who)} weight="bold" size="caption" mono>
                    {l.who.padEnd(8)}
                  </Text>
                  <Text size="caption">{l.text}</Text>
                </Box>
              ))}
          </Box>
        ),
      }
    }
    default:
      return { status: '', body: null }
  }
}

export async function subscriptionName($: any): Promise<string> {
  return (await readView($)).sub.name
}
