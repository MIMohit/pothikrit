#!/usr/bin/env node
"use strict";
// Creates a password hash for the ADMIN_USERS environment variable.
//   node tools/hash-password.js <username>
// Type the password when asked (it is not shown). Prints the JSON entry to paste.
const readline = require("readline");
const { hashPassword } = require("../api/_lib/auth");

const user = process.argv[2];
if (!user || !/^[a-z0-9._-]{2,40}$/i.test(user)) {
  console.error("Usage: node tools/hash-password.js <username>   (letters, numbers, . _ -)");
  process.exit(1);
}
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
rl._writeToOutput = function (s) { if (!rl.muted) rl.output.write(s); };
rl.question("Password for " + user + " (min 12 characters): ", function (pw) {
  rl.close();
  process.stdout.write("\n");
  if (pw.length < 12) { console.error("Use at least 12 characters."); process.exit(1); }
  const entry = {};
  entry[user] = hashPassword(pw);
  console.log("\nAdd this to ADMIN_USERS (merge with other admins inside one {...}):\n");
  console.log(JSON.stringify(entry));
});
rl.muted = true;
