# Basic Next for VS Code

Language support for Basic Next **0.7.8** in Visual Studio Code. The extension has the version of the language it supports.

* Dual toolchain: `bni` (reference interpreter, checker, LSP, DAP) and `bnc` (native compiler).
* Syntax highlighting for the reserved words of 0.7, including `EPRINT`, `RELEASE`, `WEAK`, `ASYNC`, `AWAIT`, `PROTECTED` and `OVERRIDE`.
* Import snippets for the `HOST` capabilities and the `BN*` libraries.

## Changes in 0.7.8

* Updated the extension icon and configuration logo to the Basic Next 0.7 emblem.
* Removed `SYSTEM` and `PARALLEL` from reserved-word highlighting and auto-uppercasing.
* Added highlighting for numeric `_` separators, scientific floating-point literals (`1.5e-6`, `2E+3`), uppercase `0X`/`0B` prefixes, and `\n`, `\t`, `\r` string escapes.

## Changes in 0.7.6

* `EPRINT` is highlighted, uppercased and formatted as a reserved word.
* Formatting no longer changes a name that begins with `end` (`endpoint` became `ENDpoint`).
* `END` has the color of the block it closes.
* A keyword's help no longer shows on a name that contains it (`my_end`) or on its lowercase spelling, which is a name.
* With `basicnext.executable` set and `basicnext.compilerExecutable` empty, the `bnc` beside that `bni` is used.
* New: the **Basic Next: Configure** form, `basicnext.modulePath`, and snippets for `HOST.Keyboard`, `HOST.Config`, `BNCompress` and `BNGraphics`.

## Known limitations

* Breakpoints need `bni` 0.7.7: an older `bni dap` starts the program at `launch` and never asks the editor for them.
* `bni lsp` 0.7.6 does not read `basicnext.modulePath`: the Problems view reports `MODULE_NOT_FOUND` for a module found only there. Run, Check and Build and Run read it.

## Install

```sh
git clone https://github.com/cquintella/basicnext-vscode.git
cd basicnext-vscode
npx @vscode/vsce package
code --install-extension basicnext-0.7.8.vsix
```

Restart VS Code completely after installing or updating the extension. The
debugger contribution is loaded when the VS Code application starts.

## Configure

| Setting | Default | Description |
| --- | --- | --- |
| `basicnext.executable` | `""` | Path to `bni` (empty: `bni` on PATH). **Basic Next: Configure** edits it; **Use programs found on this system** writes the `bni` found on `PATH`. Run, Check, the language server, and the debugger use it |
| `basicnext.compilerExecutable` | `""` | Path to `bnc` (empty: `bnc` on PATH, or beside `bni`). **Basic Next: Select bnc** writes it to user settings. Build and Run uses it |
| `basicnext.modulePath` | `[]` | Directories passed as `--module-path` to `bni run`, `bni check`, and `bnc`, earliest first. **Basic Next: Add Module Path** appends one (workspace settings when a folder is open) |
| `basicnext.autoUppercaseKeywords` | `true` | Uppercase reserved words as you type |
| `basicnext.autoUppercaseOnPaste` | `true` | Also uppercase whole-token inserts (paste/completion) |
| `basicnext.autoUppercaseExclusions` | `[]` | Uppercase spellings to skip (e.g. `["STEP"]`) |
| `basicnext.formatOnSave` | `false` | Uppercase reserved words + normalize `END   FUNCTION` → `END FUNCTION` on save |
| `basicnext.runArgs` | `[]` | Extra args after `bni run` |
| `basicnext.buildArgs` | `[]` | Extra args passed to `bnc` |
| `basicnext.checkArgs` | `[]` | Extra args after `bni check` |
| `basicnext.lspArgs` | `[]` | Extra args after `bni lsp` |
| `basicnext.keywordManualUrl` | book Appendix A | `en/21_keywords.md`, downloaded when the extension is installed or updated |
| `basicnext.checkOnSave` | `true` | When `bni lsp` is down, run `bni check` on save |
| `basicnext.checkOnType` | `false` | When `bni lsp` is down, debounced `bni check` while typing |
| `basicnext.checkDebounceMs` | `500` | Debounce for check-on-type |
| `basicnext.diagnosticsMinimumSeverity` | `warning` | `error` / `warning` / `hint` |
| `basicnext.snippets.enabled` | `true` | Documented; snippets are always contributed — disable via VS Code Snippets UI |
| `basicnext.blockColors.function` | `#C586C0` | FUNCTION / END FUNCTION |
| `basicnext.blockColors.while` | `#D7BA7D` | WHILE / END WHILE |
| `basicnext.blockColors.for` | `#CE9178` | FOR / END FOR |
| `basicnext.blockColors.repeat` | `#DCDCAA` | REPEAT / UNTIL |
| `basicnext.blockColors.conditional` | `#569CD6` | IF / ELSE / END IF |
| `basicnext.blockColors.class` | `#4EC9B0` | CLASS / END CLASS |
| `basicnext.blockColors.flow` | `#F44747` | RETURN / EXIT / CONTINUE / STOP |
| `basicnext.blockColors.await` | `#B267E6` | AWAIT / ASYNC |

Block family colors are applied on activate and when `basicnext.blockColors.*`
changes by merging TextMate rules into workspace/user
`editor.tokenColorCustomizations` (only owned `.bn` scopes are replaced).
`END` shares the same TextMate scope as its block keyword in the grammar.

Default editor settings for `[basicnext]`: tab size 4, insert spaces, detect
indentation.

## Theme

**Basic Next Grid** — dark cyan grid theme. Select it from Color Theme
(`Cmd+K Cmd+T` / `Ctrl+K Ctrl+T`).

## Snippets

Contributed for `FUNCTION`, `WHILE`, `IF`, `FOR`, `REPEAT`, `CLASS`,
`IMPORT HOST.*` capabilities, and standard `IMPORT BN*` libraries (`BNSqlite`,
`BNFfi`, `BNData`, `BNLog`, `BNJson`, `BNMath`, `BNDispatch`, `BNCrypto`, `BNWeb`,
`BNString`, `BNPallet`, `BNCompress`, `BNGraphics`).

## Use

* Open a `.bn` file. VS Code selects the `Basic Next` language mode and applies syntax highlighting and indentation rules. Folding comes from `bni lsp`.
* On installation and on each extension update, the extension downloads `en/21_keywords.md` (Appendix A, one entry per reserved word, and one entry for each two-word form such as `END FUNCTION`). Resting the pointer on a keyword shows that entry. A name that is not a keyword still uses the hover from `bni lsp`.
* **Basic Next: Configure** opens a form with the Basic Next logo. Type the `bni` path, the `bnc` path, and one module directory per line, then press **Save**. **Use programs found on this system** writes the `bni` and `bnc` found on `PATH`. The same command is on the status-bar menu.
* Status bar shows **Basic Next** plus the `bni` version (or a missing-binary hint). Click for Configure / Check / Run / Build and Run.
* The extension starts `bni lsp` (plus `basicnext.lspArgs`) for open Basic Next workspaces and forwards full-document changes. Diagnostics, definition lookup, and completion are provided by the Rust frontend. Set `basicnext.executable` when `bni` is not on `PATH`; changing it restarts the language server.
* Problems come from `bni lsp` while it is running, including edits that are not saved yet. `bni check` on save or while typing runs only when that server is not running. Both are filtered by `basicnext.diagnosticsMinimumSeverity`.
* Format Document / format-on-save (when enabled) uppercases reserved words outside strings/comments and normalizes `END` block spacing.
* Use **Basic Next: Run** from the Command Palette, the editor run menu, or `Cmd+F5` (`Ctrl+F5` on Windows/Linux) to run `bni run` (plus `runArgs`) in an integrated terminal.
* Use **Basic Next: Build and Run** or `Cmd+Shift+F5` (`Ctrl+Shift+F5`) to compile with `bnc` to a temporary native artifact and execute it.
* The Run and Debug view exposes **Run Basic Next** through `bni dap`. The editor runs `bni dap` itself, with no adapter of the extension in between; the program's `PRINT` and `INPUT` use the integrated terminal. Set `stopOnEntry` to pause before the first instruction; otherwise the program runs until a breakpoint.
* Breakpoints, pause, continue, stack/scopes/variables, and stepping are debugger operations. Stepping follows interpreter IR instructions carrying Basic Next source spans: multiple instructions may map to one source line, and loops may revisit a line. The debugger evaluates a closed, read-only set of expressions.

Block keywords use distinct TextMate scopes and default colors per block kind.
`END` shares the **same** color as its block keyword (`END FUNCTION` with
`FUNCTION`, `END WHILE` with `WHILE`, `END IF` with `IF`, and likewise for
`FOR` / `CLASS` / `STRUCT` / `INTERFACE` / constructor / destructor).

## Contributors

* Carlos Quintella
* Grok
