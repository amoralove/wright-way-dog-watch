#!/usr/bin/env python3
"""Write wanted.txt from the breed picker's issue text (env LIST)."""
import os
import re
from pathlib import Path

HEADER = """# Dogs to get phone alerts for, one per line. Every word on a line has to fit.
# Set from the app's alert page, or edit by hand. Examples:
# german shepherd
# lab puppy
# female husky
# husky sex:female health:ok shelter:border-tails
"""


def clean(text):
    lines = []
    if text.strip().lower() == "(every dog)":
        return lines
    for line in text.lower().splitlines():
        line = " ".join(re.sub(r"[^a-z0-9: -]", " ", line).split())[:120]
        if line and line not in lines:
            lines.append(line)
    return lines[:60]


if __name__ == "__main__":
    lines = clean(os.environ.get("LIST", ""))
    Path(__file__).with_name("wanted.txt").write_text(HEADER + "".join(f"{x}\n" for x in lines))
    print(f"{len(lines)} saved")
