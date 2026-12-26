// Author: Carlos Quintella
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function moduleLines(text) {
  return String(text ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function firstPath(output) {
  const line = String(output ?? "")
    .split(/\r?\n/)
    .map((item) => item.trim())
    .find((item) => item.length > 0);
  return line || "";
}

function configurationDocument(options) {
  const logo = escapeHtml(options.logoUri || "");
  const csp = escapeHtml(options.cspSource || "");
  const nonce = escapeHtml(options.nonce || "");
  const bni = escapeHtml(options.bni || "");
  const bnc = escapeHtml(options.bnc || "");
  const modules = escapeHtml((options.modules || []).join("\n"));
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${csp} data:; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Basic Next</title>
<style nonce="${nonce}">
  body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); background: var(--vscode-editor-background); margin: 0; padding: 24px; }
  header { display: flex; align-items: center; gap: 16px; margin-bottom: 20px; }
  img { width: 72px; height: 72px; border-radius: 12px; }
  h1 { font-size: 20px; font-weight: 600; margin: 0; }
  p.lead { margin: 4px 0 0; opacity: 0.85; }
  form { max-width: 640px; display: grid; gap: 14px; }
  label { display: grid; gap: 6px; font-weight: 600; }
  input, textarea { font: inherit; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, transparent); padding: 6px 8px; }
  textarea { min-height: 72px; resize: vertical; }
  .actions { display: flex; flex-wrap: wrap; gap: 8px; }
  button { font: inherit; padding: 6px 12px; cursor: pointer; color: var(--vscode-button-foreground); background: var(--vscode-button-background); border: none; }
  button.secondary { color: var(--vscode-button-secondaryForeground); background: var(--vscode-button-secondaryBackground); }
  #status { min-height: 1.2em; }
</style>
</head>
<body>
<header>
  <img src="${logo}" alt="Basic Next">
  <div>
    <h1>Basic Next</h1>
    <p class="lead">Interpreter, compiler, and module directories.</p>
  </div>
</header>
<form id="toolchain">
  <label>bni
    <input id="bni" name="bni" type="text" value="${bni}" placeholder="Path to bni">
  </label>
  <label>bnc
    <input id="bnc" name="bnc" type="text" value="${bnc}" placeholder="Path to bnc">
  </label>
  <label>Module directories
    <textarea id="modules" name="modules" placeholder="One directory per line">${modules}</textarea>
  </label>
  <div class="actions">
    <button type="button" id="detect" class="secondary">Use programs found on this system</button>
    <button type="submit">Save</button>
  </div>
  <p id="status"></p>
</form>
<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  const bni = document.getElementById("bni");
  const bnc = document.getElementById("bnc");
  const modules = document.getElementById("modules");
  const status = document.getElementById("status");
  document.getElementById("toolchain").addEventListener("submit", (event) => {
    event.preventDefault();
    vscode.postMessage({ command: "save", bni: bni.value, bnc: bnc.value, modules: modules.value });
  });
  document.getElementById("detect").addEventListener("click", () => {
    status.textContent = "Looking for bni and bnc…";
    vscode.postMessage({ command: "detect" });
  });
  window.addEventListener("message", (event) => {
    const message = event.data || {};
    if (message.bni) bni.value = message.bni;
    if (message.bnc) bnc.value = message.bnc;
    if (typeof message.status === "string") status.textContent = message.status;
  });
</script>
</body>
</html>`;
}

module.exports = {
  escapeHtml,
  moduleLines,
  firstPath,
  configurationDocument,
};
