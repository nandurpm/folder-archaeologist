/*
 * ============================================================
 * FILE: run-local.mjs
 * PURPOSE: Normalizes local launcher arguments and starts the appropriate Folder Archaeologist command or development server.
 * ============================================================
 */

import { spawn } from "node:child_process";

const args = process.argv.slice(2);
const command = args[0] ?? "--help";
const portAt = args.findIndex(argument => argument === "--port" || argument.startsWith("--port="));
const suppliedPort = args.find(argument => argument.startsWith("--port="))?.split("=")[1] ?? (portAt >= 0 ? args[portAt + 1] : undefined);
const port = suppliedPort ?? process.env.PORT;
if (port && (!Number.isInteger(Number(port)) || Number(port) < 1 || Number(port) > 65535)) throw new Error("Provide a valid port with --port=4040 or PORT=4040.");
const child = spawn(process.execPath, ["src/cli.mjs", command, ...args.slice(1)], { stdio: "inherit", env: { ...process.env, ...(port ? { PORT: port } : {}) } });
child.on("exit", code => process.exit(code ?? 0));
