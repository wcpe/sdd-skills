import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const readJson = (...segments) => JSON.parse(readFileSync(path.join(repoRoot, ...segments), 'utf8'))

test('portable 与 Claude / Codex / Devin / Antigravity 清单身份一致', () => {
  const root = readJson('plugin.json')
  const codex = readJson('.codex-plugin', 'plugin.json')
  const claude = readJson('.claude-plugin', 'plugin.json')
  const devin = readJson('.devin-plugin', 'plugin.json')
  const antigravity = readJson('.antigravity-plugin', 'plugin.json')

  assert.equal(root.$schema, 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json')
  for (const [label, manifest] of Object.entries({ root, codex, claude, devin, antigravity })) {
    assert.equal(manifest.name, 'sdd-skills', `${label} name 必须一致`)
    assert.equal(manifest.version, '0.16.0', `${label} version 必须一致`)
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
  assert.equal(antigravity.$schema, 'https://antigravity.google/schemas/v1/plugin.json')
  assert.ok(existsSync(path.join(repoRoot, antigravity.logo)))
  assert.ok(Array.isArray(antigravity.suggestedPrompts) && antigravity.suggestedPrompts.length <= 3)
  for (const manifest of [root, codex, claude, devin, antigravity]) {
    assert.equal(manifest.mcpServers, undefined)
    assert.equal(manifest.hooks, undefined)
    assert.equal(manifest.extensions?.['com.openai']?.hooks, undefined)
    assert.equal(manifest.extensions?.['com.openai']?.mcpServers, undefined)
  }
})

test('插件不再自动挂载服务或会话钩子', () => {
  for (const file of [
    'hooks/hooks.json', 'hooks/codex.json', 'hooks.json', 'hooks/run-hook.mjs', 'hooks/run-hook.sh',
    '.mcp.json', '.codex-mcp.json', '.codex-plugin/mcp.json', 'mcp_config.json',
    'mcp/sdd-mcp.mjs', 'scripts/sdd-mcp-launcher.mjs'
  ]) assert.ok(!existsSync(path.join(repoRoot, file)), file)
})
