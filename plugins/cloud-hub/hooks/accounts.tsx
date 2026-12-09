import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Account, Accounts } from '../types'
import { addLog } from './log'
import { chatApproval } from './workflows'

const PANE = 'cloud-hub'
const none: Account = { ok: false, line1: 'Not signed in', line2: '', current: '', options: [] }
const accounts = atom(
  { plugin: 'cloud-hub', key: 'accounts' } as const,
  { github: none, azure: none, at: 0 } as Accounts,
  { shape: 'accounts-2' },
)

const gate = atom({ plugin: 'cloud-hub', key: 'gate' } as const, true)

const GITHUB = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="5" fill="#fff"/><g transform="translate(2.4 2.4) scale(.8)"><path fill="#181717" d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"/></g></svg>`
const AZURE = `<svg viewBox="0 0 96 96" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="e399c19f-b68f-429d-b176-18c2117ff73c" x1="-1032.172" x2="-1059.213" y1="145.312" y2="65.426" gradientTransform="matrix(1 0 0 -1 1075 158)" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#114a8b"/><stop offset="1" stop-color="#0669bc"/></linearGradient><linearGradient id="ac2a6fc2-ca48-4327-9a3c-d4dcc3256e15" x1="-1023.725" x2="-1029.98" y1="108.083" y2="105.968" gradientTransform="matrix(1 0 0 -1 1075 158)" gradientUnits="userSpaceOnUse"><stop offset="0" stop-opacity=".3"/><stop offset=".071" stop-opacity=".2"/><stop offset=".321" stop-opacity=".1"/><stop offset=".623" stop-opacity=".05"/><stop offset="1" stop-opacity="0"/></linearGradient><linearGradient id="a7fee970-a784-4bb1-af8d-63d18e5f7db9" x1="-1027.165" x2="-997.482" y1="147.642" y2="68.561" gradientTransform="matrix(1 0 0 -1 1075 158)" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#3ccbf4"/><stop offset="1" stop-color="#2892df"/></linearGradient></defs><path fill="url(#e399c19f-b68f-429d-b176-18c2117ff73c)" d="M33.338 6.544h26.038l-27.03 80.087a4.152 4.152 0 0 1-3.933 2.824H8.149a4.145 4.145 0 0 1-3.928-5.47L29.404 9.368a4.152 4.152 0 0 1 3.934-2.825z"/><path fill="#0078d4" d="M71.175 60.261h-41.29a1.911 1.911 0 0 0-1.305 3.309l26.532 24.764a4.171 4.171 0 0 0 2.846 1.121h23.38z"/><path fill="url(#ac2a6fc2-ca48-4327-9a3c-d4dcc3256e15)" d="M33.338 6.544a4.118 4.118 0 0 0-3.943 2.879L4.252 83.917a4.14 4.14 0 0 0 3.908 5.538h20.787a4.443 4.443 0 0 0 3.41-2.9l5.014-14.777 17.91 16.705a4.237 4.237 0 0 0 2.666.972H81.24L71.024 60.261l-29.781.007L59.47 6.544z"/><path fill="url(#a7fee970-a784-4bb1-af8d-63d18e5f7db9)" d="M66.595 9.364a4.145 4.145 0 0 0-3.928-2.82H33.648a4.146 4.146 0 0 1 3.928 2.82l25.184 74.62a4.146 4.146 0 0 1-3.928 5.472h29.02a4.146 4.146 0 0 0 3.927-5.472z"/></svg>`

async function load($: any): Promise<Accounts> {
  let github = none
  let azure = none
  try {
    const r = await $.process.run(['gh', 'auth', 'status', '--json', 'hosts'], { timeoutMs: 15000 })
    const list = Object.values(JSON.parse(r.stdout).hosts ?? {}).flat() as any[]
    const gh = list.filter(x => x.host === 'github.com')
    const act = gh.find(x => x.active) ?? gh[0]
    if (act)
      github = {
        ok: true,
        line1: act.login,
        line2: 'github.com',
        current: act.login,
        options: gh.map(x => ({ value: x.login, label: x.login })),
      }
  } catch {
    github = { ...none, line1: 'gh not available' }
  }
  try {
    const r = await $.process.run(
      ['az', 'account', 'list', '--query', '[].{id:id,name:name,def:isDefault,u:user.name}', '-o', 'json'],
      { timeoutMs: 30000 },
    )
    const subs = JSON.parse(r.stdout) as any[]
    const cur = subs.find(x => x.def)
    if (cur)
      azure = {
        ok: true,
        line1: cur.u,
        line2: cur.name,
        current: cur.id,
        options: subs.map(x => ({ value: x.id, label: x.name })),
      }
  } catch {
    azure = { ...none, line1: 'az not available' }
  }
  return { github, azure, at: Date.now() }
}

async function change($: any, who: 'github' | 'azure', value: string) {
  const argv =
    who === 'github'
      ? ['gh', 'auth', 'switch', '--hostname', 'github.com', '--user', value]
      : ['az', 'account', 'set', '--subscription', value]
  const r = await $.process.run(argv, { timeoutMs: 30000 })
  $.ui.toast(r.exitCode === 0 ? `${who === 'github' ? 'GitHub' : 'Azure'} switched` : `Switch failed: ${r.stderr.trim().slice(0, 200)}`)
  void addLog($, 'accounts', r.exitCode === 0 ? `${who} switched to ${value}` : `${who} switch failed`)
  await refresh($)
}

async function signIn($: any, who: 'github' | 'azure') {
  const name = who === 'github' ? 'GitHub' : 'Azure'
  const argv =
    who === 'github'
      ? ['gh', 'auth', 'login', '--hostname', 'github.com', '--git-protocol', 'https', '--web', '--skip-ssh-key']
      : ['az', 'login']
  void addLog($, 'accounts', `${name} sign-in started`)
  $.ui.toast(`${name} sign-in started: finish it in the browser window that opens`)
  let seen = false
  try {
    for await (const piece of $.process.spawn({ argv, input: '\n' })) {
      const text = (piece as any).text as string | undefined
      const code = text?.match(/\b([A-Z0-9]{4}-[A-Z0-9]{4})\b/)
      if (code && !seen) {
        seen = true
        $.ui.toast(`${name} one-time code: ${code[1]} (enter it at github.com/login/device)`)
      }
    }
  } catch (err) {
    $.ui.toast(`${name} sign-in failed: ${String((err as Error).message).slice(0, 150)}`)
  }
  await refresh($)
}

async function refresh($: any) {
  const next = await load($)
  await update($, accounts, () => next)
  $.ui.status(
    `GitHub ${next.github.ok ? next.github.line1 : '–'} · Azure ${next.azure.ok ? next.azure.line1 : '–'}`,
  )
}

export async function startAccounts($: any) {
  await $.command.register({
    name: 'accounts',
    description: 'Refresh and show the GitHub and Azure accounts you are signed in with',
  })
  await $.command.register({
    name: 'accounts-gate',
    description: 'Turn the per-prompt GitHub/Azure account check on or off',
  })
  void $.ui.open({ id: PANE, title: 'Cloud hub' })
  void refresh($)

}

export async function renderAccounts($: any, e: any) {
  const { Box, Text, Svg, Button, Select } = $.ui.resolve(e) as any
  const a = await read($, accounts)
  const row = (svg: string, alt: string, who: 'github' | 'azure', acc: Account) => (
    <Box flexDirection="row" gap={1}>
      <Svg source={svg} alt={alt} width={22} height={22} />
      <Box flexDirection="column">
        <Text bold={acc.ok}>{acc.line1}</Text>
        {acc.line2 !== '' && <Text dimColor>{acc.line2}</Text>}
        {acc.options.length > 1 && (
          <Select
            key={`pick-${who}`}
            label="Switch:"
            options={acc.options}
            value={acc.current}
            onSelect={(v: string) => void change($, who, v)}
          />
        )}
      </Box>
    </Box>
  )

  return (
    <Box flexDirection="column" paddingLeft={2} gap={1}>
      {row(GITHUB, 'GitHub', 'github', a.github)}
      {row(AZURE, 'Azure', 'azure', a.azure)}
      <Box flexDirection="row" flexWrap="wrap" columnGap={1}>
        <Button key="add-github" variant="secondary" onPress={() => void signIn($, 'github')}>
          + GitHub
        </Button>
        <Button key="add-azure" variant="secondary" onPress={() => void signIn($, 'azure')}>
          + Azure
        </Button>
        <Button key="refresh" plain dimColor onPress={() => refresh($)}>
          ↻ Refresh
        </Button>
      </Box>
    </Box>
  )
}

export const registerAccounts: Register = on => {
  on('command.run', { command: 'accounts-gate' }, async $ => {
    const isOn = await update($, gate, v => !v)
    return { text: `Per-prompt account check is ${isOn ? 'on' : 'off'}.` }
  })

  on('prompt.submit', async ($, e, next) => {
    // A prompt a plugin sends (the workflow's steps) is not asked about; a typed approval of a workflow gate rides with its next step.
    if (e.origin?.kind === 'plugin') return next(e)
    const send = async () => {
      const ctx = await chatApproval($, e.text)

      return next(ctx ? { ...e, context: [...(e.context ?? []), ctx] } : e)
    }
    if (!(await read($, gate))) return send()
    await refresh($)
    const a = await read($, accounts)
    const answer = await $.ui.ask(
      `Send this prompt as GitHub ${a.github.ok ? a.github.line1 : 'NOT signed in'} and Azure ${a.azure.ok ? `${a.azure.line1} (${a.azure.line2})` : 'NOT signed in'}?`,
      { options: ['Accept', 'Change'], header: 'Accounts' },
    ).catch(() => 'Change')
    if (answer === 'Accept') return send()
    void $.ui.open({ id: PANE, title: 'Cloud hub' })
    return { drop: 'Not sent. Change the account in the Cloud accounts pane, then send the prompt again.' }
  })

  on('ui.render', { component: 'AskUserQuestion' }, async ($, e, next) => {
    const q = e.props.questions[0] as { header?: string } | undefined
    if (q?.header !== 'Accounts') return next(e)
    const { Box, Text, Svg } = $.ui.resolve(e) as any
    const a = await read($, accounts)
    const row = (svg: string, alt: string, acc: Account) => (
      <Box flexDirection="row" gap={1}>
        <Svg source={svg} alt={alt} width={20} height={20} />
        <Text bold>{acc.line1}</Text>
        {acc.line2 !== '' && <Text dimColor>{acc.line2}</Text>}
      </Box>
    )
    return (
      <Box flexDirection="column">
        {row(GITHUB, 'GitHub', a.github)}
        {row(AZURE, 'Azure', a.azure)}
        {await next(e)}
      </Box>
    )
  })

  on('command.run', { command: 'accounts' }, async $ => {
    await refresh($)
    await $.ui.open({ id: PANE, title: 'Cloud hub' })

    return { text: 'Accounts refreshed.' }
  })

}

export async function readAccounts($: any): Promise<Accounts> {
  return read($, accounts)
}
