"""Offline regression: inventory all committed workflows, validate action pins and least privilege."""
from pathlib import Path
import re
import yaml

ROOT = Path(__file__).resolve().parents[1]
SHA = re.compile(r"[0-9a-f]{40}\Z")

def _read_only(value):
    return value == "read-all" or (isinstance(value, dict) and all(v in ("read", "none") for v in value.values()))

def _check_action(reference, context):
    assert isinstance(reference, str), context
    if reference.startswith("./"):
        return
    if reference.startswith("docker://"):
        assert re.search(r"@sha256:[0-9a-f]{64}$", reference), f"{context}: unpinned container action"
        return
    assert "@" in reference and SHA.fullmatch(reference.rsplit("@", 1)[1]), f"{context}: action must use an exact commit SHA"

def test_workflows_have_pinned_actions_and_read_only_permissions():
    directory = ROOT / ".github" / "workflows"
    files = sorted([*directory.glob("*.yml"), *directory.glob("*.yaml")])
    assert files, "No workflows found"
    count = 0
    errors = []
    def check(reference, context):
        try:
            _check_action(reference, context)
        except AssertionError as error:
            errors.append(str(error))
    for path in files:
        workflow = yaml.safe_load(path.read_text(encoding="utf-8"))
        assert isinstance(workflow, dict) and workflow.get("jobs"), path.name
        inherited = workflow.get("permissions")
        if inherited is not None:
            assert _read_only(inherited), f"{path.name}: workflow permissions"
        for name, job in workflow["jobs"].items():
            context = f"{path.name}/{name}"
            assert _read_only(job.get("permissions", inherited)), f"{context}: explicit read-only permissions required"
            if "uses" in job:
                check(job["uses"], context)
                count += 1
            for index, step in enumerate(job.get("steps", [])):
                if "uses" in step:
                    check(step["uses"], f"{context}/step-{index+1}")
                    count += 1
    print(f"CI supply-chain inventory: {len(files)} workflows, {count} action references; explicit read-only permissions")
    assert count > 0
    assert not errors, "\n".join(errors)
