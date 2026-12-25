#!/usr/bin/env node
/* Kept in plain old JavaScript, so that an old Node gets the message below and not a syntax error. */
var needed = [22, 23, 4]
var have = process.versions.node.split(".").map(Number)
var at = [0, 1, 2].filter(function (i) { return have[i] !== needed[i] })[0]
if (at !== undefined && have[at] < needed[at]) {
  console.error("\n  Splay needs Node " + needed.join(".") + " or newer, and this is Node " + process.versions.node + ".\n  Install the current one from https://nodejs.org, or run `nvm install --lts`, then try again.\n")
  process.exit(1)
}
var main = require("node:path").join(__dirname, "../dist/main.js")
if (!require("node:fs").existsSync(main)) {
  console.error("\n  Splay isn't built yet. Run `node build.mjs` in " + require("node:path").join(__dirname, "..") + ", then try again.\n")
  process.exit(1)
}
import(require("node:url").pathToFileURL(main).href).then(function (splay) { return splay.main(process.argv.slice(2)) })
