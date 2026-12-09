"""Summarize worker logs: one CSV row per log line, filtered by time."""
import argparse
import re
import sys
from datetime import datetime, timezone

LINE = re.compile(r"^\[(?P<ts>[^\]]+)\] (?P<level>[A-Z]+) (?P<service>[\w-]+) (?P<msg>.*)$")


def parse_ts(raw: str) -> datetime:
    return datetime.strptime(raw, "%Y-%m-%d %H:%M:%S.%f").replace(tzinfo=timezone.utc)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("log")
    ap.add_argument("--since", required=True, help="ISO time, e.g. 2026-11-30T00:00Z")
    args = ap.parse_args()
    since = datetime.strptime(args.since, "%Y-%m-%dT%H:%MZ").replace(tzinfo=timezone.utc)
    with open(args.log, encoding="utf-8") as f:
        for raw in f:
            m = LINE.match(raw.rstrip("\n"))
            if not m:
                continue
            ts = parse_ts(m["ts"])
            if ts >= since:
                print(ts.isoformat(), m["level"], m["service"], m["msg"], sep="\t")
    return 0


if __name__ == "__main__":
    sys.exit(main())
