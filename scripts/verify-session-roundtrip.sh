#!/usr/bin/env bash
set -euo pipefail
repo_root="$(cd "$(dirname "$0")/.." && pwd)"
test_root="$repo_root/.test-results/public-dsh-smoke"
sandbox="$(mktemp -d "$test_root/roundtrip.XXXXXX")"
dsh="$test_root/host/node_modules/@deepseek-ai/dsh/lib/bin.js"
export DSH_HOME="$test_root/home"
unset DEEPSEEK_API_KEY DEEPSEEK_BASE_URL

# This is a temporary profile overlay. No remote provider participates.
python3 - "$repo_root" "$sandbox" <<'PY'
import json
import sys
from pathlib import Path

root, sandbox = map(Path, sys.argv[1:])
patch = [
    {"id": name, "disabled": True}
    for name in ("llm-deepseek", "llm-deepseek-account", "session-title-llm")
]
patch += [
    {"id": "agent-default-model", "config": {"provider": "tui-test", "model": "local-fixture"}},
    {"insert": [{"id": "tui-test", "name": str(root / "scripts/fixtures/offline-model.mjs")}]},
]
(sandbox / "offline.yml").write_text(json.dumps(patch), encoding="utf-8")
PY

for scenario in record resume; do
  python3 "$repo_root/scripts/drive-interactive-pty.py" \
    --capture "$sandbox/$scenario.typescript" --cwd "$sandbox" --scenario "$scenario" \
    --env TERM=xterm-256color --timeout 40 \
    -- "$(command -v node)" "$dsh" --profile tui-public-smoke --patch "$sandbox/offline.yml"
done

python3 - "$sandbox" <<'PY'
from pathlib import Path
import sys

root = Path(sys.argv[1])
before = (root / "record.md").read_text(encoding="utf-8")
after = (root / "restored.md").read_text(encoding="utf-8")
branch = (root / "branch.md").read_text(encoding="utf-8")
if branch.splitlines()[0] == before.splitlines()[0] or branch.splitlines()[1:] != before.splitlines()[1:]:
    raise SystemExit("the fork must have its own id and inherit the complete turn")
if before != after:
    raise SystemExit("the exported transcript changed after restarting the host")
for marker in ("amber-713", "offline-answer-713"):
    if before.count(marker) != 1:
        raise SystemExit("expected one exported occurrence of " + marker)
print("Verified offline model streaming, cross-process recovery, matching Markdown exports, and fork inheritance.")
PY
