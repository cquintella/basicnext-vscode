// Author: Carlos Quintella
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// The adapter the extension gives the editor, driven in the order an editor
// follows: each request waits for the answer to the one before, and the
// breakpoints go after the `initialized` event.

const assert = require("assert");
const cp = require("child_process");
const fs = require("fs");
const Module = require("module");
const os = require("os");
const path = require("path");

const ANSWER_MILLISECONDS = 10000;
const PROGRAM = "FUNCTION Start() AS VOID\n    LET total AS INTEGER = 41\n    total += 1\n    PRINT total\nEND FUNCTION\n";

const extension = path.resolve(__dirname, "..");
const built = path.resolve(extension, "../basicnext/target/debug/bni");
const bni = fs.existsSync(built) ? built : "bni";

/** The descriptor the extension's factory makes for `configuration`. */
function descriptor(configuration) {
  let factory;
  const nothing = { dispose() {} };
  // Everything of the editor but what this test reads does nothing.
  const inert = () => new Proxy(function () {}, {
    get: (_target, key) => (key === "then" ? undefined : key === Symbol.toPrimitive ? () => "" : inert()),
    apply: () => nothing,
    construct: () => ({}),
  });
  const editor = new Proxy({
    debug: {
      registerDebugConfigurationProvider: () => nothing,
      registerDebugAdapterDescriptorFactory: (type, given) => {
        assert.strictEqual(type, "basicnext");
        factory = given;
        return nothing;
      },
    },
    DebugAdapterExecutable: class {
      constructor(command, args, options) { Object.assign(this, { command, args, options }); }
    },
  }, { get: (target, key) => target[key] ?? inert() });
  const load = Module._load;
  Module._load = (request, ...rest) => (request === "vscode" ? editor : load(request, ...rest));
  try {
    require("../extension.js").registerDebugger({ subscriptions: [] });
  } finally {
    Module._load = load;
  }
  return factory.createDebugAdapterDescriptor({ configuration });
}

class Client {
  constructor({ command, args, options }) {
    this.sequence = 0;
    this.buffer = Buffer.alloc(0);
    this.messages = [];
    this.waiting = [];
    this.adapter = cp.spawn(command, args, { ...options, stdio: ["pipe", "pipe", "inherit"] });
    this.ended = new Promise((resolve) => this.adapter.on("close", resolve));
    this.adapter.stdout.on("data", (data) => this.read(data));
  }

  read(data) {
    this.buffer = Buffer.concat([this.buffer, data]);
    for (;;) {
      const boundary = this.buffer.indexOf("\r\n\r\n");
      if (boundary < 0) return;
      const length = Number(this.buffer.subarray(0, boundary).toString().match(/Content-Length: (\d+)/i)[1]);
      const start = boundary + 4;
      if (this.buffer.length < start + length) return;
      this.messages.push(JSON.parse(this.buffer.subarray(start, start + length).toString()));
      this.buffer = this.buffer.subarray(start + length);
      this.waiting = this.waiting.filter((look) => !look());
    }
  }

  /** The first message that `matches`, now or later. */
  message(what, matches) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`no ${what}`)), ANSWER_MILLISECONDS);
      const look = () => {
        const index = this.messages.findIndex(matches);
        if (index < 0) return false;
        clearTimeout(timer);
        resolve(this.messages.splice(index, 1)[0]);
        return true;
      };
      if (!look()) this.waiting.push(look);
    });
  }

  event(name) {
    return this.message(`${name} event`, (item) => item.type === "event" && item.event === name);
  }

  async request(command, args) {
    const seq = ++this.sequence;
    const body = Buffer.from(JSON.stringify({ seq, type: "request", command, arguments: args }));
    this.adapter.stdin.write(`Content-Length: ${body.length}\r\n\r\n`);
    this.adapter.stdin.write(body);
    const answer = await this.message(`answer to ${command}`, (item) => item.request_seq === seq);
    assert(answer.success, `${command}: ${answer.message}`);
    return answer.body;
  }
}

async function main() {
  const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "bn-vscode-debug-")));
  const program = path.join(directory, "main.bn");
  fs.writeFileSync(program, PROGRAM);
  const adapter = descriptor({ runtimeExecutable: bni, cwd: directory, program });
  assert.deepStrictEqual([adapter.command, adapter.args, adapter.options], [bni, ["dap"], { cwd: directory }]);
  const client = new Client(adapter);
  try {
    const capabilities = await client.request("initialize", { adapterID: "basicnext" });
    assert.strictEqual(capabilities.supportsConfigurationDoneRequest, true);
    await client.request("launch", { program });
    await client.event("initialized");
    const { breakpoints } = await client.request("setBreakpoints", { source: { path: program }, breakpoints: [{ line: 4 }] });
    assert.strictEqual(breakpoints[0].verified, true);
    await client.request("setExceptionBreakpoints", { filters: [] });
    await client.request("configurationDone", {});
    const { body: stop } = await client.event("stopped");
    assert.strictEqual(stop.reason, "breakpoint");
    const { stackFrames } = await client.request("stackTrace", { threadId: stop.threadId });
    assert.strictEqual(stackFrames[0].line, 4);
    const { result } = await client.request("evaluate", { expression: "total", frameId: stackFrames[0].id });
    assert.strictEqual(result, "42 AS INT32");
    await client.request("continue", { threadId: stop.threadId });
    await client.event("terminated");
    await client.request("disconnect", {});
    await client.ended;
  } finally {
    client.adapter.kill();
    fs.rmSync(directory, { recursive: true, force: true });
  }
  console.log("Basic Next debug adapter checks passed");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
