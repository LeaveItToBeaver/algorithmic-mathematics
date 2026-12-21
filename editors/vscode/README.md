# AMLang for VS Code

Editor support for `.am` files. The extension is declarative: a TextMate grammar, a language configuration and a problem matcher. It runs no extension code.

## What it does

- Highlights keywords, declarations (`function`, `algorithm`, `variant … when`, `test`, `record`), contracts (`requires`, `ensures`), module headers (`module`, `part`, `import … as`, `use`, `export`), types after `:`, builtins, `sys.` host primitives and the earlier `@Name(…) :=` notation.
- Marks input the lexer rejects: unsupported string escapes, strings left open at the end of a line and numbers with a leading zero.
- Toggles `//` and nested `/* */` comments, matches and auto-closes brackets and quotes, and indents after an open bracket.
- Adds a `$amlang` problem matcher that turns compiler diagnostics (`path:line:column: message`) into entries in the Problems panel.

## Install

Open the Command Palette and run **Developer: Install Extension from Location…**, choose this folder (`editors/vscode`) and reload the window.

To produce a package instead, run `npx @vscode/vsce package` in this folder, then `code --install-extension amlang-0.1.0.vsix`. This downloads `vsce` from npm.

## Check the current file

Add a task to `.vscode/tasks.json` and run it with **Tasks: Run Build Task**:

```json
{
  "version": "2.0.0",
  "tasks": [
    {
      "label": "AMLang: check file",
      "type": "shell",
      "command": "node",
      "args": ["am.cjs", "check", "${file}"],
      "problemMatcher": "$amlang",
      "group": "build"
    }
  ]
}
```

Add `"--strict"` to `args` to check imports as well. The compiler stops at the first error, so each run reports at most one problem.

## Limits and maintenance

- Highlighting is based on patterns, not on the parser. Contextual words such as `test`, `variant`, `use` and `part` are only highlighted in declaration positions. There is no go-to-definition, hover or live checking.
- The extension claims every `.am` file, including Automake `Makefile.am` files in other projects.
- The word lists mirror `compiler/frontend/Lexer.am`, `Declarations.am`, `Modules.am`, `Types.am` and `Builtins.am`. Update `syntaxes/amlang.tmLanguage.json` when those change.
