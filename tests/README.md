# Tests

All tests run automatically on GitHub (Actions → **Tests**) whenever code is uploaded. To run them locally:

```
python3 build.py              # after editing src/
python3 tests/run_tests.py    # everything, about 2–5 minutes
python3 tests/run_tests.py merge line   # only suites whose name contains these words
```

Requirements: Node.js, Python 3 and Playwright (`pip install playwright`, then `python -m playwright install chromium`). The browser tests use the fonts **DejaVu Sans** and **Noto Sans CJK SC** so text widths are the same on every machine; install them if they're missing.

| Folder | What it covers |
| --- | --- |
| `unit/` | Table parsing, transforms (align, transpose, merge, sort, insert rows), settings migration, exports, number and date parsing |
| `locales_check.js` | Every language has every UI string, with the same placeholders |
| `browser/` | The plugin running in a simulated Obsidian page (Reading view and Live Preview): column widths, header highlighting, styles, colors, positions, eyedropper, PDF export, merged cells, sorting, rows, wide tables beyond the readable line length, undo and cleanup |
| `browser/follow_sync_touch.py` | Colors following their rows and columns while a note is edited, settings synced from another device, touch, long tables, memory |
| `browser/layout_snapshot_baseline.json` | Recorded screen layout of adjusted tables; the layout test fails if it changes |

---

# 测试

每次上传代码，GitHub 会自动运行全部测试（Actions → **Tests**），绿勾表示全部通过。本地运行方法见上方命令。浏览器测试固定使用 DejaVu Sans 和 Noto Sans CJK SC 两种字体，保证在任何电脑上文字宽度一致。
