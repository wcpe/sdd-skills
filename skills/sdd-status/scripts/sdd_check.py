#!/usr/bin/env python3
"""Read-only SDD checks, run explicitly. Requires Python 3.9+ and Git."""

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path


def project(start, *, require_rules=True):
    directory = start.resolve(strict=True)
    if not directory.is_dir():
        raise ValueError("项目路径必须是目录")
    for root in (directory, *directory.parents):
        if (root / "docs/PRD.md").is_file() and (
            not require_rules or (root / ".claude/rules").is_dir()
        ):
            return root
        # A worktree/submodule can have a .git file, not a directory.
        if (root / ".git").exists():
            break
    return None


def git(root, *args):
    return subprocess.run(
        ["git", "--no-optional-locks", *args], cwd=root, check=True,
        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, encoding="utf-8",
    ).stdout


def drift(root):
    rows = []
    for line in (root / "docs/PRD.md").read_text(encoding="utf-8-sig").splitlines():
        cells = re.split(r"(?<!\\)\|", line.strip())
        if len(cells) == 6 and re.fullmatch(r"FR-\d+", cells[1].strip()):
            key, summary, priority, status = (cell.strip() for cell in cells[1:5])
            rows.append(dict(id=key, description=summary, priority=priority, status=status))
    warnings = []
    if not rows:
        warnings.append("未识别到四列 FR 表，请核对 PRD。")
    try:
        tags = git(root, "tag", "--list").splitlines()
    except (OSError, subprocess.CalledProcessError):
        tags = None
        warnings.append("无法读取 Git 标签，未核对交付版本。")
    for row in rows:
        version = re.search(r"已交付@v?(\d+(?:\.\d+)*)", row["status"])
        if version and tags is not None:
            v = version[1]
            if v not in tags and "v" + v not in tags:
                warnings.append(f"{row['id']} 标了已交付，但标签 v{v} 和 {v} 都不存在。")
    active = [row["id"] for row in rows if "开发中" in row["status"]]
    log = root / "CHANGELOG.md"
    if active and log.is_file():
        section = re.search(
            r"^##[ \t]+\[?未发布[^\n]*(.*?)(?=^##[ \t]+|\Z)",
            log.read_text(encoding="utf-8-sig"), re.M | re.S,
        )
        if section and section[1].strip() in ("", "（暂无）", "(暂无)"):
            warnings.append(f"{'、'.join(active)} 开发中，CHANGELOG 未发布段为空。")
    return dict(fr=rows, tags=tags, warnings=warnings)


def check_message(message):
    title = next((line.strip() for line in message.splitlines() if line.strip()), "")
    if re.search(r"Co-?Authored-?By|Generated with|🤖", message, re.I):
        return "提交信息禁止 AI 署名或尾注。"
    if re.search(r"Phase\s*\d|\bP[012]\b|\bMVP\b|\bSprint\b|第[一二三四五六七八九十两]+期|本次迭代|本期",
                 message, re.I | re.ASCII):
        return "请按功能点描述改动，去掉阶段或批次词。"
    if not re.fullmatch(r"(feat|fix|refactor|docs|chore|test|build|ci|perf|style)(\([a-z0-9-]+\))?: .+", title):
        return "提交标题须符合 Conventional Commits。"
    if not re.search("[一-鿿]", title):
        return "提交标题描述须包含中文。"
    return None


def sync(root):
    files = git(root, "diff", "--cached", "--name-only", "-z", "--relative").split("\0")
    code = r"^(src|lib|app|internal|pkg|cmd|main)/|\.(kt|kts|java|go|ts|tsx|js|jsx|py|rs|rb|php|c|cc|cpp|h)$"
    docs = r"^docs/|CHANGELOG|README|^(ARCHITECTURE|CONTRIBUTING)\.md$"
    if any(re.search(code, f) for f in files) and not any(re.search(docs, f, re.I) for f in files):
        return ["暂存区有代码改动，未见文档。请核对 PRD、架构、API 和 CHANGELOG，未受影响时说明理由。"]
    return []


def adr(root, paths):
    warnings = []
    if not paths:
        names = git(root, "diff", "--cached", "--relative", "--name-only", "-z", "--diff-filter=AMRT",
                    "--", "docs/adr").split("\0")
        paths = [Path(name) for name in names if name]
        staged = True
    else:
        staged = False
    for path in paths:
        relative = (root / path).resolve().relative_to(root)
        if not re.fullmatch(r"docs/adr/\d{4}-[^/]*\.md", relative.as_posix(), re.I):
            continue
        # Inspect the index even if the working file has been edited again.
        content = git(root, "show", ":./" + relative.as_posix()) if staged else (
            root / relative).read_text(encoding="utf-8-sig")
        if re.search(r"^##[ \t]*状态\s*\n\s*已接受", content, re.M):
            warnings.append(f"{relative} 已接受。决策变化应写新 ADR 取代，状态更新或笔误订正除外。")
    return warnings


def main():
    parser = argparse.ArgumentParser(description="只读检查 SDD 项目，不安装任何钩子。")
    parser.add_argument("--project", type=Path, default=Path.cwd(), help="项目根或其子目录")
    parser.add_argument("--json", action="store_true", help="输出结构化结果")
    commands = parser.add_subparsers(dest="action", required=True)
    commands.add_parser("drift", help="检查需求、版本标签和未发布段")
    commands.add_parser("sync", help="检查暂存区的文档同步情况")
    commands.add_parser("adr", help="检查指定或已暂存的决策记录").add_argument("files", nargs="*", type=Path)
    msg = commands.add_parser("commit", help="检查候选提交信息").add_mutually_exclusive_group(required=True)
    msg.add_argument("-m", "--message", action="append", help="可重复传入标题和正文")
    msg.add_argument("-F", "--file", help="UTF-8 消息文件，- 表示标准输入")
    args = parser.parse_args()
    root = project(args.project, require_rules=args.action != "drift")
    if not root:
        if args.action == "drift":
            raise ValueError("未找到 docs/PRD.md")
        result = {"skipped": True, "warnings": ["未识别到 SDD 项目，跳过检查。"]}
    elif args.action == "drift":
        result = drift(root)
    elif args.action == "commit":
        if args.message:
            message = "\n\n".join(args.message)
        elif args.file == "-":
            message = sys.stdin.buffer.read().decode("utf-8-sig")
        else:
            message = Path(args.file).read_text(encoding="utf-8-sig")
        issue = check_message(message)
        result = {"warnings": [issue] if issue else []}
    else:
        result = {"warnings": sync(root) if args.action == "sync" else adr(root, args.files)}
    result["project"] = str(root) if root else None
    if args.json:
        print(json.dumps(result, ensure_ascii=False))
    else:
        if "fr" in result:
            print(f"SDD 漂移审计（{root}）\nFR 共 {len(result['fr'])} 条")
            for status in ("计划", "开发中", "已交付"):
                ids = [row["id"] for row in result["fr"] if status in row["status"]]
                print(f"{status} {len(ids)} 条", "、".join(ids))
            print("Git 标签", ", ".join(result["tags"] or []) or "（无）")
        print("\n".join(result["warnings"]) or "未发现明显问题。")
    if args.action == "commit" and root and result["warnings"]:
        return 2
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, subprocess.CalledProcessError) as exc:
        print(f"无法完成检查：{exc}", file=sys.stderr)
        sys.exit(1)
