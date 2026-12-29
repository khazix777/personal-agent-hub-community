"""A scheduled check needs a successful predecessor on the official branch. No network."""
from datetime import UTC, datetime, timedelta
import json
import sys


def permitted(runs, number, run_id, now):
    if not (8 <= (now + timedelta(hours=9)).hour < 10):
        return False
    current = next((r for r in runs if r["id"] == run_id), None)
    previous = next((r for r in runs if r["run_number"] == number - 1), None)
    if not current or not previous:
        return False
    for r in (current,previous):
        if (r["head_branch"] != "main" or r["actor"]["login"] != "khazix777" or
                r["run_attempt"] != 1 or r["workflow_id"] != current["workflow_id"]):
            return False
    started = datetime.fromisoformat(current["created_at"])
    last = datetime.fromisoformat(previous["created_at"])
    if (current["run_number"] != number or current["event"] != "schedule" or not last < started <= now
            or now - started > timedelta(hours=2) or previous["conclusion"] != "success"):
        return False
    if previous["event"] == "workflow_dispatch":
        return True  # Owner's offline approval. This event cannot read any publisher.
    return previous["event"] == "schedule" and last + timedelta(hours=20) < now


if __name__ == "__main__":
    try:
        data = json.loads(sys.stdin.buffer.read(1_048_577))
        if permitted(data["workflow_runs"],int(sys.argv[1]),int(sys.argv[2]),datetime.now(UTC)):
            sys.exit(0)
    except (TypeError, KeyError, ValueError, IndexError, OverflowError, RecursionError):
        pass
    raise SystemExit("No verified predecessor or missed window. No publisher access. Review before rearming.")
