// Author: Carlos Quintella
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

const vscode = require("vscode");
const cp = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const https = require("https");
const os = require("os");
const path = require("path");
const { configurationDocument, firstPath, moduleLines } = require("./configuration");

const EXTENSION_VERSION = require("./package.json").version;
const KEYWORD_MANUAL_FILE = "en/21_keywords.md";
const KEYWORD_MANUAL_URL = "https://raw.githubusercontent.com/cquintella/basicnext-book/main/en/21_keywords.md";
const KEYWORD_MANUAL_MARKER = "### END FUNCTION";
const KEYWORD_MANUAL_MAX_BYTES = 1048576;
const KEYWORD_MANUAL_TIMEOUT_MS = 15000;
const KEYWORD_MANUAL_REDIRECT_LIMIT = 3;
const KEYWORD_MANUAL_VERSION_KEY = "keywordManualVersion";

function shellQuote(value) {
  return process.platform === "win32"
    ? `"${String(value).replace(/"/g, '""')}"`
    : `'${String(value).replace(/'/g, "'\\''")}'`;
}

function cfg() {
  return vscode.workspace.getConfiguration("basicnext");
}

function keywordManualUrl() {
  const configured = cfg().get("keywordManualUrl", "");
  return configured || KEYWORD_MANUAL_URL;
}

function parseKeywordManual(markdown) {
  const entries = new Map();
  let heading = "";
  let body = [];
  const flush = () => {
    const text = body.join("\n").trim();
    if (heading && text) entries.set(heading.toUpperCase(), `### ${heading}\n\n${text}`);
    heading = "";
    body = [];
  };
  for (const line of String(markdown).split(/\r?\n/)) {
    const match = /^### (.+)$/.exec(line);
    if (match) {
      flush();
      heading = match[1].trim();
      continue;
    }
    if (heading && (/^#{1,2} /.test(line) || line.trim() === "---")) {
      flush();
      continue;
    }
    if (heading) body.push(line);
  }
  flush();
  return entries;
}

function wordAt(text, offset) {
  const isWord = (character) => /[A-Za-z0-9_]/.test(character);
  let index = offset;
  if (index > 0 && index <= text.length && !isWord(text[index] || "") && isWord(text[index - 1])) index -= 1;
  if (index < 0 || index >= text.length || !isWord(text[index])) return null;
  let start = index;
  while (start > 0 && isWord(text[start - 1])) start -= 1;
  let end = index + 1;
  while (end < text.length && isWord(text[end])) end += 1;
  return { start, end, text: text.slice(start, end) };
}

function wordFrom(text, index) {
  while (index < text.length && /\s/.test(text[index])) index += 1;
  if (index >= text.length) return null;
  return wordAt(text, index);
}

function wordBefore(text, index) {
  while (index > 0 && /\s/.test(text[index - 1])) index -= 1;
  if (index === 0) return null;
  return wordAt(text, index - 1);
}

function keywordPhraseAt(text, offset, entries) {
  const word = wordAt(text, offset);
  if (!word || !entries || entries.size === 0) return null;
  const next = wordFrom(text, word.end);
  const previous = wordBefore(text, word.start);
  const ahead = next ? entries.get(`${word.text} ${next.text}`) : null;
  if (ahead) return ahead;
  const behind = previous ? entries.get(`${previous.text} ${word.text}`) : null;
  if (behind) return behind;
  return entries.get(word.text) || null;
}

let keywordEntries = new Map();
let keywordManualReady = Promise.resolve();

function rememberKeywordManual(filePath) {
  if (!filePath || !fs.existsSync(filePath)) {
    keywordEntries = new Map();
    return;
  }
  keywordEntries = parseKeywordManual(fs.readFileSync(filePath, "utf8"));
}

function downloadKeywordManual(url, destination, get, redirectsLeft) {
  const remaining = redirectsLeft === undefined ? KEYWORD_MANUAL_REDIRECT_LIMIT : redirectsLeft;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    let target;
    try {
      target = url instanceof URL ? url : new URL(url);
    } catch (_) {
      finish(null);
      return;
    }
    if (target.protocol !== "https:") {
      finish(null);
      return;
    }
    let request;
    try {
      request = get(target, { timeout: KEYWORD_MANUAL_TIMEOUT_MS }, (response) => {
        const status = response.statusCode || 0;
        const location = response.headers && response.headers.location;
        if (status >= 300 && status < 400 && location && remaining > 0) {
          if (typeof response.resume === "function") response.resume();
          let next;
          try {
            next = new URL(location, target);
          } catch (_) {
            finish(null);
            return;
          }
          if (next.protocol !== "https:") {
            finish(null);
            return;
          }
          downloadKeywordManual(next, destination, get, remaining - 1).then(finish);
          return;
        }
        if (status !== 200) {
          if (typeof response.resume === "function") response.resume();
          finish(null);
          return;
        }
        const chunks = [];
        let size = 0;
        let tooBig = false;
        response.on("data", (chunk) => {
          size += chunk.length;
          if (size > KEYWORD_MANUAL_MAX_BYTES) {
            tooBig = true;
            response.destroy();
            return;
          }
          chunks.push(chunk);
        });
        response.on("end", () => {
          if (tooBig) {
            finish(null);
            return;
          }
          const body = Buffer.concat(chunks);
          if (!body.includes(KEYWORD_MANUAL_MARKER)) {
            finish(null);
            return;
          }
          fs.mkdirSync(path.dirname(destination), { recursive: true });
          const temporary = `${destination}.download`;
          fs.writeFileSync(temporary, body);
          fs.renameSync(temporary, destination);
          finish(destination);
        });
        response.on("error", () => finish(null));
      });
    } catch (_) {
      finish(null);
      return;
    }
    if (!request || typeof request.on !== "function") {
      finish(null);
      return;
    }
    request.on("error", () => finish(null));
    request.on("timeout", () => {
      if (typeof request.destroy === "function") request.destroy();
      finish(null);
    });
  });
}

function installKeywordManual(context, options = {}) {
  const storage = context && context.globalStorageUri && context.globalStorageUri.fsPath;
  if (!storage) return Promise.resolve(null);
  const destination = path.join(storage, KEYWORD_MANUAL_FILE);
  const version = options.version || EXTENSION_VERSION;
  const stored = context.globalState && typeof context.globalState.get === "function"
    ? context.globalState.get(KEYWORD_MANUAL_VERSION_KEY)
    : undefined;
  if (stored === version && fs.existsSync(destination)) return Promise.resolve(destination);
  const url = options.url || keywordManualUrl();
  const get = options.get || https.get.bind(https);
  return downloadKeywordManual(url, destination, get).then((saved) => {
    if (!saved) return null;
    if (context.globalState && typeof context.globalState.update === "function") {
      return Promise.resolve(context.globalState.update(KEYWORD_MANUAL_VERSION_KEY, version)).then(() => saved);
    }
    return saved;
  });
}

function offsetInText(text, position) {
  const lines = text.split("\n");
  const line = Math.min(position.line || 0, lines.length);
  let offset = 0;
  for (let index = 0; index < line; index += 1) offset += lines[index].length + 1;
  return offset + (position.character || 0);
}

function keywordHover(document, position) {
  const text = document.getText();
  const offset = typeof document.offsetAt === "function"
    ? document.offsetAt(position)
    : offsetInText(text, position);
  const entry = keywordPhraseAt(text, offset, keywordEntries);
  if (!entry) return null;
  return new vscode.Hover(new vscode.MarkdownString(entry));
}

// Basic Next ships two executables: `bni` (interpreter, check, lsp, dap)
// and `bnc` (native compiler). The combined `bn` executable is gone.
// An explicit `basicnext.executable` wins; otherwise resolve `bni` on PATH.
let resolvedExecutable = null;
function defaultExecutable() {
  if (resolvedExecutable) return resolvedExecutable;
  try {
    const probe = cp.spawnSync("bni", ["--version"], { timeout: 4000 });
    if (probe.status === 0) return (resolvedExecutable = "bni");
  } catch (_) { /* bni is still the command the terminal will run */ }
  return (resolvedExecutable = "bni");
}
function configuredText(key) {
  const value = cfg().get(key, "");
  return typeof value === "string" ? value.trim() : "";
}

function stringList(key) {
  const value = cfg().get(key, []);
  if (!Array.isArray(value)) return [];
  return value.filter((item) => typeof item === "string" && item.trim() !== "");
}

function modulePathArgs() {
  const args = [];
  for (const directory of stringList("modulePath")) args.push("--module-path", directory);
  return args;
}

function executablePath() {
  return configuredText("executable") || defaultExecutable();
}

let resolvedCompiler = null;
function defaultCompilerExecutable() {
  if (resolvedCompiler) return resolvedCompiler;
  // A bare command name has no folder: only a configured path has a bnc beside it.
  const interp = executablePath();
  const beside = path.dirname(interp) === "." ? "" : compilerBeside(interp);
  if (beside) return (resolvedCompiler = beside);
  try {
    const probe = cp.spawnSync("bnc", ["--version"], { timeout: 4000 });
    if (probe.status === 0) return (resolvedCompiler = "bnc");
  } catch (_) { /* bnc is still the command the terminal will run */ }
  return (resolvedCompiler = "bnc");
}
function compilerExecutablePath() {
  return configuredText("compilerExecutable") || defaultCompilerExecutable();
}

function basicNextFile(document) {
  return document?.languageId === "basicnext" && !document.isUntitled ? document : undefined;
}

function activeDocument(resource) {
  const fsPath = resource && (resource.fsPath || (typeof resource === "string" ? resource : undefined));
  if (fsPath) {
    const editors = [
      vscode.window.activeTextEditor,
      ...(Array.isArray(vscode.window.visibleTextEditors) ? vscode.window.visibleTextEditors : []),
    ];
    for (const editor of editors) {
      const document = editor?.document;
      if (document && (document.fileName === fsPath || document.uri?.fsPath === fsPath)) {
        const file = basicNextFile(document);
        if (file) return file;
      }
    }
  }
  return basicNextFile(vscode.window.activeTextEditor?.document);
}

function settingsTargetForModules() {
  return vscode.workspace.workspaceFolders?.length
    ? vscode.ConfigurationTarget.Workspace
    : vscode.ConfigurationTarget.Global;
}

function searchPath(name) {
  if (typeof cp.spawnSync !== "function" || !name) return "";
  const locator = process.platform === "win32" ? "where" : "which";
  let probe;
  try {
    probe = cp.spawnSync(locator, [name], { encoding: "utf8", timeout: 4000, windowsHide: true });
  } catch (_) {
    return "";
  }
  if (!probe || probe.status !== 0) return "";
  const candidate = firstPath(probe.stdout);
  if (!candidate || !fs.existsSync(candidate)) return "";
  try {
    const version = cp.spawnSync(candidate, ["--version"], { encoding: "utf8", timeout: 4000, windowsHide: true });
    if (!version || version.status !== 0) return "";
  } catch (_) {
    return "";
  }
  return candidate;
}

function compilerBeside(interpreter) {
  if (!interpreter) return "";
  const candidate = path.join(path.dirname(interpreter), process.platform === "win32" ? "bnc.exe" : "bnc");
  return verifiedExecutable(candidate);
}

function verifiedExecutable(candidate) {
  if (!candidate || !fs.existsSync(candidate) || typeof cp.spawnSync !== "function") return "";
  try {
    const version = cp.spawnSync(candidate, ["--version"], { encoding: "utf8", timeout: 4000, windowsHide: true });
    return version && version.status === 0 ? candidate : "";
  } catch (_) {
    return "";
  }
}

function programsFoundOnSystem() {
  const interpreter = searchPath(process.platform === "win32" ? "bni.exe" : "bni") || searchPath("bni");
  const compiler = compilerBeside(interpreter)
    || searchPath(process.platform === "win32" ? "bnc.exe" : "bnc")
    || searchPath("bnc");
  return { bni: interpreter, bnc: compiler };
}

async function saveToolchain(values) {
  const config = cfg();
  if (typeof values.bni === "string") {
    resolvedExecutable = null;
    await config.update("executable", values.bni.trim(), vscode.ConfigurationTarget.Global);
  }
  if (typeof values.bnc === "string") {
    resolvedCompiler = null;
    await config.update("compilerExecutable", values.bnc.trim(), vscode.ConfigurationTarget.Global);
  }
  if (typeof values.modules === "string" || Array.isArray(values.modules)) {
    const list = Array.isArray(values.modules) ? values.modules : moduleLines(values.modules);
    await config.update("modulePath", list, settingsTargetForModules());
  }
}

function detectedStatus(found) {
  if (found.bni && found.bnc) return "Saved the programs found on this system.";
  if (found.bni) return "Saved bni. bnc was not found on PATH.";
  if (found.bnc) return "Saved bnc. bni was not found on PATH.";
  return "bni and bnc were not found on PATH.";
}

function openConfiguration(context) {
  if (!context || typeof vscode.window.createWebviewPanel !== "function") return;
  const root = context.extensionUri
    || (context.extensionPath && vscode.Uri.file(context.extensionPath));
  if (!root || typeof vscode.Uri.joinPath !== "function") return;
  const panel = vscode.window.createWebviewPanel(
    "basicnext.configure",
    "Basic Next",
    vscode.ViewColumn ? vscode.ViewColumn.Active : 1,
    {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(root, "images")],
    },
  );
  const logo = panel.webview.asWebviewUri(vscode.Uri.joinPath(root, "images", "logo.png"));
  panel.webview.html = configurationDocument({
    logoUri: String(logo),
    cspSource: panel.webview.cspSource,
    nonce: crypto.randomBytes(16).toString("hex"),
    bni: configuredText("executable"),
    bnc: configuredText("compilerExecutable"),
    modules: stringList("modulePath"),
  });
  context.subscriptions.push(panel);
  context.subscriptions.push(panel.webview.onDidReceiveMessage(async (message) => {
    if (!message) return;
    if (message.command === "detect") {
      const found = programsFoundOnSystem();
      if (found.bni) await saveToolchain({ bni: found.bni });
      if (found.bnc) await saveToolchain({ bnc: found.bnc });
      panel.webview.postMessage({ bni: found.bni, bnc: found.bnc, status: detectedStatus(found) });
      return;
    }
    if (message.command === "save") {
      await saveToolchain({ bni: message.bni || "", bnc: message.bnc || "", modules: message.modules || "" });
      panel.webview.postMessage({ status: "Saved." });
    }
  }));
}

async function chooseFileSetting(key, title) {
  if (typeof vscode.window.showOpenDialog !== "function") return;
  const picked = await vscode.window.showOpenDialog({
    canSelectFiles: true,
    canSelectFolders: false,
    canSelectMany: false,
    title,
  });
  if (!picked || picked.length === 0) return;
  await cfg().update(key, picked[0].fsPath, vscode.ConfigurationTarget.Global);
}

async function addModulePath() {
  if (typeof vscode.window.showOpenDialog !== "function") return;
  const picked = await vscode.window.showOpenDialog({
    canSelectFiles: false,
    canSelectFolders: true,
    canSelectMany: false,
    title: "Basic Next module directory",
  });
  if (!picked || picked.length === 0) return;
  const directory = picked[0].fsPath;
  const current = stringList("modulePath");
  if (current.includes(directory)) return;
  await cfg().update("modulePath", current.concat(directory), settingsTargetForModules());
}

function terminal() {
  const terminal = vscode.window.createTerminal("Basic Next");
  terminal.show(true);
  return terminal;
}

function parseDiagnostics(output) {
  const diagnostics = [];
  const pattern = /^(error|warning)(?:\[[^\]]+\])?:\s*([^\n]*)\n\s*--> .*:(\d+):(\d+)$/gm;
  for (const match of output.matchAll(pattern)) {
    const severity = match[1] === "warning"
      ? vscode.DiagnosticSeverity.Warning
      : vscode.DiagnosticSeverity.Error;
    const line = Number(match[3]) - 1;
    const column = Number(match[4]) - 1;
    diagnostics.push(new vscode.Diagnostic(
      new vscode.Range(line, column, line, column + 1),
      match[2],
      severity,
    ));
  }
  return diagnostics;
}

const SEVERITY_RANK = { error: 0, warning: 1, hint: 2 };

function diagnosticSeverityFromLsp(severity) {
  switch (severity) {
    case 1: return vscode.DiagnosticSeverity.Error;
    case 2: return vscode.DiagnosticSeverity.Warning;
    case 3: return vscode.DiagnosticSeverity.Information;
    case 4: return vscode.DiagnosticSeverity.Hint;
    default: return vscode.DiagnosticSeverity.Error;
  }
}

function diagnosticSeverityRank(severity) {
  if (severity === vscode.DiagnosticSeverity.Error) return 0;
  if (severity === vscode.DiagnosticSeverity.Warning) return 1;
  return 2;
}

function filterDiagnosticsBySeverity(diagnostics, minimum) {
  const minRank = SEVERITY_RANK[minimum] ?? SEVERITY_RANK.warning;
  return (diagnostics || []).filter((d) => diagnosticSeverityRank(d.severity) <= minRank);
}

function lspCompletionItems(result) {
  const items = Array.isArray(result) ? result : result?.items || [];
  return items.map((item) => {
    const completion = new vscode.CompletionItem(item.label, item.kind);
    if (item.detail) completion.detail = item.detail;
    return completion;
  });
}

/** Reserved words of Basic Next 0.7 (language/0.7/keywords.md). */
const RESERVED_WORDS = new Set([
  "AND", "AS", "ASYNC", "AWAIT", "BOOLEAN", "BYTE", "CLASS", "CONST",
  "CONSTRUCTOR", "CONTINUE", "DATE", "DESTRUCTOR", "DIV", "EACH", "ELSE",
  "END", "EOF", "EPRINT", "EXIT", "EXPORT", "EXTENDS", "FALSE", "FLOAT", "FLOAT32",
  "FLOAT64", "FOR", "FUNCTION", "HOST", "IF", "IMPLEMENTS", "IMPORT", "IN",
  "INPUT", "INT8", "INT16", "INT32", "INT64", "INTEGER", "INTERFACE", "IS",
  "LEN", "LET", "NA", "NEW", "NOT", "NULL", "OR", "OVERRIDE", "PARALLEL", "POINTER",
  "PRINT", "PRIVATE", "PROTECTED", "PUBLIC", "RELEASE", "REPEAT", "RETURN", "SELF", "SHL",
  "SHR", "SIZEOF", "STATIC", "STEP", "STOP", "STRING", "STRUCT", "SUPER",
  "SYSTEM", "THEN", "TIME", "TIMESTAMP", "TIMEZONE", "TO", "TRUE", "UINT16",
  "UINT32", "UINT64", "UNTIL", "VOID", "WEAK", "WHILE", "XOR",
]);

const END_BLOCK_KEYWORDS = new Set([
  "FUNCTION", "WHILE", "IF", "FOR", "CLASS", "STRUCT", "INTERFACE",
  "CONSTRUCTOR", "DESTRUCTOR",
]);

const WORD_CHAR = /[A-Za-z0-9_]/
const BOUNDARY_INSERTED = /[\s\(\)\[\]\{\},;:\.+\-*\/=<>!&|^%~]/

const BLOCK_COLOR_DEFAULTS = {
  function: "#C586C0",
  while: "#D7BA7D",
  for: "#CE9178",
  repeat: "#DCDCAA",
  conditional: "#569CD6",
  class: "#4EC9B0",
  flow: "#F44747",
  await: "#B267E6",
};

const BLOCK_COLOR_SCOPES = {
  function: { scope: "storage.type.function.bn", fontStyle: "bold" },
  while: { scope: "keyword.control.loop.while.bn", fontStyle: "bold" },
  for: { scope: "keyword.control.loop.for.bn", fontStyle: "bold" },
  repeat: { scope: "keyword.control.loop.repeat.bn", fontStyle: "bold" },
  conditional: { scope: "keyword.control.conditional.bn", fontStyle: "bold" },
  class: { scope: "storage.type.class.bn", fontStyle: "bold" },
  flow: { scope: "keyword.control.flow.bn", fontStyle: undefined },
  await: { scope: "keyword.control.await.bn", fontStyle: "bold" },
};

const OWNED_BLOCK_SCOPES = new Set(Object.values(BLOCK_COLOR_SCOPES).map((v) => v.scope));

const HEX_COLOR = /^#([0-9A-Fa-f]{6}|[0-9A-Fa-f]{3})$/;

function normalizeHexColor(value, fallback) {
  if (typeof value === "string" && HEX_COLOR.test(value.trim())) return value.trim();
  return fallback;
}

/** True if column is inside // comment or "…" string on the line (simple scan). */
function inStringOrLineComment(lineText, column) {
  let inString = false;
  let i = 0;
  while (i < column && i < lineText.length) {
    const ch = lineText[i];
    if (!inString && ch === "/" && lineText[i + 1] === "/") return true;
    if (ch === "\\" && inString) {
      i += 2;
      continue;
    }
    if (ch === "\"") inString = !inString;
    i += 1;
  }
  return inString;
}

function exclusionSet(exclusions) {
  return new Set((Array.isArray(exclusions) ? exclusions : []).map((s) => String(s).toUpperCase()));
}

/**
 * If the edit just finished a reserved word (typed non-word after it, or the
 * word itself), return { start, end, upper } offsets in the document; else null.
 * options: { exclusions?: string[], allowPaste?: boolean }
 */
function reservedWordUppercaseEdit(documentText, change, options = {}) {
  if (!change || typeof change.text !== "string") return null;
  const startOffset = (() => {
    if (typeof change.rangeOffset === "number") return change.rangeOffset;
    return null;
  })();
  if (startOffset === null) return null;

  const inserted = change.text;
  if (inserted.length === 0) return null;
  const exclusions = exclusionSet(options.exclusions);
  const allowPaste = options.allowPaste !== false;

  // Case A: user typed a boundary char after a word — uppercase the word before.
  if (inserted.length === 1 && BOUNDARY_INSERTED.test(inserted) && !WORD_CHAR.test(inserted)) {
    const before = startOffset;
    let end = before;
    let start = end;
    while (start > 0 && WORD_CHAR.test(documentText[start - 1])) start -= 1;
    if (start === end) return null;
    const word = documentText.slice(start, end);
    const upper = word.toUpperCase();
    if (!RESERVED_WORDS.has(upper) || word === upper) return null;
    if (exclusions.has(upper)) return null;
    const lineStart = documentText.lastIndexOf("\n", start - 1) + 1;
    const lineEnd = documentText.indexOf("\n", start);
    const lineText = documentText.slice(lineStart, lineEnd < 0 ? documentText.length : lineEnd);
    const col = start - lineStart;
    if (inStringOrLineComment(lineText, col)) return null;
    return { start, end, upper };
  }

  // Case B: pasted or completed a whole word that is reserved (no trailing boundary yet)
  if (allowPaste && /^[A-Za-z_][A-Za-z0-9_]*$/.test(inserted)) {
    const upper = inserted.toUpperCase();
    if (!RESERVED_WORDS.has(upper) || inserted === upper) return null;
    if (exclusions.has(upper)) return null;
    const end = startOffset + inserted.length;
    const beforeOk = startOffset === 0 || !WORD_CHAR.test(documentText[startOffset - 1]);
    const afterOk = end >= documentText.length || !WORD_CHAR.test(documentText[end]);
    if (!beforeOk || !afterOk) return null;
    const lineStart = documentText.lastIndexOf("\n", startOffset - 1) + 1;
    const lineEnd = documentText.indexOf("\n", startOffset);
    const lineText = documentText.slice(lineStart, lineEnd < 0 ? documentText.length : lineEnd);
    if (inStringOrLineComment(lineText, startOffset - lineStart)) return null;
    return { start: startOffset, end, upper };
  }

  return null;
}

/**
 * Format Basic Next source: uppercase reserved words outside strings/comments
 * and normalize `END   KEYWORD` → `END KEYWORD` for block closers.
 * Returns the full formatted text (pure).
 */
function formatBasicNextSource(text) {
  if (typeof text !== "string" || text.length === 0) return text || "";
  let out = "";
  let i = 0;
  let inString = false;
  let inLineComment = false;
  let inBlockComment = false;

  const flushWord = (start, end) => {
    const word = text.slice(start, end);
    const upper = word.toUpperCase();
    if (RESERVED_WORDS.has(upper) && word !== upper) return upper;
    return word;
  };

  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1];

    if (inLineComment) {
      out += ch;
      if (ch === "\n") inLineComment = false;
      i += 1;
      continue;
    }
    if (inBlockComment) {
      out += ch;
      if (ch === "*" && next === "/") {
        out += next;
        i += 2;
        inBlockComment = false;
        continue;
      }
      i += 1;
      continue;
    }
    if (inString) {
      out += ch;
      if (ch === "\\") {
        if (next !== undefined) {
          out += next;
          i += 2;
          continue;
        }
      } else if (ch === "\"") {
        inString = false;
      }
      i += 1;
      continue;
    }

    if (ch === "/" && next === "/") {
      inLineComment = true;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      inBlockComment = true;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === "\"") {
      inString = true;
      out += ch;
      i += 1;
      continue;
    }

    // Normalize END   KEYWORD
    if ((i === 0 || !WORD_CHAR.test(text[i - 1])) && /^END\b/i.test(text.slice(i, i + 4))) {
      const endTok = text.slice(i, i + 3);
      let j = i + 3;
      let spaces = "";
      while (j < text.length && (text[j] === " " || text[j] === "\t")) {
        spaces += text[j];
        j += 1;
      }
      const wordMatch = text.slice(j).match(/^[A-Za-z_][A-Za-z0-9_]*/);
      if (spaces.length > 0 && wordMatch) {
        const kw = wordMatch[0];
        const upperKw = kw.toUpperCase();
        if (END_BLOCK_KEYWORDS.has(upperKw)) {
          out += "END " + upperKw;
          i = j + kw.length;
          continue;
        }
      }
      // bare END or non-block — still uppercase END
      out += endTok.toUpperCase() === "END" ? "END" : flushWord(i, i + 3);
      i += 3;
      continue;
    }

    if (/[A-Za-z_]/.test(ch)) {
      let j = i + 1;
      while (j < text.length && WORD_CHAR.test(text[j])) j += 1;
      out += flushWord(i, j);
      i = j;
      continue;
    }

    out += ch;
    i += 1;
  }
  return out;
}

function formatEditsForDocument(document) {
  const original = document.getText();
  const formatted = formatBasicNextSource(original);
  if (formatted === original) return [];
  const last = document.positionAt(original.length);
  return [vscode.TextEdit.replace(new vscode.Range(new vscode.Position(0, 0), last), formatted)];
}

function enableAutoUppercaseKeywords() {
  return cfg().get("autoUppercaseKeywords", true) !== false;
}

function registerAutoUppercaseKeywords(context) {
  let applying = false;
  const sub = vscode.workspace.onDidChangeTextDocument(async (event) => {
    if (applying) return;
    if (!enableAutoUppercaseKeywords()) return;
    const document = event.document;
    if (document.languageId !== "basicnext") return;
    if (!event.contentChanges || event.contentChanges.length !== 1) return;
    const change = event.contentChanges[0];
    const edit = reservedWordUppercaseEdit(document.getText(), change, {
      exclusions: cfg().get("autoUppercaseExclusions", []),
      allowPaste: cfg().get("autoUppercaseOnPaste", true) !== false,
    });
    if (!edit) return;
    const editor = vscode.window.visibleTextEditors.find((e) => e.document === document)
      || (vscode.window.activeTextEditor?.document === document ? vscode.window.activeTextEditor : undefined);
    if (!editor) return;
    applying = true;
    try {
      await editor.edit((builder) => {
        const start = document.positionAt(edit.start);
        const end = document.positionAt(edit.end);
        builder.replace(new vscode.Range(start, end), edit.upper);
      }, { undoStopBefore: false, undoStopAfter: false });
    } finally {
      applying = false;
    }
  });
  context.subscriptions.push(sub);
}

function scopeList(scope) {
  if (Array.isArray(scope)) return scope;
  if (typeof scope === "string") return [scope];
  return [];
}

function ruleOwnsBnScope(rule) {
  return scopeList(rule?.scope).some((s) => OWNED_BLOCK_SCOPES.has(s));
}

/**
 * Merge owned block-family TextMate rules into an existing tokenColorCustomizations
 * object. Replaces only owned `.bn` scopes; preserves all other rules.
 */
function mergeBlockColorRules(existingCustomizations, colors) {
  const base = existingCustomizations && typeof existingCustomizations === "object"
    ? { ...existingCustomizations }
    : {};
  const previous = Array.isArray(base.textMateRules) ? base.textMateRules : [];
  const preserved = previous.filter((rule) => !ruleOwnsBnScope(rule));
  const ownedRules = Object.keys(BLOCK_COLOR_SCOPES).map((key) => {
    const meta = BLOCK_COLOR_SCOPES[key];
    const foreground = normalizeHexColor(colors?.[key], BLOCK_COLOR_DEFAULTS[key]);
    const settings = { foreground };
    if (meta.fontStyle) settings.fontStyle = meta.fontStyle;
    return { scope: meta.scope, settings };
  });
  base.textMateRules = preserved.concat(ownedRules);
  return base;
}

function readBlockColorsFromConfig() {
  const colors = {};
  for (const key of Object.keys(BLOCK_COLOR_DEFAULTS)) {
    colors[key] = normalizeHexColor(
      cfg().get(`blockColors.${key}`, BLOCK_COLOR_DEFAULTS[key]),
      BLOCK_COLOR_DEFAULTS[key],
    );
  }
  return colors;
}

async function applyBlockColorCustomizations() {
  const editorCfg = vscode.workspace.getConfiguration("editor");
  const inspect = editorCfg.inspect("tokenColorCustomizations");
  const hasWorkspace = Boolean(vscode.workspace.workspaceFolders?.length);
  const target = hasWorkspace
    ? vscode.ConfigurationTarget.Workspace
    : vscode.ConfigurationTarget.Global;
  const current = (hasWorkspace
    ? inspect?.workspaceValue
    : inspect?.globalValue) || {};
  const merged = mergeBlockColorRules(current, readBlockColorsFromConfig());
  await editorCfg.update("tokenColorCustomizations", merged, target);
}

let languageServerActive = false;
let languageServerStop = () => {};

function startLanguageServer(context, collection) {
  languageServerStop();
  languageServerStop = () => {};
  languageServerActive = false;
  if (
    typeof cp.spawn !== "function" ||
    !vscode.languages.registerDefinitionProvider ||
    !vscode.languages.registerReferenceProvider ||
    !vscode.languages.registerHoverProvider ||
    !vscode.languages.registerDocumentSymbolProvider
  ) return undefined;
  const executable = executablePath();
  const lspArgs = cfg().get("lspArgs", []) || [];
  const cwd = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  const child = cp.spawn(executable, ["lsp", ...lspArgs], { cwd, stdio: ["pipe", "pipe", "pipe"] });
  const owned = [];
  let buffer = Buffer.alloc(0);
  let nextId = 1;
  const pending = new Map();
  const send = (method, params) => {
    const id = nextId++;
    const payload = JSON.stringify({ jsonrpc: "2.0", id, method, params });
    child.stdin.write(`Content-Length: ${Buffer.byteLength(payload, "utf8")}\r\n\r\n${payload}`);
    return new Promise((resolve) => pending.set(id, resolve));
  };
  const notify = (method, params) => {
    const payload = JSON.stringify({ jsonrpc: "2.0", method, params });
    child.stdin.write(`Content-Length: ${Buffer.byteLength(payload, "utf8")}\r\n\r\n${payload}`);
  };
  const consume = () => {
    while (true) {
      const separator = buffer.indexOf("\r\n\r\n");
      if (separator < 0) return;
      const header = buffer.subarray(0, separator).toString("ascii");
      const length = Number(header.match(/Content-Length:\s*(\d+)/i)?.[1]);
      if (!Number.isSafeInteger(length) || length < 0 || buffer.length < separator + 4 + length) return;
      const message = JSON.parse(buffer.subarray(separator + 4, separator + 4 + length).toString("utf8"));
      buffer = buffer.subarray(separator + 4 + length);
      if (message.id !== undefined && pending.has(message.id)) {
        pending.get(message.id)(message.result ?? null);
        pending.delete(message.id);
      } else if (message.method === "textDocument/publishDiagnostics") {
        const diagnostics = filterDiagnosticsBySeverity(
          (message.params.diagnostics || []).map((item) => new vscode.Diagnostic(
            new vscode.Range(item.range.start.line, item.range.start.character, item.range.end.line, item.range.end.character),
            item.message,
            diagnosticSeverityFromLsp(item.severity),
          )),
          cfg().get("diagnosticsMinimumSeverity", "warning"),
        );
        collection.set(vscode.Uri.parse(message.params.uri), diagnostics);
      }
    }
  };
  child.stdout.on("data", (chunk) => { buffer = Buffer.concat([buffer, chunk]); consume(); });
  child.on("error", () => { languageServerActive = false; });
  child.on("exit", () => { languageServerActive = false; });
  const initialize = send("initialize", { processId: process.pid, rootUri: cwd ? vscode.Uri.file(cwd).toString() : null, capabilities: {} });
  initialize.then(() => notify("initialized", {}));
  const sync = (document, method = "textDocument/didOpen") => {
    if (document.languageId !== "basicnext" || document.isUntitled) return;
    const textDocument = { uri: document.uri.toString(), languageId: "basicnext", version: document.version, text: document.getText() };
    notify(method, method === "textDocument/didChange" ? { textDocument: { uri: textDocument.uri, version: textDocument.version }, contentChanges: [{ text: textDocument.text }] } : { textDocument });
  };
  owned.push(
    vscode.workspace.onDidOpenTextDocument(sync),
    vscode.workspace.onDidChangeTextDocument((event) => sync(event.document, "textDocument/didChange")),
    vscode.workspace.onDidCloseTextDocument((document) => notify("textDocument/didClose", { textDocument: { uri: document.uri.toString() } })),
    vscode.languages.registerDefinitionProvider("basicnext", { provideDefinition: (document, position) => send("textDocument/definition", { textDocument: { uri: document.uri.toString() }, position }).then((items) => items || []) }),
    vscode.languages.registerReferenceProvider("basicnext", { provideReferences: (document, position, context) => send("textDocument/references", { textDocument: { uri: document.uri.toString() }, position, context: { includeDeclaration: Boolean(context?.includeDeclaration) } }).then((items) => items || []) }),
    vscode.languages.registerHoverProvider("basicnext", {
      provideHover: (document, position) => keywordManualReady.then(() => {
        const manual = keywordHover(document, position);
        if (manual) return manual;
        return send("textDocument/hover", {
          textDocument: { uri: document.uri.toString() },
          position,
        }).then((hover) => {
          const contents = hover?.contents;
          const value = typeof contents === "string" ? contents : contents?.value;
          if (!value) return null;
          return new vscode.Hover(new vscode.MarkdownString(value));
        });
      }),
    }),
    vscode.languages.registerDocumentSymbolProvider("basicnext", { provideDocumentSymbols: (document) => send("textDocument/documentSymbol", { textDocument: { uri: document.uri.toString() } }).then((items) => items || []) }),
    vscode.languages.registerCompletionItemProvider("basicnext", { provideCompletionItems: (document, position) => send("textDocument/completion", { textDocument: { uri: document.uri.toString() }, position }).then(lspCompletionItems) }, "."),
    vscode.languages.registerFoldingRangeProvider("basicnext", {
      provideFoldingRanges: (document) => send("textDocument/foldingRange", {
        textDocument: { uri: document.uri.toString() },
      }).then((items) => {
        if (!Array.isArray(items)) return undefined;
        return items.map((item) => new vscode.FoldingRange(item.startLine, item.endLine));
      }),
    }),
    { dispose: () => { notify("shutdown", null); notify("exit", null); child.kill(); } },
  );
  languageServerStop = () => {
    languageServerActive = false;
    for (const item of owned.splice(0)) {
      try { item.dispose(); } catch (_) { /* provider already disposed */ }
    }
  };
  for (const document of vscode.workspace.textDocuments || []) sync(document);
  languageServerActive = true;
  return child;
}

function runBnCheck(document, collection) {
  if (languageServerActive) return;
  if (!document || document.languageId !== "basicnext" || document.isUntitled) return;
  const executable = executablePath();
  const checkArgs = cfg().get("checkArgs", []) || [];
  const minimum = cfg().get("diagnosticsMinimumSeverity", "warning");
  const cwd = vscode.workspace.getWorkspaceFolder?.(document.uri)?.uri.fsPath
    || vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
    || path.dirname(document.fileName);
  const args = ["check", ...modulePathArgs(), ...checkArgs, document.fileName];
  cp.execFile(executable, args, { cwd, timeout: 30000, maxBuffer: 2 * 1024 * 1024 }, (error, stdout, stderr) => {
    const output = `${stdout || ""}${stderr || ""}`;
    const parsed = parseDiagnostics(output);
    const filtered = filterDiagnosticsBySeverity(parsed, minimum);
    collection.set(document.uri, filtered);
    if (error && parsed.length === 0 && /ENOENT|not found|spawn/i.test(String(error))) {
      // executable missing — leave collection empty; status bar shows hint
    }
  });
}

function registerDiagnostics(context, collection) {
  const onSave = vscode.workspace.onDidSaveTextDocument((document) => {
    if (cfg().get("checkOnSave", true) === false) return;
    runBnCheck(document, collection);
  });
  let timer;
  const onType = vscode.workspace.onDidChangeTextDocument((event) => {
    if (cfg().get("checkOnType", false) !== true) return;
    const document = event.document;
    if (document.languageId !== "basicnext" || document.isUntitled) return;
    const ms = Number(cfg().get("checkDebounceMs", 500)) || 0;
    clearTimeout(timer);
    timer = setTimeout(() => runBnCheck(document, collection), ms);
  });
  context.subscriptions.push(onSave, onType, { dispose: () => clearTimeout(timer) });
}

function registerFormatter(context) {
  const provider = {
    provideDocumentFormattingEdits(document) {
      if (document.languageId !== "basicnext") return [];
      return formatEditsForDocument(document);
    },
  };
  context.subscriptions.push(
    vscode.languages.registerDocumentFormattingEditProvider("basicnext", provider),
  );
  if (typeof vscode.workspace.onWillSaveTextDocument === "function") {
    context.subscriptions.push(vscode.workspace.onWillSaveTextDocument((event) => {
      if (cfg().get("formatOnSave", false) !== true) return;
      const document = event.document;
      if (document.languageId !== "basicnext") return;
      const edits = formatEditsForDocument(document);
      if (edits.length) event.waitUntil(Promise.resolve(edits));
    }));
  }
}

function probeBnVersion(executable) {
  return new Promise((resolve) => {
    const tryArgs = [["--version"], ["-V"], ["version"]];
    const attempt = (index) => {
      if (index >= tryArgs.length) {
        resolve({ ok: false, version: undefined });
        return;
      }
      cp.execFile(executable, tryArgs[index], { timeout: 4000 }, (error, stdout, stderr) => {
        if (error) {
          attempt(index + 1);
          return;
        }
        const text = `${stdout || ""}${stderr || ""}`.trim().split(/\r?\n/)[0] || "";
        resolve({ ok: true, version: text });
      });
    };
    attempt(0);
  });
}

function registerStatusBar(context) {
  const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  item.command = "basicnext.statusBarAction";
  item.name = "Basic Next";
  item.show();
  context.subscriptions.push(item);

  const refresh = async () => {
    const executable = executablePath();
    const result = await probeBnVersion(executable);
    if (result.ok) {
      const short = (result.version || "").replace(/^(bni|bnc|bn)\s+/i, "").slice(0, 40);
      item.text = short ? `Basic Next $(check) ${short}` : "Basic Next";
      item.tooltip = `bni: ${result.version || executable}`;
      item.backgroundColor = undefined;
    } else {
      item.text = "Basic Next $(warning) bni missing";
      item.tooltip = `Could not run '${executable} --version'. Set basicnext.executable or install bni on PATH.`;
    }
  };

  context.subscriptions.push(
    vscode.commands.registerCommand("basicnext.statusBarAction", async () => {
      const pick = await vscode.window.showQuickPick(
        [
          { label: "Configure…", action: "configure" },
          { label: "Check current file", action: "check" },
          { label: "Run", action: "run" },
          { label: "Build and Run", action: "build" },
          { label: "Select bni…", action: "bni" },
          { label: "Select bnc…", action: "bnc" },
          { label: "Add module path…", action: "modules" },
          { label: "Refresh toolchain version", action: "refresh" },
        ],
        { title: "Basic Next" },
      );
      if (!pick) return;
      if (pick.action === "configure") await vscode.commands.executeCommand("basicnext.configure");
      else if (pick.action === "check") await vscode.commands.executeCommand("basicnext.check");
      else if (pick.action === "run") await vscode.commands.executeCommand("basicnext.run");
      else if (pick.action === "build") await vscode.commands.executeCommand("basicnext.buildAndRun");
      else if (pick.action === "bni") await vscode.commands.executeCommand("basicnext.selectExecutable");
      else if (pick.action === "bnc") await vscode.commands.executeCommand("basicnext.selectCompiler");
      else if (pick.action === "modules") await vscode.commands.executeCommand("basicnext.addModulePath");
      else if (pick.action === "refresh") await refresh();
    }),
  );

  refresh();
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (
        e.affectsConfiguration("basicnext.executable")
        || e.affectsConfiguration("basicnext.compilerExecutable")
      ) refresh();
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => refresh()),
  );
  return { refresh, item };
}

function registerDebugger(context) {
  if (vscode.debug && typeof vscode.debug.registerDebugConfigurationProvider === "function") {
    context.subscriptions.push(vscode.debug.registerDebugConfigurationProvider("basicnext", {
      resolveDebugConfiguration(_folder, config) {
        const launch = config || {};
        if (!launch.type && !launch.request && !launch.name) {
          const document = basicNextFile(vscode.window.activeTextEditor?.document);
          if (!document) return undefined;
          launch.type = "basicnext";
          launch.name = "Run Basic Next";
          launch.request = "launch";
          launch.program = document.fileName;
        }
        if (!launch.runtimeExecutable) launch.runtimeExecutable = executablePath();
        return launch;
      },
    }));
    // `bni dap` is the adapter itself: the editor talks to it directly.
    context.subscriptions.push(vscode.debug.registerDebugAdapterDescriptorFactory("basicnext", {
      createDebugAdapterDescriptor(session) {
        const { runtimeExecutable, cwd } = session.configuration;
        return new vscode.DebugAdapterExecutable(
          runtimeExecutable || executablePath(),
          ["dap"],
          cwd ? { cwd } : undefined,
        );
      },
    }));
  }
}

function activate(context) {
  keywordManualReady = installKeywordManual(context).then((saved) => {
    rememberKeywordManual(saved);
    return saved;
  }).catch(() => null);
  const collection = vscode.languages.createDiagnosticCollection("basicnext");
  const run = async (resource) => {
    const document = activeDocument(resource);
    if (!document) return;
    if (document.isDirty && !await document.save()) return;
    const parts = [executablePath(), "run", ...modulePathArgs(), ...stringList("runArgs"), document.fileName];
    terminal().sendText(parts.map(shellQuote).join(" "));
  };
  const buildAndRun = async (resource) => {
    const document = activeDocument(resource);
    if (!document) return;
    if (document.isDirty && !await document.save()) return;
    const extension = process.platform === "win32" ? ".exe" : "";
    const artifact = path.join(os.tmpdir(), `basicnext-${path.basename(document.fileName, ".bn")}${extension}`);
    const parts = [compilerExecutablePath(), ...modulePathArgs(), ...stringList("buildArgs"), document.fileName, "-o", artifact];
    terminal().sendText(`${parts.map(shellQuote).join(" ")} && ${shellQuote(artifact)}`);
  };
  const check = async (resource) => {
    const document = activeDocument(resource);
    if (!document) return;
    if (document.isDirty && !await document.save()) return;
    runBnCheck(document, collection);
  };

  context.subscriptions.push(
    collection,
    { dispose() { languageServerStop(); } },
    vscode.commands.registerCommand("basicnext.run", run),
    vscode.commands.registerCommand("basicnext.buildAndRun", buildAndRun),
    vscode.commands.registerCommand("basicnext.check", check),
    vscode.commands.registerCommand("basicnext.configure", () => openConfiguration(context)),
    vscode.commands.registerCommand("basicnext.selectExecutable", () => chooseFileSetting("executable", "Basic Next interpreter (bni)")),
    vscode.commands.registerCommand("basicnext.selectCompiler", () => chooseFileSetting("compilerExecutable", "Basic Next compiler (bnc)")),
    vscode.commands.registerCommand("basicnext.addModulePath", addModulePath),
  );
  registerDebugger(context);

  registerAutoUppercaseKeywords(context);
  registerFormatter(context);
  registerDiagnostics(context, collection);
  registerStatusBar(context);
  startLanguageServer(context, collection);

  applyBlockColorCustomizations().catch(() => {});
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("basicnext.blockColors")) {
        applyBlockColorCustomizations().catch(() => {});
      }
      if (e.affectsConfiguration("basicnext.compilerExecutable")) resolvedCompiler = null;
      if (
        e.affectsConfiguration("basicnext.executable")
        || e.affectsConfiguration("basicnext.lspArgs")
      ) {
        resolvedExecutable = null;
        resolvedCompiler = null;
        startLanguageServer(context, collection);
      }
    }),
  );
}

function deactivate() {}

module.exports = {
  registerDebugger,
  activate,
  deactivate,
  parseDiagnostics,
  shellQuote,
  startLanguageServer,
  lspCompletionItems,
  RESERVED_WORDS,
  inStringOrLineComment,
  reservedWordUppercaseEdit,
  formatBasicNextSource,
  filterDiagnosticsBySeverity,
  diagnosticSeverityFromLsp,
  parseKeywordManual,
  keywordPhraseAt,
  installKeywordManual,
  KEYWORD_MANUAL_FILE,
  KEYWORD_MANUAL_URL,
  mergeBlockColorRules,
  BLOCK_COLOR_DEFAULTS,
  BLOCK_COLOR_SCOPES,
  OWNED_BLOCK_SCOPES,
};
