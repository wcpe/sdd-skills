import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const readJson = (...segments) => JSON.parse(readFileSync(path.join(repoRoot, ...segments), 'utf8'))
const readText = (...segments) => readFileSync(path.join(repoRoot, ...segments), 'utf8')

const WRITE_MATCHER = 'apply_patch|Edit|Write|MultiEdit|edit|write|str_replace_editor|replace'

test('portable 与 Claude / Codex / Devin / Antigravity 清单身份一致', () => {
  const root = readJson('plugin.json')
  const codex = readJson('.codex-plugin', 'plugin.json')
  const claude = readJson('.claude-plugin', 'plugin.json')
  const devin = readJson('.devin-plugin', 'plugin.json')
  const antigravity = readJson('.antigravity-plugin', 'plugin.json')

  assert.equal(root.$schema, 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json')
  for (const [label, manifest] of Object.entries({ root, codex, claude, devin, antigravity })) {
    assert.equal(manifest.name, 'sdd-skills', `${label} name 必须一致`)
    assert.equal(manifest.version, '0.14.0', `${label} version 必须一致`)
    assert.equal(manifest.homepage, 'https://github.com/wcpe/sdd-skills', `${label} homepage 必须一致`)
    assert.equal(manifest.repository, 'https://github.com/wcpe/sdd-skills', `${label} repository 必须一致`)
  }
  for (const [label, manifest] of Object.entries({ root, codex, claude, devin })) {
    assert.equal(manifest.license, 'MIT', `${label} license 必须一致`)
  }

  assert.equal(root.description, codex.description, '根清单 description 必须与 Codex 清单一致')
  assert.deepEqual(root.author, codex.author, '根清单 author 必须与 Codex 清单一致')
  assert.deepEqual(root.keywords, codex.keywords, '根清单 keywords 必须与 Codex 清单一致')
  assert.ok(root.keywords.length > 0)

  assert.equal(codex.skills, './skills/')
  assert.equal(codex.mcpServers, './.codex-mcp.json')
  assert.equal(codex.hooks, './hooks/codex.json')
  assert.equal(claude.hooks, undefined, 'Claude auto-loads hooks/hooks.json; declaring it again duplicates hooks')
  assert.equal(devin.mcpServers.sdd.args[0], 'scripts/sdd-mcp-launcher.mjs')
  assert.equal(devin.mcpServers.sdd.cwd, '.')
  assert.equal(antigravity.$schema, 'https://antigravity.google/schemas/v1/plugin.json')
})

test('hooks / MCP 配置引用的文件与脚本全部存在', () => {
  const requiredFiles = [
    'plugin.json',
    'hooks/hooks.json',
    'hooks/codex.json',
    'hooks.json',
    'hooks/run-hook.mjs',
    'hooks/run-hook.sh',
    'hooks/guard-commit.js',
    'hooks/guard-adr.js',
    'hooks/nudge-doc-sync.js',
    '.mcp.json',
    '.codex-mcp.json',
    '.codex-plugin/mcp.json',
    'mcp_config.json',
    'mcp/sdd-mcp.mjs',
    'scripts/sdd-mcp-launcher.mjs',
  ]
  for (const file of requiredFiles) {
    assert.ok(existsSync(path.join(repoRoot, file)), `缺少 ${file}`)
  }

  const codexMcp = readJson('.codex-mcp.json')
  assert.deepEqual(codexMcp, readJson('.codex-plugin', 'mcp.json'), '新旧 Codex MCP 配置必须等价')
  assert.deepEqual(codexMcp.mcpServers.sdd.args, ['./scripts/sdd-mcp-launcher.mjs'])
  assert.equal(codexMcp.mcpServers.sdd.cwd, '.')

  assert.deepEqual(
    readJson('.mcp.json').mcpServers.sdd.args,
    ['${CLAUDE_PLUGIN_ROOT}/scripts/sdd-mcp-launcher.mjs'],
  )
  assert.deepEqual(
    readJson('mcp_config.json').mcpServers.sdd.args,
    ['${PLUGIN_ROOT}/scripts/sdd-mcp-launcher.mjs'],
  )
})

test('Claude / Codex / Devin hooks 统一走 run-hook.mjs，写工具 matcher 一致', () => {
  const configurations = [
    {
      label: 'Claude',
      host: 'claude',
      events: readJson('hooks', 'hooks.json').hooks,
      rootPattern: /\$\{CLAUDE_PLUGIN_ROOT\}/,
    },
    {
      label: 'Codex',
      host: 'codex',
      events: readJson('hooks', 'codex.json').hooks,
      rootPattern: /\$\{PLUGIN_ROOT\}|%PLUGIN_ROOT%/,
    },
    {
      label: 'Devin',
      host: 'devin',
      events: readJson('hooks.json'),
      rootPattern: /DEVIN_PLUGIN_ROOT/,
    },
  ]
  const expectedScriptByEvent = {
    PreToolUse: 'guard-commit.js',
    PostToolUse: 'guard-adr.js',
    Stop: 'nudge-doc-sync.js',
  }

  for (const configuration of configurations) {
    assert.equal(configuration.events.PostToolUse[0].matcher, WRITE_MATCHER, `${configuration.label} 写工具 matcher`)
    for (const [event, expectedScript] of Object.entries(expectedScriptByEvent)) {
      assert.ok(Array.isArray(configuration.events[event]), `${configuration.label} 缺少 ${event}`)
      for (const entry of configuration.events[event]) {
        for (const hook of entry.hooks) {
          for (const command of [hook.command, hook.commandWindows].filter(Boolean)) {
            assert.match(command, /hooks[\\/]run-hook\.mjs/, `${configuration.label} ${event} 必须经 run-hook.mjs`)
            assert.doesNotMatch(command, /run-hook\.sh/, `${configuration.label} ${event} 不得再走 run-hook.sh`)
            assert.match(command, new RegExp(`--host ${configuration.host}\\b`), `${configuration.label} ${event} host`)
            assert.match(command, configuration.rootPattern, `${configuration.label} ${event} 插件根变量`)
            const script = command.match(/([a-z0-9-]+\.js)$/i)
            assert.ok(script, `${configuration.label} ${event} 必须引用 hook 脚本`)
            assert.equal(script[1], expectedScript, `${configuration.label} ${event} 脚本`)
            assert.ok(existsSync(path.join(repoRoot, 'hooks', script[1])), `缺少 hooks/${script[1]}`)
          }
        }
      }
    }
  }
})

test('run-hook.mjs 对缺失脚本与异常输入 fail-open', () => {
  const missing = spawnSync(
    process.execPath,
    [path.join(repoRoot, 'hooks', 'run-hook.mjs'), '--host', 'codex', 'missing-hook.js'],
    { cwd: repoRoot, input: '{}', encoding: 'utf8' },
  )
  assert.equal(missing.status, 0)
  assert.equal(missing.stdout, '')

  const malformed = spawnSync(
    process.execPath,
    [path.join(repoRoot, 'hooks', 'run-hook.mjs'), '--host', 'claude', 'guard-commit.js'],
    { cwd: repoRoot, input: '{not-json', encoding: 'utf8' },
  )
  assert.equal(malformed.status, 0)
  assert.equal(malformed.stdout, '')
})

test('MCP initialize / tools/list 与 sdd-status 技能声明一致', async (t) => {
  const child = spawn(process.execPath, [path.join(repoRoot, 'scripts', 'sdd-mcp-launcher.mjs')], {
    cwd: repoRoot,
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  const pending = new Map()
  let nextId = 1
  const lines = createInterface({ input: child.stdout })
  t.after(() => {
    lines.close()
    child.stdin.end()
    child.kill()
  })

  lines.on('line', (line) => {
    let message
    try {
      message = JSON.parse(line)
    } catch {
      return
    }
    const waiter = pending.get(message.id)
    if (!waiter) return
    pending.delete(message.id)
    if (message.error) waiter.reject(new Error(message.error.message || 'MCP error'))
    else waiter.resolve(message.result)
  })
  child.on('error', (error) => {
    for (const waiter of pending.values()) waiter.reject(error)
    pending.clear()
  })

  function request(method, params = {}) {
    const id = nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(new Error(`MCP timeout: ${method}`))
      }, 5000)
      pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer)
          resolve(value)
        },
        reject: (error) => {
          clearTimeout(timer)
          reject(error)
        },
      })
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
    })
  }

  const root = readJson('plugin.json')
  const initialized = await request('initialize', {
    protocolVersion: '2024-11-05',
    capabilities: {},
    clientInfo: { name: 'sdd-skills-tests', version: '1.0.0' },
  })
  assert.equal(initialized.protocolVersion, '2024-11-05')
  assert.equal(initialized.serverInfo.name, 'sdd')
  assert.equal(initialized.serverInfo.version, root.version)
  assert.deepEqual(initialized.capabilities.tools, {})

  const listed = await request('tools/list')
  const toolNames = listed.tools.map((tool) => tool.name)
  assert.deepEqual(toolNames, ['sdd_check_drift'])
  assert.equal(listed.tools[0].inputSchema.type, 'object')
  assert.match(listed.tools[0].description, /docs\/PRD\.md/)

  const skill = readText('skills', 'sdd-status', 'SKILL.md')
  const documentedTools = [...new Set([...skill.matchAll(/`(sdd_[a-z0-9_]+)`/g)].map((match) => match[1]))].sort()
  assert.deepEqual(documentedTools, [...toolNames].sort(), 'MCP 工具列表必须与 sdd-status 技能声明一致')
})
