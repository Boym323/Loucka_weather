"""Redacted regression guard for concrete internal endpoint literals in public runtime/operations source.
Does not constitute a full secret scan, DNS/identifier audit or history review.
"""
import ipaddress
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
IPV4 = re.compile(r"(?<![\w.])(?:\d{1,3}\.){3}\d{1,3}(?:/\d{1,2})?(?![\w.])")
INTERNAL = re.compile(r"""(?i)(?:['"]|https?://)[a-z0-9][a-z0-9.-]*\.(?:lan|local|internal)(?=[:/'"\s])""")
PRIVATE = tuple(ipaddress.ip_network(x) for x in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"))
NETWORKS = {str(n) for n in PRIVATE}
EXTENSIONS = {".mjs", ".js", ".ts", ".py", ".sh", ".sql", ".conf", ".service", ".timer"}

def findings(source):
    count = len(INTERNAL.findall(source))
    for match in IPV4.finditer(source):
        value = match.group()
        if value in NETWORKS:
            continue
        try:
            ip = ipaddress.ip_address(value.split("/")[0])
        except ValueError:
            continue
        if any(ip in network for network in PRIVATE):
            count += 1
    return count

def test_policy_rejects_concrete_lan_endpoints_and_allows_ranges_and_loopback():
    assert findings('host="192.168.1.1"') == 1
    assert findings('url="https://fixture.internal:3306"') == 1
    assert findings('network="192.168.0.0/16"; host="127.0.0.1"') == 0
    assert findings('host=os.environ["WEATHER_DB_HOST"]') == 0

def test_public_runtime_and_operator_sources_have_no_private_endpoint_literals():
    tracked = subprocess.check_output(["git", "ls-files", "-z"], cwd=ROOT).decode().split("\0")
    selected = [p for p in tracked if p.startswith(("api/src/", "api/scripts/", "deploy/lxc/"))
                and Path(p).suffix in EXTENSIONS and "/tests/" not in p and "/test/" not in p]
    assert selected, "No public source files checked"
    total = sum(findings((ROOT / path).read_text(encoding="utf-8")) for path in selected)
    print(f"Redacted endpoint guard: {len(selected)} source files; {total} findings")
    assert total == 0, "Internal endpoint literals require private review; no values or filenames printed"
