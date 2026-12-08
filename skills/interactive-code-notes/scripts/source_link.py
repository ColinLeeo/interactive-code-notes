"""Print an Interactive Code Notes Markdown link for a verified vault file range."""

import argparse
from pathlib import Path
from urllib.parse import quote, urlencode


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("vault", type=Path, help="Vault root directory")
    parser.add_argument("source", type=Path, help="Vault-relative source path")
    parser.add_argument("line", type=int, help="First line (one-based)")
    parser.add_argument("end", type=int, nargs="?", help="Last line (inclusive)")
    args = parser.parse_args()

    vault = args.vault.absolute()
    if args.source.is_absolute() or ".." in args.source.parts:
        parser.error("Use a path relative to the vault.")
    source = vault / args.source
    try:
        if not source.resolve().is_relative_to(vault.resolve()):
            parser.error("The source resolves outside this vault.")
        if source.stat().st_size > 2 * 1024 * 1024:
            parser.error("The source exceeds the reader's 2 MiB limit.")
        lines = source.read_text(encoding="utf-8").split("\n")
    except (OSError, UnicodeError) as exc:
        parser.error(str(exc))
    end = args.line if args.end is None else args.end
    if not 1 <= args.line <= end <= len(lines):
        parser.error(f"Choose a range between lines 1 and {len(lines)}.")

    query = urlencode(
        dict(vault=vault.name, path=args.source.as_posix(), line=args.line, end=end),
        quote_via=quote,
    )
    name = source.name.replace("\\", "\\\\").replace("[", "\\[").replace("]", "\\]")
    label = f"{name} L{args.line}" if end == args.line else f"{name} L{args.line}–{end}"
    print(f"[{label}](obsidian://interactive-code-notes?{query})")


if __name__ == "__main__":
    main()
