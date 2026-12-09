import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import { registerAccounts, startAccounts } from './accounts'
import { registerCosts, startCosts } from './costs'
import { registerUsage, startUsage } from './usage'
import { registerWorkflows, startWorkflows } from './workflows'
import { registerSavvy, startSavvy } from './savvy'
import { SECTIONS, renderSection, subscriptionName } from './sections'

const collapsed = atom({ plugin: 'cloud-hub', key: 'collapsed' } as const, [] as string[])

export const register: Register = (on, options) => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'cloud-hub', description: 'Open the cloud hub: accounts and Azure costs' })
    await startAccounts($)
    await startCosts($)
    await startUsage($)
    await startWorkflows($)
    await startSavvy($, options)

    return next(e)
  })
  on('command.run', { command: 'cloud-hub' }, async $ => {
    await $.ui.open({ id: 'cloud-hub', title: 'Cloud hub' })

    return { text: 'Cloud hub opened.' }
  })
  on('ui.render', { component: 'Pane', requestId: 'cloud-hub' }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e) as any
    const shut = await read($, collapsed)
    const subName = await subscriptionName($)
    const toggle = (id: string) =>
      void update($, collapsed, list => (list.includes(id) ? list.filter(x => x !== id) : [...list, id]))

    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="column" alignItems="center">
          <Text weight="bold">
            CLOUD HUB <Text dimColor>· {subName || 'no subscription'}</Text>
          </Text>
          <Box flexDirection="row" columnGap={2}>
            {SECTIONS.map(s => (
              <Text>
                <Text color={s.color}>■</Text>
                <Text dimColor> {s.title.split(' ')[0]!.toLowerCase()}</Text>
              </Text>
            ))}
          </Box>
        </Box>
        {await Promise.all(
          SECTIONS.map(async s => {
            const isShut = shut.includes(s.id)
            const { status, body } = await renderSection(s.id, $, e)

            return (
              <Box flexDirection="column" borderStyle="round" borderColor={s.color} borderDimColor={isShut} paddingX={1} gap={1}>
                <Box flexDirection="row" justifyContent="space-between" gap={2}>
                  <Button key={`section-${s.id}`} plain onPress={() => toggle(s.id)}>
                    <Text color={s.color} weight="bold">
                      {isShut ? '▸' : '▾'} {s.title.toUpperCase()}
                    </Text>
                  </Button>
                  <Text dimColor>{status}</Text>
                </Box>
                {!isShut && body}
              </Box>
            )
          }),
        )}
      </Box>
    )
  })
  registerAccounts(on, options)
  registerCosts(on, options)
  registerUsage(on, options)
  registerWorkflows(on, options)
  registerSavvy(on, options)
}
