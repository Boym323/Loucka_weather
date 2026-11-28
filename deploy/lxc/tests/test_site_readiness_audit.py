"""Fixture-only tests for the read-only site readiness audit, no real network."""
from pathlib import Path
import json
import subprocess
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / "site-readiness-audit.sh"

class SiteReadinessAudit(unittest.TestCase):
    def run_helper(self, command, payload=""):
        return subprocess.run(
            ["bash", "-c", 'source "$1"; shift; ' + command, "bash", str(SCRIPT), payload],
            capture_output=True, text=True,
        )

    def test_sourcing_has_no_side_effects(self):
        result = self.run_helper("true")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout, "")

    def test_readiness_requires_true_boolean(self):
        for payload, expected in [
            ({"schemaVersion":"1","ready":True}, 0),
            ({"schemaVersion":"1","ready":False}, 1),
            ({"schemaVersion":"1","ready":"true"}, 1),
            ({"schemaVersion":"1"}, 1),
            ({"schemaVersion":"2","ready":True}, 1),
        ]:
            result = self.run_helper(
                'fixture="$1"; curl(){ printf "%s" "$fixture"; }; ready_json "fixture" "unused"',
                json.dumps(payload),
            )
            self.assertEqual(result.returncode, expected, result.stdout+result.stderr)
        result = self.run_helper('curl(){ return 22; }; ready_json "fixture" "unused"')
        self.assertNotEqual(result.returncode, 0)

    def test_metadata_requires_schema_branch_and_full_sha(self):
        sha = "a"*40
        for payload, expected in [
            ({"schemaVersion":"1","branch":"main","commit":sha}, True),
            ({"schemaVersion":"1","branch":"main","commit":"abcd"}, False),
            ({"schemaVersion":"1","branch":"other","commit":sha}, False),
            ({"branch":"main","commit":sha}, False),
        ]:
            result = self.run_helper('printf "%s" "$1" | deployment_commit', json.dumps(payload))
            self.assertEqual(result.returncode == 0, expected, result.stderr)
            if expected:
                self.assertEqual(result.stdout.strip(), sha)

    def test_wildcard_listener_matches_ipv4_ipv6_not_loopback(self):
        for address, expected in [
            ("0.0.0.0:3102", True), ("[::]:3102", True), ("*:3102", True),
            (":::3102", True), ("127.0.0.1:3102", False), ("[::1]:3102", False),
            ("0.0.0.0:31020", False),
        ]:
            result = self.run_helper('printf "LISTEN 0 128 %s 0.0.0.0:*\\n" "$1" | has_wildcard_listener 3102', address)
            self.assertEqual(result.returncode == 0, expected, address)

if __name__ == "__main__":
    unittest.main()
