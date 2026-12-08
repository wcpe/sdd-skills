import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const canonicalTemplatePath = 'skills/init-sdd-project/templates/';
const historyHeading = '## 4. 提交历史整理与合并策略（强制）';
const contributingHeading = '### 8.1 提交历史治理（摘要）';
const rulesIndexLine = '| [git-commit.md](git-commit.md) | **提交信息规范**、**逻辑提交粒度**、**主线历史整理（一律 PR + squash）**、**文档入库边界**与**PR 交付 / 破坏性操作授权** |';

function readRepo(...segments) {
  return readFileSync(path.join(repoRoot, ...segments), 'utf8');
}

function toRepoPath(absolutePath) {
  return path.relative(repoRoot, absolutePath).split(path.sep).join('/');
}

function listMarkdownFiles(root) {
  const matches = [];

  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const absolutePath = path.join(root, entry.name);
    if (entry.isDirectory()) {
      matches.push(...listMarkdownFiles(absolutePath));
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      matches.push(absolutePath);
    }
  }

  return matches;
}

function paragraphs(content) {
  return content.split(/\r?\n\s*\r?\n/).map((paragraph) => paragraph.trim()).filter(Boolean);
}

function assertParagraphWithTerms(content, terms, message) {
  const matched = paragraphs(content).some((paragraph) =>
    terms.every((term) => term.test(paragraph)),
  );
  assert.ok(matched, message);
}

function assertNoActualFooter(content, label) {
  const finalLines = content.trimEnd().split(/\r?\n/).slice(-4).join('\n');
  assert.doesNotMatch(
    finalLines,
    /^(?:Co-Authored-By|Signed-Off-By|Author|作者|Generated (?:by|with)|由 .+ 生成)\s*:/im,
    `${label} 末尾不得存在实际 AI 或作者 footer`,
  );
}

const rootReadme = readRepo('README.md');
const initSkill = readRepo('skills', 'init-sdd-project', 'SKILL.md');
const retrofitSkill = readRepo('skills', 'retrofit-to-sdd', 'SKILL.md');
const syncSkill = readRepo('skills', 'sdd-sync-governance', 'SKILL.md');
const releaseSkill = readRepo('skills', 'sdd-release-version', 'SKILL.md');
const gitCommitRule = readRepo(
  'skills',
  'init-sdd-project',
  'templates',
  'claude-rules',
  'git-commit.md',
);
const rulesReadme = readRepo(
  'skills',
  'init-sdd-project',
  'templates',
  'claude-rules',
  'README.md',
);
const contributing = readRepo(
  'skills',
  'init-sdd-project',
  'templates',
  'CONTRIBUTING.md',
);

test('init 提供唯一治理模板真源，retrofit 不维护副本', () => {
  const canonicalRoot = path.join(repoRoot, 'skills', 'init-sdd-project', 'templates');
  const duplicatedRoot = path.join(repoRoot, 'skills', 'retrofit-to-sdd', 'templates');

  assert.ok(existsSync(canonicalRoot), 'init 权威模板目录必须存在');
  assert.equal(existsSync(duplicatedRoot), false, 'retrofit 不得保留模板副本');
  assert.match(initSkill, /唯一权威模板源/);
  assert.match(retrofitSkill, /不自带模板副本/);
});

test('init、retrofit 与 sync 均引用同一权威模板源', () => {
  for (const [label, content] of [
    ['init-sdd-project', initSkill],
    ['retrofit-to-sdd', retrofitSkill],
    ['sdd-sync-governance', syncSkill],
  ]) {
    assert.match(
      content,
      new RegExp(canonicalTemplatePath.replaceAll('/', '\\/')),
      `${label} 必须引用 ${canonicalTemplatePath}`,
    );
  }
});

test('权威提交规则完整约束开发提交与公开历史治理', () => {
  assert.ok(
    gitCommitRule.split(/\r?\n/).includes(historyHeading),
    '必须提供逐字一致的提交历史整理与合并策略章节锚点',
  );
  assertParagraphWithTerms(
    gitCommitRule,
    [/(?:开发|编码)/, /(?:频繁|及时|随手)/, /(?:提交|commit)/i],
    '必须要求开发期间频繁提交',
  );
  assertParagraphWithTerms(
    gitCommitRule,
    [/fixup!/i, /squash!/i, /(?:临时|暂存|过渡)/],
    '必须把 fixup!/squash! 明确限定为临时标记',
  );
  assertParagraphWithTerms(
    gitCommitRule,
    [/合并/, /前/, /逻辑/, /(?:整理|重排|归并)/],
    '必须要求合并前按逻辑整理提交',
  );
  assertParagraphWithTerms(
    gitCommitRule,
    [/(?:main|master|主线)/i, /(?:只保留|仅保留|只留下)/, /逻辑提交/],
    '必须要求 main 只保留逻辑提交',
  );
  assertParagraphWithTerms(
    gitCommitRule,
    [/提交数量/, /不是目标/, /独立理解/, /回滚/],
    '必须声明提交数量不是目标，边界以可独立理解和回滚的意图为准',
  );
  assertParagraphWithTerms(
    gitCommitRule,
    [/(?:中等规模|一个需求)/, /实现/, /测试/, /兼容性/, /文档/, /多个逻辑提交/],
    '必须允许一个中等规模需求拆成多个逻辑提交',
  );
  assertParagraphWithTerms(
    gitCommitRule,
    [/(?:禁止|不得|不要|严禁)/, /(?:整个|完整).{0,8}版本/, /(?:一次提交|大提交)/],
    '必须禁止整版本一次提交',
  );
  assertParagraphWithTerms(
    gitCommitRule,
    [/一律走 PR/, /(?:禁止|不得)/, /直推主线/, /--base/],
    '必须要求非豁免变更一律走 PR 且显式指定 base',
  );
  assertParagraphWithTerms(
    gitCommitRule,
    [/一律 squash/, /gh pr merge <n> --squash --delete-branch/, /\(#<n>\)/, /禁止 `--merge` \/ `--rebase`/],
    '必须要求一律 squash 合并并禁用 --merge / --rebase',
  );
  assertParagraphWithTerms(
    gitCommitRule,
    [/(?:release|发布)/i, /(?:commit|提交)/i, /tag/i, /独立/],
    '必须要求 release commit 与 tag 独立创建',
  );
  assertParagraphWithTerms(
    gitCommitRule,
    [/(?:公开|已推送|已发布)/, /历史/, /(?:禁止|不得|不要|不应)/, /重写/],
    '必须禁止重写公开历史',
  );
  assertParagraphWithTerms(
    gitCommitRule,
    [/正式版本标签/, /历史/, /(?:禁止|不得|不要|不应)/, /重写/],
    '必须禁止重写已被正式版本标签引用的历史',
  );
  assertParagraphWithTerms(
    gitCommitRule,
    [/(?:force push|--force)/i, /(?:main|master)/i, /(?:禁止|不得|不要|严禁)/],
    '必须禁止 force push main/master',
  );
});

test('权威提交规则保留提交格式、语言、尾注、hooks 与验证门', () => {
  assert.match(gitCommitRule, /Conventional Commits/);
  assert.match(gitCommitRule, /简体中文/);
  assertParagraphWithTerms(
    gitCommitRule,
    [/AI/i, /(?:签名|尾注|署名)/, /(?:禁止|不得|不要|严禁)/],
    '必须禁止 AI 签名或尾注',
  );
  assertParagraphWithTerms(
    gitCommitRule,
    [/(?:hooks?|--no-verify)/i, /(?:跳过|绕过)/, /(?:禁止|不得|不要|严禁)/],
    '必须禁止跳过 hooks',
  );
  assertParagraphWithTerms(
    gitCommitRule,
    [/(?:最终提交|提交前|git commit)/i, /验证门/, /(?:通过|全绿)/],
    '必须保留最终提交验证门',
  );
});

test('CONTRIBUTING 摘要提交历史治理并链接权威规则', () => {
  assert.ok(
    contributing.split(/\r?\n/).includes(contributingHeading),
    'CONTRIBUTING 必须使用逐字一致的提交历史治理标题',
  );
  assert.match(contributing, /\]\(\.claude\/rules\/git-commit\.md\)/);
  assertParagraphWithTerms(
    contributing,
    [/提交历史/, /(?:频繁提交|逻辑提交|主线整理)/],
    'CONTRIBUTING 必须包含提交历史治理摘要',
  );
});

test('规则 README 索引覆盖提交治理的五个边界', () => {
  assert.ok(
    rulesReadme.split(/\r?\n/).includes(rulesIndexLine),
    'git-commit.md 索引行必须逐字包含五项治理边界',
  );
});

test('同步治理技能采用章节级增量合并并报告冲突', () => {
  assert.ok(syncSkill.includes(`\`${historyHeading}\``), 'sync 必须逐字检测 git-commit 完整标题锚点');
  assert.ok(syncSkill.includes(`\`${contributingHeading}\``), 'sync 必须逐字检测 CONTRIBUTING 完整标题锚点');
  assert.match(
    syncSkill,
    /“提交信息规范、逻辑提交粒度、主线历史整理、文档入库边界”/,
    'sync 必须逐字检测规则 README 的四项索引描述',
  );
  assertParagraphWithTerms(syncSkill, [/缺失/, /(?:章节|条款)/], '必须识别缺失章节');
  assertParagraphWithTerms(syncSkill, [/保留/, /项目定制/], '必须保留项目定制');
  assertParagraphWithTerms(syncSkill, [/冲突/, /(?:报告|清单|列出)/], '必须报告冲突');
  assertParagraphWithTerms(
    syncSkill,
    [/(?:禁止|不得|不要|不是|不做|红线)/, /整文件/, /覆盖/],
    '必须禁止整文件覆盖',
  );
});

test('发布技能创建独立 release 提交和附注 tag 且不改写前序提交', () => {
  assert.match(
    releaseSkill,
    /chore\(release\): 发布 X\.Y\.Z/,
    'release 提交必须使用不带 v 的版本号，版本标签单独使用 vX.Y.Z',
  );
  assert.doesNotMatch(rootReadme, /chore\(release\): 发布 vX\.Y\.Z/);
  assertParagraphWithTerms(
    releaseSkill,
    [/独立/, /chore\(release\)/i, /(?:commit|提交)/i],
    '必须创建独立 chore(release) 提交',
  );
  assertParagraphWithTerms(
    releaseSkill,
    [/(?:附注(?:式)?\s*tag|annotated tag|git tag -a)/i],
    '必须创建附注 tag',
  );
  assertParagraphWithTerms(
    releaseSkill,
    [/(?:禁止|不得|不要|不应|不再)/, /重写/, /(?:前序|此前|既有|已有)/, /逻辑提交/],
    '必须禁止改写前序逻辑提交',
  );
});

test('治理文本不再推荐 rebase / fast-forward / merge 合并或禁止 squash', () => {
  const forbidden = [
    /禁止使用 Squash and merge/,
    /rebase 后 fast-forward/,
    /--ff-only/,
    /--no-ff/,
    /(?:禁止|不得).{0,12}(?:大型|多意图).{0,12}PR.{0,8}(?:squash|压缩)/i,
    /默认禁止创建 PR/,
  ];
  for (const file of listMarkdownFiles(path.join(repoRoot, 'skills'))) {
    const content = readFileSync(file, 'utf8');
    for (const pattern of forbidden) {
      assert.doesNotMatch(content, pattern, `${toRepoPath(file)} 仍含与「一律走 PR、一律 squash」冲突的旧规则`);
    }
  }
});

test('sync 原地升级旧版 git-commit 索引行，不插入重复行', () => {
  assertParagraphWithTerms(
    syncSkill,
    [/\| \[git-commit\.md\]\(git-commit\.md\) \|/, /原地改写/, /不新增第二行/, /恰好一行/],
    'sync 必须以行首锚点原地升级旧版索引行',
  );
});

test('关键治理文本使用简体中文且不存在实际 AI 或作者 footer', () => {
  const governanceFiles = [
    ['git-commit.md', gitCommitRule],
    ['README.md', rulesReadme],
    ['CONTRIBUTING.md', contributing],
    ['sdd-sync-governance/SKILL.md', syncSkill],
    ['sdd-release-version/SKILL.md', releaseSkill],
  ];
  const governanceCorpus = governanceFiles.map(([, content]) => content).join('\n');

  assert.match(governanceCorpus, /[\u4e00-\u9fff]{20}/, '关键治理文本必须包含充分的中文正文');
  assert.doesNotMatch(
    governanceCorpus,
    /開發|歷史|邏輯|標記|驗證|規則|貢獻|發佈|發布|覆蓋|衝突|僅|應當|與/,
    '关键治理文本必须使用简体中文',
  );

  for (const [label, content] of governanceFiles) {
    assertNoActualFooter(content, label);
  }
  assertNoActualFooter(
    readRepo('tests', 'governance-templates.test.mjs'),
    'tests/governance-templates.test.mjs',
  );
});

test('sdd-skills 版本戳文件与插件清单版本一致', () => {
  const stamp = readRepo('skills', 'init-sdd-project', 'references', 'sdd-skills-version.txt').trim();
  for (const manifest of ['plugin.json', '.claude-plugin/plugin.json', '.codex-plugin/plugin.json', '.devin-plugin/plugin.json']) {
    const { version } = JSON.parse(readRepo(...manifest.split('/')));
    assert.equal(stamp, version, `${manifest} 版本必须与 references/sdd-skills-version.txt 一致`);
  }
  assert.match(syncSkill, /references\/sdd-skills-version\.txt/, 'sync 必须从版本戳文件读取当前版本');
});

test('init 与 retrofit 共用安装参考，访谈提供的许可均有模板', () => {
  const sharedRef = 'skills/init-sdd-project/references/governance-install.md';
  assert.ok(existsSync(path.join(repoRoot, sharedRef)), '共用参考必须存在');
  assert.match(initSkill, /references\/governance-install\.md/);
  assert.match(retrofitSkill, /references\/governance-install\.md/);
  assert.ok(
    existsSync(path.join(repoRoot, 'skills', 'init-sdd-project', 'templates', 'AGENTS.md')),
    '必须提供 AGENTS.md 代理入口模板',
  );
  for (const license of ['MIT', 'Apache-2.0', 'PROPRIETARY']) {
    assert.ok(
      existsSync(path.join(repoRoot, 'skills', 'init-sdd-project', 'templates', 'licenses', `${license}.txt`)),
      `缺少许可模板 ${license}.txt`,
    );
  }
});

test('hook 经 run-hook.mjs 调用，Claude / Codex / Devin 三端配置指向同一组脚本', () => {
  const claudeHooks = JSON.parse(readRepo('hooks', 'hooks.json')).hooks;
  const codexHooks = JSON.parse(readRepo('hooks', 'codex.json')).hooks;
  const devinHooks = JSON.parse(readRepo('hooks.json'));
  for (const hooks of [claudeHooks, codexHooks, devinHooks]) {
    for (const event of ['PreToolUse', 'PostToolUse', 'Stop']) {
      for (const entry of hooks[event]) {
        for (const hook of entry.hooks) {
          for (const command of [hook.command, hook.commandWindows].filter(Boolean)) {
            assert.match(command, /hooks[\\/]run-hook\.mjs/, `${event} 必须经 run-hook.mjs 启动`);
            assert.match(command, /\bnode\b/, `${event} 的 run-hook.mjs 需由 node 启动`);
          }
        }
      }
    }
  }
  assert.ok(existsSync(path.join(repoRoot, 'hooks', 'run-hook.mjs')));
});

test('斜杠命令 /sdd 与 /sdd-status 有对应技能', () => {
  for (const name of ['sdd', 'sdd-status']) {
    const skill = readRepo('skills', name, 'SKILL.md');
    assert.match(skill, new RegExp(`^---\\r?\\nname: ${name}\\r?\\n`), `${name} 技能 frontmatter name 必须一致`);
  }
});

test('模板安装到目标布局后相对链接都能解析', () => {
  const templateRoot = path.join(repoRoot, 'skills', 'init-sdd-project', 'templates');
  const installed = new Map([
    ['README.md', 'docs/_skeletons/README.md'],
    ['AGENTS.md', 'AGENTS.md'],
    ['CONTRIBUTING.md', 'CONTRIBUTING.md'],
    ['docs/adr/README.md', 'docs/adr/README.md'],
    ['docs/specs/README.md', 'docs/specs/README.md'],
    ['.claude/rules/README.md', 'claude-rules/README.md'],
  ]);
  const targets = new Set([
    ...installed.keys(),
    'ARCHITECTURE.md', 'CHANGELOG.md', 'SECURITY.md', 'LICENSE', 'VERSION',
    'docs/PRD.md', 'docs/API.md', 'docs/OPERATIONS.md', 'docs/adr', 'docs/specs',
    'docs/adr/_template.md', 'docs/specs/_template.md', '.claude/rules',
    ...readdirSync(path.join(templateRoot, 'claude-rules')).map((name) => `.claude/rules/${name}`),
  ]);
  for (const [target, source] of installed) {
    const content = readFileSync(path.join(templateRoot, source), 'utf8');
    for (const [, href] of content.matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)) {
      if (/^[a-z]+:/i.test(href) || href.includes('<')) continue;
      const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(target), href)).replace(/\/$/, '');
      assert.ok(targets.has(resolved), `${target} 的链接 ${href} 安装后指向不存在的 ${resolved}`);
    }
  }
});

test('读取根目录 ARCHITECTURE / CONTRIBUTING 的迭代技能兼容旧布局', () => {
  const skillsRoot = path.join(repoRoot, 'skills');
  for (const name of readdirSync(skillsRoot).filter((n) => n.startsWith('sdd-') && n !== 'sdd-sync-governance')) {
    const file = path.join(skillsRoot, name, 'SKILL.md');
    const content = readFileSync(file, 'utf8');
    if (!/(?<!docs\/)(ARCHITECTURE|CONTRIBUTING)\.md/.test(content)) continue;
    assert.match(
      content,
      /旧布局兼容：`ARCHITECTURE\.md` \/ `CONTRIBUTING\.md` 在仓库根找不到时，读写 `docs\/` 下的同名文件，不擅自迁移/,
      `${name} 读取根目录文档但缺少回退到 docs/ 的旧布局兼容说明`,
    );
  }
});

test('privacy-guard 以可选依赖接入：模板合法、安装映射与各节点技能都引用共用参考并写明未安装时跳过', () => {
  const tpl = JSON.parse(readFileSync(path.join(repoRoot, 'skills/init-sdd-project/templates/privacy-guard.json'), 'utf8'));
  assert.equal(tpl.fail_on, 'major');
  const ref = readFileSync(path.join(repoRoot, 'skills/init-sdd-project/references/privacy-guard.md'), 'utf8');
  assert.match(ref, /可选依赖/);
  assert.match(ref, /跳过不算失败/);
  const install = readFileSync(path.join(repoRoot, 'skills/init-sdd-project/references/governance-install.md'), 'utf8');
  assert.match(install, /`privacy-guard\.json` \| `\.privacy-guard\.json`/);
  for (const skill of ['retrofit-to-sdd', 'sdd-accept-phase', 'sdd-release-version', 'sdd-review-code']) {
    const body = readFileSync(path.join(repoRoot, 'skills', skill, 'SKILL.md'), 'utf8');
    assert.match(body, /\.\.\/init-sdd-project\/references\/privacy-guard\.md/, `${skill} 要引用共用参考`);
    assert.match(body, /没装/, `${skill} 要写明未安装时的处理`);
  }
});
