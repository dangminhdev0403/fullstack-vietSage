"""Check the workflow notification scripts using synthetic GitHub and Telegram responses."""

import contextlib
import io
import json
import os
import re
import textwrap
import unittest
import urllib.error
from pathlib import Path
from unittest.mock import patch


WORKFLOWS = Path(__file__).resolve().parents[1] / ".github" / "workflows"
RUN_URL = "https://github.com/example/repo/actions/runs/123"
ENV = {
    "TELEGRAM_BOT_TOKEN": "fake-telegram-token",
    "TELEGRAM_CHAT_ID": "42",
    "TELEGRAM_THREAD_ID": "101",
    "ACTIONS_TOKEN": "fake-actions-token",
    "GITHUB_API_URL": "https://api.github.com",
    "GITHUB_REPOSITORY": "example/repo",
    "GITHUB_RUN_ID": "123",
    "GITHUB_RUN_ATTEMPT": "2",
    "GITHUB_EVENT_NAME": "push",
    "REF_NAME": "master",
    "DEFAULT_BRANCH": "master",
    "REPO_NAME": "example/repo",
    "DEPLOY_BRANCH": "master",
    "COMMIT_SHA": "1234567890abcdef",
    "SHORT_SHA": "1234567",
    "DISPLAY_REF": "1234567",
    "COMMIT_MSG": "CI <sample>\nsecond line",
    "COMMIT_SUBJECT": "Deploy <sample>",
    "ACTOR": "developer",
    "SERVICES": "auto",
    "RUN_URL": RUN_URL,
    "NEEDS_JSON": json.dumps({"frontend": {"result": "failure"}}),
}


def notification_code(workflow_name, step):
    workflow = (WORKFLOWS / workflow_name).read_text(encoding="utf-8")
    section = workflow.split(f"- name: {step}\n", 1)[1]
    script = re.search(r"python3 - <<'PY'\n(.*?)\n {10}PY\n", section, re.S)[1]
    return compile(textwrap.dedent(script), step, "exec")


class Response(io.BytesIO):
    status = 200


class NotificationTest(unittest.TestCase):
    ci = notification_code("ci-gate.yml", "Send Telegram CI failure alert")
    deploy_start = notification_code("deploy-prod.yml", "Notify Telegram (Deploy started)")
    deploy_result = notification_code("deploy-prod.yml", "Notify Telegram (Deploy result)")

    def run_alert(self, code, env=None, jobs=None, github_error=False):
        requests = []
        payloads = []

        def fake_urlopen(request, *, timeout):
            requests.append(request.full_url)
            if request.full_url.startswith("https://api.github.com/"):
                self.assertEqual(request.get_header("Authorization"), "Bearer fake-actions-token")
                if github_error:
                    raise urllib.error.URLError("synthetic GitHub failure")
                return Response(json.dumps({"jobs": jobs}).encode())

            self.assertEqual(request.full_url, "https://api.telegram.org/botfake-telegram-token/sendMessage")
            payloads.append(json.loads(request.data))
            return Response(b'{"ok":true}')

        with (
            patch.dict(os.environ, ENV | (env or {}), clear=True),
            patch("urllib.request.urlopen", side_effect=fake_urlopen),
            contextlib.redirect_stdout(io.StringIO()),
        ):
            exec(code, {})

        self.assertEqual(len(payloads), 1)
        self.assertEqual(payloads[0]["message_thread_id"], 101)
        return payloads[0], requests

    def buttons(self, payload):
        return [
            button["callback_data"]
            for row in payload.get("reply_markup", {}).get("inline_keyboard", [])
            for button in row
            if "callback_data" in button
        ]

    def test_default_branch_failure_links_to_failed_step(self):
        jobs = [
            {
                "id": 456,
                "name": "Frontend <app>",
                "conclusion": "failure",
                "steps": [
                    {"name": "Checkout", "conclusion": "success", "number": 1},
                    {"name": "Install dependencies", "conclusion": "failure", "number": 3},
                ],
            }
        ]
        payload, requests = self.run_alert(self.ci, jobs=jobs)
        self.assertIn("/runs/123/attempts/2/jobs", requests[0])
        self.assertIn("Deploy chưa chạy", payload["text"])
        self.assertIn("Frontend &lt;app&gt; / Install dependencies", payload["text"])
        self.assertIn(f"{RUN_URL}/job/456#step:3:1", payload["text"])
        self.assertIn("CI &lt;sample&gt;", payload["text"])
        self.assertNotIn("second line", payload["text"])
        self.assertEqual(self.buttons(payload), ["fix_run:123:ci", "fix_run:123:ci:codex"])

    def test_pr_failure_falls_back_to_job_id_when_api_is_unavailable(self):
        payload, _ = self.run_alert(
            self.ci,
            {"GITHUB_EVENT_NAME": "pull_request", "REF_NAME": "fix/ci"},
            github_error=True,
        )
        self.assertIn("frontend", payload["text"])
        self.assertNotIn("Deploy chưa chạy", payload["text"])

    def test_deploy_start_has_no_fix_buttons(self):
        payload, _ = self.run_alert(self.deploy_start)
        self.assertIn("Bắt đầu", payload["text"])
        self.assertEqual(self.buttons(payload), [])

    def test_dirty_vps_has_a_precheck_result_with_fix_buttons(self):
        payload, _ = self.run_alert(
            self.deploy_result,
            {
                "JOB_STATUS": "failure",
                "DEPLOY_RESULT": "PRECHECK_BLOCKED",
                "FAILED_STEP": "git-clean-check",
                "ERROR_TAIL": "sensitive log",
            },
        )
        self.assertIn("chưa bắt đầu", payload["text"])
        self.assertIn("thay đổi chưa commit", payload["text"])
        self.assertNotIn("sensitive log", payload["text"])
        self.assertEqual(self.buttons(payload), ["fix_run:123:deploy", "fix_run:123:deploy:codex"])

    def test_ssh_precheck_failures_report_failed_step_with_fix_buttons(self):
        for step in ("ssh-keyscan", "ssh-connect"):
            with self.subTest(failed_step=step):
                payload, _ = self.run_alert(
                    self.deploy_result,
                    {
                        "JOB_STATUS": "failure",
                        "DEPLOY_RESULT": "FAILED_PRECHECK",
                        "FAILED_STEP": step,
                    },
                )
                self.assertIn("THẤT BẠI", payload["text"])
                self.assertIn(step, payload["text"])
                self.assertEqual(self.buttons(payload), ["fix_run:123:deploy", "fix_run:123:deploy:codex"])

    def test_success_cancellation_and_lock_have_no_fix_buttons(self):
        for status, result in (("success", "SUCCESS"), ("cancelled", ""), ("failure", "LOCKED")):
            with self.subTest(status=status, result=result):
                payload, _ = self.run_alert(self.deploy_result, {"JOB_STATUS": status, "DEPLOY_RESULT": result})
                self.assertEqual(self.buttons(payload), [])


if __name__ == "__main__":
    unittest.main()
