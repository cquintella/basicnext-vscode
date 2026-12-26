// Author: Carlos Quintella
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// Runs inside VS Code, on a profile of its own, and is not part of `npm test`:
//   code --user-data-dir <new folder> --extensions-dir <new folder> \
//     --extensionDevelopmentPath=<this repository> \
//     --extensionTestsPath=<this repository>/test/editor.js
// A breakpoint set before the start stops the program, in the editor itself.
// BN_BNI names the `bni` to use, BN_EDITOR_REPORT the file for the result.

const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const vscode = require("vscode");

const STOP_MILLISECONDS = 30000;
const PROGRAM = "FUNCTION Start() AS VOID\n    LET total AS INTEGER = 41\n    total += 1\n    PRINT total\nEND FUNCTION\n";

function within(what, promise) {
  const late = new Promise((_, reject) => {
    setTimeout(() => reject(new Error(`no ${what}`)), STOP_MILLISECONDS);
  });
  return Promise.race([promise, late]);
}

async function stops() {
  const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "bn-vscode-editor-")));
  const program = path.join(directory, "main.bn");
  fs.writeFileSync(program, PROGRAM);
  const messages = [];
  let stopped;
  const stop = new Promise((resolve) => { stopped = resolve; });
  const tracker = vscode.debug.registerDebugAdapterTrackerFactory("basicnext", {
    createDebugAdapterTracker: () => ({
      onWillReceiveMessage: (message) => messages.push(`> ${message.command}`),
      onDidSendMessage: (message) => {
        messages.push(`< ${message.event ?? message.command}`);
        if (message.event === "stopped") stopped(message.body);
      },
    }),
  });
  const ended = new Promise((resolve) => { vscode.debug.onDidTerminateDebugSession(resolve); });
  try {
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(program));
    const place = new vscode.Location(vscode.Uri.file(program), new vscode.Position(3, 0));
    vscode.debug.addBreakpoints([new vscode.SourceBreakpoint(place)]);
    const started = await vscode.debug.startDebugging(undefined, {
      type: "basicnext", request: "launch", name: "test", program, runtimeExecutable: process.env.BN_BNI,
    });
    assert(started, "the session starts");
    const { reason, threadId } = await within("stop", stop);
    assert.strictEqual(reason, "breakpoint");
    const session = vscode.debug.activeDebugSession;
    const { stackFrames } = await session.customRequest("stackTrace", { threadId });
    assert.strictEqual(stackFrames[0].line, 4);
    await session.customRequest("continue", { threadId });
    await within("end", ended);
    return messages;
  } catch (error) {
    error.message += `\n${messages.join("\n")}`;
    throw error;
  } finally {
    tracker.dispose();
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

async function run() {
  const report = process.env.BN_EDITOR_REPORT;
  try {
    const messages = await stops();
    if (report) fs.writeFileSync(report, `passed\n${messages.join("\n")}\n`);
  } catch (error) {
    if (report) fs.writeFileSync(report, `failed\n${error.message}\n`);
    throw error;
  }
}

module.exports = { run };
