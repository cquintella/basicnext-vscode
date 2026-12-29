// Author: Carlos Quintella
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const extension = path.resolve(__dirname, "..");
const bundled = JSON.parse(
  fs.readFileSync(path.join(extension, "syntaxes/basicnext.tmLanguage.json"), "utf8"),
);
const library = bundled;

function walk(node, visit) {
  if (!node || typeof node !== "object") {
    return;
  }
  visit(node);
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) {
      value.forEach((item) => walk(item, visit));
    } else {
      walk(value, visit);
    }
  }
}

function wordTerminals(grammar) {
  const words = new Set();
  walk(grammar, (node) => {
    if (typeof node.match !== "string") {
      return;
    }
    assert.doesNotMatch(node.match, /-INF/, "-INF must not be a lexical terminal");
    const grouped = node.match.match(/\\b\(([^)]+)\)\\b/);
    if (!grouped) {
      return;
    }
    for (const part of grouped[1].split("|")) {
      if (/^[A-Z][A-Z0-9]*$/.test(part)) {
        words.add(part);
      }
    }
  });
  return words;
}

function matchNamed(grammar, name) {
  let pattern;
  walk(grammar, (node) => {
    if (node.name === name && typeof node.match === "string") {
      pattern = node.match;
    }
  });
  assert.ok(pattern, `missing TextMate pattern ${name}`);
  return new RegExp(`^${pattern}$`);
}

const words = wordTerminals(library);
for (const required of ["NAN", "INF", "IF", "PROTECTED", "OVERRIDE", "RELEASE", "EPRINT"]) {
  assert.ok(words.has(required), `${required} must be a TextMate word terminal`);
}
for (const removed of ["PARALLEL", "SYSTEM"]) {
  assert.ok(!words.has(removed), `${removed} must not be a reserved TextMate word terminal`);
}
const modules = matchNamed(library, "support.class.bn");
for (const name of ["BNCompress", "BNCrypto", "BNData", "BNDispatch", "BNFfi", "BNGraphics", "BNJson", "BNLog", "BNMath", "BNPallet", "BNSqlite", "BNString", "BNWeb"]) {
  assert.ok(modules.test(name), `${name} must highlight as a standard module`);
}
assert.ok(!words.has("-INF"));

const decimal = matchNamed(library, "constant.numeric.decimal.bn");
assert.ok(decimal.test("42"));
assert.ok(decimal.test("1_000_000"));
assert.ok(decimal.test("3.14_15"));
assert.ok(decimal.test("1e3"));
assert.ok(decimal.test("1.5e-6"));
assert.ok(decimal.test("2E+3"));
assert.ok(!decimal.test("1."));
assert.ok(!decimal.test(".5"));
assert.ok(!decimal.test("1_"));
assert.ok(!decimal.test("1__0"));

const binary = matchNamed(library, "constant.numeric.binary.bn");
assert.ok(binary.test("0b10"));
assert.ok(binary.test("0B1010_0101"));
assert.ok(!binary.test("0b2"));
assert.ok(!binary.test("0b_1"));

const hex = matchNamed(library, "constant.numeric.hex.bn");
assert.ok(hex.test("0x0F"));
assert.ok(hex.test("0XFF_FF"));
assert.ok(!hex.test("0xGG"));
assert.ok(!hex.test("0x_F"));

const escape = matchNamed(library, "constant.character.escape.bn");
assert.ok(escape.test("\\\""));
assert.ok(escape.test("\\\\"));
assert.ok(escape.test("\\n"));
assert.ok(escape.test("\\t"));
assert.ok(escape.test("\\r"));
assert.ok(!escape.test("\\x"));

const control = matchNamed(library, "keyword.control.conditional.bn");
assert.ok(control.test("IF"));
assert.ok(!control.test("if"));
const fn = matchNamed(library, "storage.type.function.bn");
assert.ok(fn.test("FUNCTION"));
assert.ok(!fn.test("WHILE"));
const wh = matchNamed(library, "keyword.control.loop.while.bn");
assert.ok(wh.test("WHILE"));
assert.ok(!wh.test("FUNCTION"));
const endkw = matchNamed(library, "keyword.control.end.bn");
assert.ok(endkw.test("END"));

for (const block of ["FUNCTION", "WHILE", "IF", "FOR", "CLASS", "STRUCT", "INTERFACE", "CONSTRUCTOR", "DESTRUCTOR"]) {
  const closer = matchNamed(library, `meta.block.end.${block.toLowerCase()}.bn`);
  assert.ok(closer.test(`END ${block}`), `END ${block} must match its closer`);
  assert.ok(closer.test(`END   ${block}`));
}
const { RESERVED_WORDS } = (() => {
  const Module = require("module");
  const load = Module._load;
  Module._load = (request, ...rest) => (request === "vscode" ? {} : load(request, ...rest));
  try {
    return require(path.join(extension, "extension.js"));
  } finally {
    Module._load = load;
  }
})();
for (const word of RESERVED_WORDS) assert.ok(words.has(word), `${word} must be highlighted`);

const lineComment = matchNamed(library, "comment.line.double-slash.bn");
assert.ok(lineComment.test("// comment"));

assert.ok(!control.test("1e3"));
console.log("Basic Next TextMate grammar checks passed");
