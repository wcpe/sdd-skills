"""Run with python -B -m unittest discover -s tests."""

import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "skills/sdd-status/scripts/sdd_check.py"


class SddCheckTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix="sdd 项目 ")
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
        self.env.update(GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_NOSYSTEM="1")
        self.git("init", "-q")
        (self.root / ".claude/rules").mkdir(parents=True)
        (self.root / "docs/adr").mkdir(parents=True)
        self.prd = self.root / "docs/PRD.md"
        self.prd.write_text("# PRD\n", encoding="utf-8")

    def git(self, *args):
        return subprocess.check_output(["git", *args], cwd=self.root, env=self.env).decode().strip()

    def check(self, *args, project=None, code=0, stdin=None):
        p = subprocess.run(
            [sys.executable, "-B", "-X", "utf8", SCRIPT, "--project", project or self.root, "--json", *args],
            cwd=self.root, env=self.env, input=stdin, capture_output=True, text=True, encoding="utf-8",
        )
        self.assertEqual(p.returncode, code, p.stderr or p.stdout)
        return json.loads(p.stdout) if code != 1 else p.stderr

    def test_drift_checks_versioned_and_legacy_tags_and_last_section(self):
        self.prd.write_text(
            "| FR-01 | 方案 | P1 | 计划 |\n"
            "| FR-02 | 开发 | P1 | 开发中 |\n"
            "| FR-03 | 发布 | P1 | 已交付@v1.0.0 |\n"
            "| FR-04 | 发布 | P2 | 已交付@v2.0.0 |\n"
            "| FR-05 | 发布 | P2 | 已交付@3.0.0 |\n", encoding="utf-8-sig",
        )
        tree = self.git("write-tree")
        for tag in ("v1.0.0", "2.0.0"):
            self.git("tag", tag, tree)
        (self.root / "CHANGELOG.md").write_text("## 未发布\n\n（暂无）", encoding="utf-8")
        before = self.git("status", "--porcelain")
        result = self.check("drift", project=self.root / "docs")
        self.assertEqual(self.git("status", "--porcelain"), before)
        self.assertEqual(len(result["fr"]), 5)
        self.assertCountEqual(result["tags"], ["v1.0.0", "2.0.0"])
        self.assertEqual(len(result["warnings"]), 2)
        self.assertIn("FR-05", result["warnings"][0])
        self.assertIn("FR-02", result["warnings"][1])

    def test_missing_or_empty_prd_does_not_report_clean(self):
        self.assertTrue(self.check("drift")["warnings"])
        self.prd.unlink()
        self.assertIn("PRD.md", self.check("drift", code=1))

    def test_sync_uses_only_staged_files(self):
        (self.root / "a.py").touch()
        self.assertFalse(self.check("sync")["warnings"])
        self.git("add", "a.py")
        self.assertTrue(self.check("sync")["warnings"])
        (self.root / "ARCHITECTURE.md").touch()
        self.git("add", "ARCHITECTURE.md")
        self.assertFalse(self.check("sync")["warnings"])

    def test_nested_git_boundary(self):
        sub = self.root / "nested"
        sub.mkdir()
        (sub / ".git").touch()
        for cmd in (["commit", "-m", "bad"], ["sync"], ["adr"]):
            self.assertTrue(self.check(*cmd, project=sub)["skipped"])
        self.check("drift", project=sub, code=1)

    def test_commit_checks_subject_body_file_and_stdin(self):
        good = "fix(core): 修复判空"
        self.assertFalse(self.check("commit", "-m", good, project=self.root / "docs")["warnings"])
        for msg in ("bad", "feat: add", "fix: 第一期修复", "feat(foo): 发布MVP"):
            self.assertTrue(self.check("commit", "-m", msg, code=2)["warnings"])
        self.check("commit", "-m", good, "-m", "Generated with tools", code=2)
        self.check("commit", "-F", "-", stdin=good)
        (self.root / "message").write_text(good + "\n\nSprint 1", encoding="utf-8")
        self.check("commit", "-F", "message", code=2)

    def test_adr_distinguishes_index_and_worktree_status(self):
        rel = "docs/adr/0001-use-x.md"
        adr = self.root / rel
        adr.write_text("## 状态\n\n已接受\n", encoding="utf-8")
        self.git("add", rel)
        self.assertTrue(self.check("adr", adr)["warnings"])
        adr.write_text("## 状态\n\n已被 ADR-0002 取代\n", encoding="utf-8")
        self.assertFalse(self.check("adr", rel)["warnings"])
        self.assertTrue(self.check("adr")["warnings"])
        self.git("add", rel)
        self.assertFalse(self.check("adr")["warnings"])
        self.check("adr", "../outside", code=1)


if __name__ == "__main__":
    unittest.main()
