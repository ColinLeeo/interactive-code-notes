---
name: interactive-code-notes
description: Write or update an Obsidian note explaining a specific function, branch, or execution path, with bidirectional source references indexed by Interactive Code Notes. Use when the user wants a code walkthrough recorded in their vault or an existing explanation linked to its implementation.
---

# Interactive Code Notes

Start with the behavior the user named. Locate the implementation in a source folder registered with Interactive Code Notes in the target vault. Inspect the actual vault copy, including the caller, branches, and tests where relevant. If the checkout and vault have different copies, take line numbers from the vault. Project roots are visible in the plugin settings or in its saved `roots` list. If a necessary file is outside the selected projects, identify the folder that needs adding before claiming the link works.

Create or update an ordinary Markdown note at the user's chosen location in the vault. Use the user's language and existing note conventions. Explain what triggers the logic, how the significant decision is made and what it changes. Place a link next to each claim that depends on a particular branch or implementation detail. Choose the smallest range that makes the claim verifiable. For a planned change, distinguish the proposed behavior from the current implementation and link only to existing code.

## Create a source reference

For a straightforward path, use a vault-relative wikilink with one-based, inclusive line numbers, for example `[[engine/Reader.java#L20-L24|page selection]]`. Replace every part of the example with values verified in the vault. Keep links in the rendered prose, outside inline code and fenced blocks.

For special characters or an exact-range check, run the bundled helper from this skill's directory. It prints one Markdown link after reading the local file. Use the resulting link verbatim in the note.

```sh
python3 scripts/source_link.py "/path/to/My Vault" "engine/Reader (v2).java" 20 24
```

When the plugin indexes the note, **Show source linked to this note** opens the referenced range. In the reader, **Show linked notes** at that range leads back to the explanation. A reference in the note is sufficient for both directions. For a source comment explicitly requested by the user, put a vault wikilink such as `[[Design/Page selection#Decision]]` inside a real comment. The reader indexes comments in supported source languages.

Plain line references follow the recorded line numbers. When a matching plugin annotation already exists and the user needs a link that follows a moved excerpt, reuse the exact link containing its `id` from the annotation note. To create a new anchored annotation through the reader, select the excerpt, choose **Add annotation**, and link the explanation with **Link note**. Leave the plugin's stored anchor, markers and block IDs intact.

Before finishing, reopen the saved Markdown and check the path and range against the current source. If the Obsidian workspace is available, follow the link from reading view and open the related notes at the destination. Report which checks you performed.
