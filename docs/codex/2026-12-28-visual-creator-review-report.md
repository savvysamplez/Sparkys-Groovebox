# Review report

1. **Replacing an existing visual fails on Windows** — `code/visuals.rs:130`.
   Steps: open a saved visual, change it, choose Save (or Save as a new file using a destination name that already exists as the selected original), and replace it. The code writes a temporary file and calls `fs::rename(&part, &path)` while the destination still exists. On Windows, rename does not replace an existing file, so the save reports an error and the user's edits are not saved. Fix by using a Windows atomic replace operation (or a carefully staged backup/replace sequence) for same-path saves, preserving the old file if replacement fails.

