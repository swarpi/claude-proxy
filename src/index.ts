import { createServer, type Server, type IncomingMessage, type ServerResponse } from "node:http";
import { spawn } from "node:child_process";

export interface ProxyOptions {
  port?: number;
  allowedOrigins?: string;
  defaultModel?: string;
  timeout?: number;
}

interface Message {
  role: "user" | "assistant";
  content: string;
}

interface RequestBody {
  messages: Message[];
  system?: string;
  model?: string;
  max_tokens?: number;
}

const defaults: Required<ProxyOptions> = {
  port: 3456,
  allowedOrigins: "*",
  defaultModel: "sonnet",
  timeout: 120_000,
};

function buildPrompt(data: RequestBody): string {
  if (data.messages.length === 1) {
    return data.messages[0].content;
  }
  return data.messages
    .map((m) => `${m.role === "user" ? "Human" : "Assistant"}: ${m.content}`)
    .join("\n\n");
}

function handleRequest(
  req: IncomingMessage,
  res: ServerResponse,
  opts: Required<ProxyOptions>,
): void {
  res.setHeader("Access-Control-Allow-Origin", opts.allowedOrigins);
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, x-api-key, anthropic-version, anthropic-dangerous-allow-browser",
  );

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method !== "POST" || req.url !== "/v1/messages") {
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: { message: "Not found" } }));
    return;
  }

  let body = "";
  req.on("data", (chunk: Buffer) => (body += chunk));
  req.on("end", () => {
    try {
      const data = JSON.parse(body) as RequestBody;
      const prompt = buildPrompt(data);
      const model = data.model ?? opts.defaultModel;
      const args = ["-p", prompt, "--output-format", "text", "--model", model];

      if (data.system) {
        args.push("--system-prompt", data.system);
      }

      console.log(`→ claude -p "${prompt.substring(0, 80)}..." (model: ${model})`);

      const child = spawn("claude", args, {
        stdio: ["ignore", "pipe", "pipe"],
        timeout: opts.timeout,
      });

      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (chunk: Buffer) => (stdout += chunk));
      child.stderr.on("data", (chunk: Buffer) => (stderr += chunk));

      child.on("close", (code) => {
        if (code !== 0) {
          console.error(`  ✗ exit ${code}: ${stderr.substring(0, 200)}`);
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              error: { message: stderr.trim() || `Process exited with code ${code}` },
            }),
          );
          return;
        }

        const text = stdout.trim();
        console.log(`  ✓ ${text.substring(0, 80)}${text.length > 80 ? "..." : ""}`);

        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            content: [{ type: "text", text }],
            model,
            role: "assistant",
          }),
        );
      });

      child.on("error", (err) => {
        console.error(`  ✗ spawn error: ${err.message}`);
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { message: err.message } }));
      });
    } catch {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { message: "Invalid JSON" } }));
    }
  });
}

export function createClaudeProxy(options: ProxyOptions = {}): Server {
  const opts = { ...defaults, ...options };
  return createServer((req, res) => handleRequest(req, res, opts));
}

export function startClaudeProxy(options: ProxyOptions = {}): Server {
  const opts = { ...defaults, ...options };
  const server = createClaudeProxy(opts);

  server.listen(opts.port, () => {
    console.log(`claude-proxy listening on http://localhost:${opts.port}`);
    console.log(`Routes: POST /v1/messages → claude -p`);
    console.log(`Press Ctrl+C to stop\n`);
  });

  return server;
}
