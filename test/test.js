// Author: Carlos Quintella
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

const assert = require("assert");
const fs = require("fs");
const Module = require("module");
const path = require("path");

const extension = path.resolve(__dirname, "..");
const packageJson = JSON.parse(fs.readFileSync(path.join(extension, "package.json"), "utf8"));
assert.strictEqual(packageJson.version, "0.7.6");
assert.strictEqual(packageJson.contributes.grammars[0].path, "./syntaxes/basicnext.tmLanguage.json");
assert.strictEqual(packageJson.contributes.debuggers[0].type, "basicnext");
assert.deepStrictEqual(packageJson.contributes.debuggers[0].languages, ["basicnext"]);
assert.ok(packageJson.contributes.snippets);
assert.ok(packageJson.contributes.themes);
assert.ok(packageJson.contributes.configuration.properties["basicnext.blockColors.function"]);
assert.strictEqual(packageJson.contributes.configuration.properties["basicnext.executable"].default, "");
assert.strictEqual(packageJson.contributes.configuration.properties["basicnext.compilerExecutable"].default, "");
assert.deepStrictEqual(packageJson.contributes.configuration.properties["basicnext.modulePath"].default, []);
assert.ok(packageJson.contributes.commands.some((command) => command.command === "basicnext.selectExecutable"));
assert.ok(packageJson.contributes.commands.some((command) => command.command === "basicnext.configure"));
assert.strictEqual(packageJson.icon, "images/icon.png");
assert.ok(fs.existsSync(path.join(extension, "images", "icon.png")));
assert.ok(fs.existsSync(path.join(extension, "images", "logo.png")));
const configuration = require(path.join(extension, "configuration.js"));
assert.strictEqual(configuration.firstPath("\n/usr/local/bin/bni\n/other\n"), "/usr/local/bin/bni");
assert.deepStrictEqual(configuration.moduleLines(" /mods \n\n/other \r\n"), ["/mods", "/other"]);
const page = configuration.configurationDocument({
  logoUri: "vscode-webview://logo",
  cspSource: "vscode-webview:",
  nonce: "nonce",
  bni: 'C:\\bni"x',
  bnc: "",
  modules: ["/modules"],
});
assert.ok(page.includes("Use programs found on this system"));
assert.ok(page.includes(">Save<"));
assert.ok(page.includes("vscode-webview://logo"));
assert.ok(page.includes("C:\\\\bni&quot;x") || page.includes("C:\\bni&quot;x"));
assert.ok(packageJson.contributes.commands.some((command) => command.command === "basicnext.selectCompiler"));
assert.ok(packageJson.contributes.commands.some((command) => command.command === "basicnext.addModulePath"));
assert.strictEqual(
  packageJson.contributes.menus["editor/title/run"].find((item) => item.command === "basicnext.run").group,
  "navigation@1",
);
assert.ok(packageJson.contributes.configuration.properties["basicnext.formatOnSave"]);
assert.ok(packageJson.contributes.configuration.properties["basicnext.checkOnSave"]);
assert.strictEqual(
  packageJson.contributes.configuration.properties["basicnext.keywordManualUrl"].default,
  "https://raw.githubusercontent.com/cquintella/basicnext-book/main/en/21_keywords.md",
);
assert.ok(packageJson.contributes.configurationDefaults["[basicnext]"]);
const toolFolder = fs.mkdtempSync(path.join(require("os").tmpdir(), "bn-toolchain-"));
const compilerName = process.platform === "win32" ? "bnc.exe" : "bnc";
fs.writeFileSync(path.join(toolFolder, compilerName), "");
const originalLoad = Module._load;
const calls = [];
const childHandlers = {};
let saved;
let willSave;
let configurationChanged;
const commands = {};
const terminalLines = [];
let activeEditor;
let saveCount = 0;
const configValues = {
  executable: "",
  autoUppercaseKeywords: true,
  autoUppercaseOnPaste: true,
  autoUppercaseExclusions: [],
  formatOnSave: false,
  runArgs: [],
  buildArgs: [],
  checkArgs: [],
  lspArgs: [],
  checkOnSave: true,
  checkOnType: false,
  checkDebounceMs: 500,
  diagnosticsMinimumSeverity: "warning",
  "blockColors.function": "#C586C0",
  "blockColors.while": "#D7BA7D",
  "blockColors.for": "#CE9178",
  "blockColors.repeat": "#DCDCAA",
  "blockColors.conditional": "#569CD6",
  "blockColors.class": "#4EC9B0",
  "blockColors.flow": "#F44747",
  "blockColors.await": "#B267E6",
};
Module._load = (request, parent, isMain) => {
  if (request === "vscode") {
    return {
      DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2, Hint: 3 },
      Range: class Range { constructor(...values) { this.values = values; } },
      Position: class Position { constructor(...values) { this.values = values; } },
      FoldingRange: class FoldingRange { constructor(start, end) { this.start = start; this.end = end; } },
      Hover: class Hover { constructor(contents) { this.contents = contents; } },
      MarkdownString: class MarkdownString { constructor(value) { this.value = value; } },
      TextEdit: { replace: (range, text) => ({ range, text }) },
      Diagnostic: class Diagnostic { constructor(range, message, severity) { Object.assign(this, { range, message, severity }); } },
      languages: {
        createDiagnosticCollection: () => ({ set: (...values) => calls.push(values) }),
        registerDefinitionProvider: () => ({ dispose() {} }),
        registerReferenceProvider: () => ({ dispose() {} }),
        registerHoverProvider: () => ({ dispose() {} }),
        registerDocumentSymbolProvider: () => ({ dispose() {} }),
        registerCompletionItemProvider: () => ({ dispose() {} }),
        registerDocumentFormattingEditProvider: () => ({ dispose() {} }),
        registerFoldingRangeProvider: () => ({ dispose() {} }),
      },
      CompletionItem: class CompletionItem { constructor(label, kind) { Object.assign(this, { label, kind }); } },
      StatusBarAlignment: { Left: 1, Right: 2 },
      ConfigurationTarget: { Global: 1, Workspace: 2 },
      workspace: {
        getConfiguration: (section) => ({
          get: (key, fallback) => {
            if (section === "basicnext") {
              return Object.prototype.hasOwnProperty.call(configValues, key)
                ? configValues[key]
                : fallback;
            }
            return fallback;
          },
          inspect: () => ({ workspaceValue: undefined, globalValue: undefined }),
          update: async () => {},
        }),
        getWorkspaceFolder: () => undefined,
        onDidOpenTextDocument: () => ({ dispose() {} }),
        onDidChangeTextDocument: () => ({ dispose() {} }),
        onDidCloseTextDocument: () => ({ dispose() {} }),
        onDidSaveTextDocument: (listener) => { saved = listener; return { dispose() {} }; },
        onWillSaveTextDocument: (listener) => { willSave = listener; return { dispose() {} }; },
        onDidChangeConfiguration: (listener) => { configurationChanged = listener; return { dispose() {} }; },
        onDidChangeWorkspaceFolders: () => ({ dispose() {} }),
        textDocuments: [],
        workspaceFolders: [],
      },
      window: {
        get activeTextEditor() { return activeEditor; },
        createTerminal: () => ({ show() {}, sendText: (line) => terminalLines.push(line) }),
        createStatusBarItem: () => ({
          show() {},
          dispose() {},
          text: "",
          tooltip: "",
          command: "",
        }),
        showQuickPick: async () => undefined,
      },
      commands: {
        registerCommand: (name, command) => { commands[name] = command; return { dispose() {} }; },
        executeCommand: async () => {},
      },
      Uri: { file: (p) => ({ toString: () => `file://${p}`, fsPath: p }), parse: (u) => ({ toString: () => u }) },
    };
  }
  if (request === "child_process") {
    return {
      spawn: () => ({
        stdin: { write() {} },
        stdout: { on() {} },
        on(event, listener) { childHandlers[event] = listener; },
        kill() {},
      }),
      spawnSync: (file) => ({ status: file.startsWith(toolFolder) ? 0 : 1, stdout: "" }),
      execFile: (_file, _args, _opts, cb) => {
        if (typeof _opts === "function") cb = _opts;
        if (cb) setImmediate(() => cb(new Error("ENOENT"), "", ""));
      },
    };
  }
  return originalLoad(request, parent, isMain);
};
const { activate, parseDiagnostics, lspCompletionItems, formatBasicNextSource, diagnosticSeverityFromLsp, filterDiagnosticsBySeverity, parseKeywordManual, keywordPhraseAt, installKeywordManual, RESERVED_WORDS, KEYWORD_MANUAL_FILE, KEYWORD_MANUAL_URL } = require(path.join(extension, "extension.js"));
assert.deepStrictEqual(
  lspCompletionItems([{ label: "PRINT", kind: 14, detail: "Basic Next keyword" }]).map((item) => item.label),
  ["PRINT"],
);
assert.deepStrictEqual(
  lspCompletionItems({ items: [{ label: "LET", kind: 14 }] }).map((item) => item.label),
  ["LET"],
);
assert.deepStrictEqual(lspCompletionItems(null), []);
Module._load = originalLoad;
const diagnostics = parseDiagnostics("error[E100]: first\n --> sample.bn:2:5\nerror[E200]: second\n --> sample.bn:4:1\n");
assert.strictEqual(diagnostics.length, 2);
assert.deepStrictEqual(diagnostics.map((diagnostic) => [diagnostic.message, diagnostic.range.values]), [["first", [1, 4, 1, 5]], ["second", [3, 0, 3, 1]]]);
assert.strictEqual(formatBasicNextSource("end   if"), "END IF");
assert.strictEqual(formatBasicNextSource("end"), "END");
assert.strictEqual(formatBasicNextSource("LET endpoint AS INTEGER = end_1"), "LET endpoint AS INTEGER = end_1");
assert.strictEqual(formatBasicNextSource("eprint 1"), "EPRINT 1");
const registry = path.resolve(extension, "../basicnext/language/0.7/keywords.md");
if (fs.existsSync(registry)) {
  const words = /<!-- reserved-words:start -->\s*```text\n([\s\S]*?)```/.exec(fs.readFileSync(registry, "utf8"))[1].trim().split("\n");
  assert.deepStrictEqual([...RESERVED_WORDS].sort(), words.sort());
} else {
  console.log("skipped: the keyword registry of the basicnext repository is not beside this one");
}
assert.strictEqual(diagnosticSeverityFromLsp(1), 0);
assert.strictEqual(diagnosticSeverityFromLsp(2), 1);
assert.strictEqual(diagnosticSeverityFromLsp(3), 2);
assert.strictEqual(diagnosticSeverityFromLsp(4), 3);
assert.strictEqual(diagnosticSeverityFromLsp(undefined), 0);
assert.strictEqual(filterDiagnosticsBySeverity([{ severity: 0 }, { severity: 1 }, { severity: 2 }], "warning").length, 2);
assert.strictEqual(filterDiagnosticsBySeverity([{ severity: 0 }, { severity: 1 }, { severity: 2 }], "hint").length, 3);
const languageConfiguration = JSON.parse(fs.readFileSync(path.join(extension, "language-configuration.json"), "utf8"));
const increaseIndent = new RegExp(languageConfiguration.indentationRules.increaseIndentPattern);
assert.ok(increaseIndent.test("PUBLIC FUNCTION Calc() AS INTEGER"));
assert.ok(increaseIndent.test("EXPORT CLASS Box"));
assert.ok(increaseIndent.test("IF ready THEN"));
assert.ok(increaseIndent.test("IF ready THEN // stay"));
assert.ok(!increaseIndent.test("IF ready THEN PRINT 1"));
assert.ok(!increaseIndent.test("    IF ready THEN RETURN 1"));
activate({ subscriptions: { push() {} } });
assert.strictEqual(typeof saved, "function");
assert.strictEqual(typeof willSave, "function");
assert.strictEqual(typeof commands["basicnext.check"], "function");
assert.strictEqual(typeof commands["basicnext.statusBarAction"], "function");

(async () => {
  activeEditor = { document: {
    languageId: "basicnext",
    isUntitled: false,
    isDirty: true,
    fileName: "/tmp/example.bn",
    uri: { toString: () => "file:///tmp/example.bn", fsPath: "/tmp/example.bn" },
    save: async () => { saveCount += 1; return true; },
  } };
  await commands["basicnext.run"]();
  await commands["basicnext.buildAndRun"]();
  assert.strictEqual(saveCount, 2);
  assert.match(terminalLines[0], /'bni' 'run' '\/tmp\/example\.bn'/);
  assert.match(terminalLines[1], /'bnc' '\/tmp\/example\.bn' '-o' .* && /);

  configValues.runArgs = ["--trace"];
  terminalLines.length = 0;
  await commands["basicnext.run"]();
  assert.match(terminalLines[0], /'bni' 'run' '--trace' '\/tmp\/example\.bn'/);

  configValues.executable = path.join(toolFolder, "bni");
  terminalLines.length = 0;
  configurationChanged({ affectsConfiguration: (key) => key === "basicnext.executable" });
  await commands["basicnext.buildAndRun"]();
  assert.ok(terminalLines[0].includes(path.join(toolFolder, compilerName)), "bnc beside the configured bni");
  fs.rmSync(toolFolder, { recursive: true, force: true });

  configValues.executable = "/opt/bin/bni";
  configValues.compilerExecutable = "/opt/bin/bnc";
  configValues.modulePath = ["/opt/modules"];
  configValues.runArgs = [];
  configValues.buildArgs = ["--opt", "none"];
  terminalLines.length = 0;
  await commands["basicnext.run"]();
  await commands["basicnext.buildAndRun"]();
  assert.match(terminalLines[0], /'\/opt\/bin\/bni' 'run' '--module-path' '\/opt\/modules' '\/tmp\/example\.bn'/);
  assert.match(terminalLines[1], /'\/opt\/bin\/bnc' '--module-path' '\/opt\/modules' '--opt' 'none' '\/tmp\/example\.bn' '-o' /);
  configValues.executable = "";
  configValues.compilerExecutable = "";
  configValues.modulePath = [];
  configValues.buildArgs = [];

  const savedDocument = activeEditor.document;
  await saved(savedDocument);
  await new Promise((resolve) => setImmediate(resolve));
  assert.strictEqual(calls.length, 0);
  childHandlers.error();
  await saved(savedDocument);
  await new Promise((resolve) => setImmediate(resolve));
  assert.strictEqual(calls.length, 1);

  const manual = [
    "### END",
    "",
    "Only the first word of a closer.",
    "",
    "### END FUNCTION",
    "",
    "Closes a function.",
    "",
    "### FUNCTION",
    "",
    "Declares a function.",
    "",
    "## Diagnostics",
    "",
    "Later.",
  ].join("\n");
  const entries = parseKeywordManual(manual);
  assert.ok(entries.get("END FUNCTION").includes("Closes a function."));
  assert.ok(!entries.get("END FUNCTION").includes("Later"));
  const source = "END FUNCTION\nFUNCTION Start\n";
  assert.ok(keywordPhraseAt(source, 0, entries).includes("Closes a function."));
  assert.ok(keywordPhraseAt(source, 4, entries).includes("Closes a function."));
  assert.ok(keywordPhraseAt(source, source.indexOf("FUNCTION Start"), entries).includes("Declares a function."));

  const names = parseKeywordManual("### END\n\nCloses.\n\n### STEP\n\nIncrement.\n");
  assert.strictEqual(keywordPhraseAt("my_end END_x", 4, names), null);
  assert.strictEqual(keywordPhraseAt("my_end END_x", 8, names), null);
  assert.strictEqual(keywordPhraseAt("step", 1, names), null);
  assert.ok(keywordPhraseAt("STEP", 1, names).includes("Increment."));

  const os = require("os");
  const { EventEmitter } = require("events");
  const storage = fs.mkdtempSync(path.join(os.tmpdir(), "bn-keyword-manual-"));
  const versions = {};
  let downloads = 0;
  const respond = (status, body) => (url, _options, callback) => {
    downloads += 1;
    assert.ok(url instanceof URL);
    assert.strictEqual(url.href, KEYWORD_MANUAL_URL);
    assert.strictEqual(url.protocol, "https:");
    const response = new EventEmitter();
    response.statusCode = status;
    response.headers = {};
    response.resume = () => {};
    process.nextTick(() => {
      callback(response);
      if (body !== undefined) response.emit("data", Buffer.from(body));
      response.emit("end");
    });
    return { on() {}, destroy() {} };
  };
  const context = {
    globalStorageUri: { fsPath: storage },
    globalState: {
      get: (key) => versions[key],
      update: async (key, value) => { versions[key] = value; },
    },
  };
  const savedManual = await installKeywordManual(context, {
    get: respond(200, manual),
    url: KEYWORD_MANUAL_URL,
    version: "0.6.5",
  });
  assert.strictEqual(savedManual, path.join(storage, KEYWORD_MANUAL_FILE));
  assert.strictEqual(downloads, 1);
  assert.ok(fs.readFileSync(savedManual, "utf8").includes("### END FUNCTION"));
  const cached = await installKeywordManual(context, {
    get: respond(200, manual),
    url: KEYWORD_MANUAL_URL,
    version: "0.6.5",
  });
  assert.strictEqual(cached, savedManual);
  assert.strictEqual(downloads, 1);

  const rejected = fs.mkdtempSync(path.join(os.tmpdir(), "bn-keyword-manual-"));
  const missing = await installKeywordManual({
    globalStorageUri: { fsPath: rejected },
    globalState: { get: () => undefined, update: async () => {} },
  }, {
    get: respond(404),
    url: KEYWORD_MANUAL_URL,
    version: "0.6.5",
  });
  assert.strictEqual(missing, null);
  assert.ok(!fs.existsSync(path.join(rejected, KEYWORD_MANUAL_FILE)));
  const insecure = await installKeywordManual({
    globalStorageUri: { fsPath: fs.mkdtempSync(path.join(os.tmpdir(), "bn-keyword-manual-")) },
    globalState: { get: () => undefined, update: async () => {} },
  }, {
    get: () => { throw new Error("non-https URL must not be requested"); },
    url: "http://example.com/21_keywords.md",
    version: "reject-http",
  });
  assert.strictEqual(insecure, null);
  fs.rmSync(storage, { recursive: true, force: true });
  fs.rmSync(rejected, { recursive: true, force: true });

  console.log("Basic Next VS Code extension checks passed");
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
