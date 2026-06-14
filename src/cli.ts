#!/usr/bin/env node
import { startClaudeProxy } from "./index.js";

function parseArgs(argv: string[]) {
  const args: Record<string, string> = {};
  for (let i = 2; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith("--") && i + 1 < argv.length) {
      args[arg.slice(2)] = argv[++i];
    }
  }
  return args;
}

const args = parseArgs(process.argv);

startClaudeProxy({
  port: args.port ? Number(args.port) : undefined,
  allowedOrigins: args["allowed-origins"],
  defaultModel: args["default-model"],
  timeout: args.timeout ? Number(args.timeout) : undefined,
});
