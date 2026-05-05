"use strict";

const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, "public");
const RUNTIME_DIR = path.join(ROOT, ".runtime");
const LOG_DIR = path.join(ROOT, "logs");
const WORKSPACES_FILE = path.join(RUNTIME_DIR, "workspaces.json");

fs.mkdirSync(RUNTIME_DIR, { recursive: true });
fs.mkdirSync(LOG_DIR, { recursive: true });

const PORT = Number(process.env.PORT || 3147);
const HOST = process.env.BIND_HOST || "127.0.0.1";
const ACCESS_TOKEN = process.env.CODEX_REMOTE_TOKEN || "";
const CODEX_BIN = process.env.CODEX_BIN || "codex";
const CODEX_CWD = process.env.CODEX_CWD || ROOT;
const CODEX_DISABLE_APPS = process.env.CODEX_DISABLE_APPS !== "0";
const DEFAULT_MODEL = process.env.CODEX_MODEL || "";
const DEFAULT_EFFORT = process.env.CODEX_REASONING_EFFORT || "";
const SESSION_SECRET = crypto.randomBytes(32).toString("hex");
const CLIENT_TITLE = "Codex Remote Local";
const REASONING_EFFORTS = new Set(["", "none", "minimal", "low", "medium", "high", "xhigh"]);

if (!ACCESS_TOKEN || ACCESS_TOKEN.length < 12) {
  console.error("CODEX_REMOTE_TOKEN must be set and should be at least 12 characters.");
  process.exit(2);
}

const state = {
  ready: false,
  initialized: false,
  threadId: null,
  turnId: null,
  active: false,
  lastError: null,
  events: [],
  approvals: new Map(),
  latestDiff: "",
  commandLogs: [],
  appServerPid: null,
  startedAt: new Date().toISOString(),
  settings: {
    cwd: path.resolve(CODEX_CWD),
    model: DEFAULT_MODEL,
    effort: REASONING_EFFORTS.has(DEFAULT_EFFORT) ? DEFAULT_EFFORT : "",
  },
  models: [],
  threads: [],
  currentThread: null,
  currentTurns: [],
  workspaces: [],
};

const sseClients = new Set();
const pending = new Map();
let nextId = 1;
let app = null;
let readBuffer = "";

const appLog = fs.createWriteStream(path.join(LOG_DIR, "app-server.stderr.log"), { flags: "a" });
const serverLog = fs.createWriteStream(path.join(LOG_DIR, "server.log"), { flags: "a" });

function log(line) {
  const text = `[${new Date().toISOString()}] ${line}\n`;
  serverLog.write(text);
  console.log(text.trimEnd());
}

function event(method, params = {}) {
  const item = { ts: new Date().toISOString(), method, params };
  state.events.push(item);
  if (state.events.length > 500) state.events.shift();
  broadcast("event", item);
}

function broadcast(type, payload) {
  const body = `event: ${type}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of sseClients) res.write(body);
}

function sessionValue() {
  return crypto.createHash("sha256").update(`${ACCESS_TOKEN}:${SESSION_SECRET}`).digest("base64url");
}

function safeEqual(a, b) {
  const ab = Buffer.from(String(a || ""));
  const bb = Buffer.from(String(b || ""));
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie || "";
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i > -1) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function isAuthorized(req) {
  const auth = req.headers.authorization || "";
  const bearer = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  const headerToken = req.headers["x-codex-remote-token"] || "";
  const cookie = parseCookies(req).codex_remote_session || "";
  return safeEqual(bearer, ACCESS_TOKEN) ||
    safeEqual(headerToken, ACCESS_TOKEN) ||
    safeEqual(cookie, sessionValue());
}

function writeJson(res, status, obj) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(JSON.stringify(obj));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", chunk => {
      body += chunk;
      if (body.length > 2_000_000) {
        reject(new Error("Request body too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      if (!body) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch (err) {
        reject(err);
      }
    });
  });
}

function sendRpc(method, params) {
  if (!app || app.killed) return Promise.reject(new Error("codex app-server is not running"));
  const id = nextId++;
  const msg = { id, method, params };
  const p = new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, method, startedAt: Date.now() });
    setTimeout(() => {
      if (pending.has(id)) {
        pending.delete(id);
        reject(new Error(`JSON-RPC request timed out: ${method}`));
      }
    }, 120_000).unref();
  });
  app.stdin.write(`${JSON.stringify(msg)}\n`);
  return p;
}

function notifyRpc(method, params) {
  if (!app || app.killed) return;
  app.stdin.write(`${JSON.stringify({ method, params })}\n`);
}

function respondRpc(id, result) {
  if (!app || app.killed) throw new Error("codex app-server is not running");
  app.stdin.write(`${JSON.stringify({ id, result })}\n`);
}

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function loadWorkspaces() {
  try {
    const raw = fs.readFileSync(WORKSPACES_FILE, "utf8");
    const data = JSON.parse(raw);
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

function saveWorkspaces() {
  fs.writeFileSync(WORKSPACES_FILE, JSON.stringify(state.workspaces, null, 2), "utf8");
}

function dedupeWorkspaces(items) {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    if (!item || seen.has(item)) continue;
    seen.add(item);
    out.push(item);
  }
  return out;
}

function resetLiveViews() {
  state.latestDiff = "";
  state.commandLogs = [];
}

function rebuildDerivedViewsFromTurns(turns) {
  resetLiveViews();
  for (const turn of turns || []) {
    for (const item of turn.items || []) {
      if (item.type === "commandExecution") {
        state.commandLogs.push({
          id: item.id,
          status: item.status,
          command: item.command,
          cwd: item.cwd,
          output: item.output || item.formattedOutput || "",
          updatedAt: new Date().toISOString(),
        });
      }
      if (item.type === "fileChange" && Array.isArray(item.changes) && item.changes.length) {
        state.latestDiff = item.changes.map(change => change.diff || "").filter(Boolean).join("\n\n");
      }
    }
  }
  if (state.commandLogs.length > 100) state.commandLogs = state.commandLogs.slice(-100);
}

function sortThreads(threads) {
  return [...threads].sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
}

function normalizeThreadSummary(thread) {
  return {
    id: thread.id,
    name: thread.name || "",
    preview: thread.preview || "",
    cwd: thread.cwd || "",
    updatedAt: thread.updatedAt || null,
    createdAt: thread.createdAt || null,
    status: thread.status || null,
    modelProvider: thread.modelProvider || "",
    source: thread.source || "",
    ephemeral: Boolean(thread.ephemeral),
  };
}

function resolveWorkDir(input) {
  const raw = String(input || "").trim();
  if (!raw) throw new Error("cwd is required");
  const resolved = path.resolve(raw);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    throw new Error(`cwd must be an existing directory: ${resolved}`);
  }
  return fs.realpathSync(resolved);
}

function ensureWorkspace(pathValue) {
  const resolved = resolveWorkDir(pathValue);
  state.workspaces = dedupeWorkspaces([resolved, ...state.workspaces]);
  saveWorkspaces();
  broadcast("workspaces", state.workspaces);
  return resolved;
}

function initWorkspaces() {
  const loaded = loadWorkspaces().filter(item => {
    try {
      return fs.existsSync(item) && fs.statSync(item).isDirectory();
    } catch {
      return false;
    }
  });
  state.workspaces = dedupeWorkspaces([state.settings.cwd, ...loaded]);
  saveWorkspaces();
}

function listDriveRoots() {
  const roots = [];
  for (let code = 67; code <= 90; code++) {
    const root = `${String.fromCharCode(code)}:\\`;
    try {
      if (fs.existsSync(root)) roots.push(root);
    } catch {}
  }
  return roots;
}

function defaultBrowseRoot() {
  return fs.existsSync(os.homedir()) ? os.homedir() : (listDriveRoots()[0] || state.settings.cwd);
}

function browseDirectory(inputPath) {
  const target = inputPath ? resolveWorkDir(inputPath) : defaultBrowseRoot();
  const entries = fs.readdirSync(target, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => {
      const fullPath = path.join(target, entry.name);
      return {
        name: entry.name,
        path: fullPath,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "zh-CN", { sensitivity: "base" }));
  const parsed = path.parse(target);
  const parent = target !== parsed.root ? path.dirname(target) : null;
  return {
    path: target,
    parent,
    roots: listDriveRoots(),
    entries,
  };
}

function createDirectory(parentPath, name) {
  const parent = parentPath ? resolveWorkDir(parentPath) : defaultBrowseRoot();
  const folderName = String(name || "").trim();
  if (!folderName) throw new Error("folder name is required");
  if (folderName.includes("/") || folderName.includes("\\") || folderName === "." || folderName === "..") {
    throw new Error("folder name must not contain path separators");
  }
  const target = path.join(parent, folderName);
  const resolvedParent = path.resolve(parent);
  const resolvedTarget = path.resolve(target);
  if (!resolvedTarget.startsWith(resolvedParent + path.sep)) throw new Error("invalid folder path");
  fs.mkdirSync(resolvedTarget, { recursive: false });
  return browseDirectory(resolvedTarget);
}

function sanitizeUploadName(name) {
  const fileName = path.basename(String(name || "").trim());
  if (!fileName || fileName === "." || fileName === "..") throw new Error("filename is required");
  return fileName.replace(/[<>:"/\\|?*\x00-\x1F]/g, "_");
}

function saveUploadedFile(input) {
  const cwd = input.cwd ? resolveWorkDir(input.cwd) : state.settings.cwd;
  const fileName = sanitizeUploadName(input.name);
  const base64 = String(input.contentBase64 || "");
  if (!base64) throw new Error("file content is required");
  const bytes = Buffer.from(base64, "base64");
  const maxBytes = 12 * 1024 * 1024;
  if (bytes.length > maxBytes) throw new Error("file is too large; max 12MB");
  const target = path.resolve(cwd, fileName);
  const resolvedCwd = path.resolve(cwd);
  if (!target.startsWith(resolvedCwd + path.sep)) throw new Error("invalid upload path");
  fs.writeFileSync(target, bytes, { flag: "wx" });
  return { path: target, name: fileName, size: bytes.length };
}

function normalizeSettings(input) {
  const next = { ...state.settings };
  if (Object.prototype.hasOwnProperty.call(input, "cwd") && input.cwd !== undefined) next.cwd = ensureWorkspace(input.cwd);
  if (Object.prototype.hasOwnProperty.call(input, "model") && input.model !== undefined) next.model = String(input.model || "").trim();
  if (Object.prototype.hasOwnProperty.call(input, "effort") && input.effort !== undefined) {
    const effort = String(input.effort || "").trim();
    if (!REASONING_EFFORTS.has(effort)) throw new Error(`invalid reasoning effort: ${effort}`);
    next.effort = effort;
  }
  return next;
}

async function refreshModels() {
  const result = await sendRpc("model/list", { includeHidden: false, limit: 100 });
  state.models = result.data || [];
  broadcast("models", state.models);
  return state.models;
}

async function refreshThreads() {
  const result = await sendRpc("thread/list", {
    cwd: state.settings.cwd,
    archived: false,
    limit: 50,
    sortKey: "updated_at",
    sortDirection: "desc",
  });
  state.threads = sortThreads((result.data || []).map(normalizeThreadSummary));
  broadcast("threads", state.threads);
  return state.threads;
}

async function loadThreadData(threadId) {
  const result = await sendRpc("thread/read", {
    threadId,
    includeTurns: true,
  });
  return result.thread;
}

async function setCurrentThread(thread) {
  state.threadId = thread.id;
  state.currentThread = normalizeThreadSummary(thread);
  state.currentTurns = clone(thread.turns || []);
  rebuildDerivedViewsFromTurns(state.currentTurns);
  state.settings.cwd = thread.cwd ? ensureWorkspace(thread.cwd) : state.settings.cwd;
  broadcast("thread", { thread: state.currentThread, turns: state.currentTurns });
}

async function resumeThread(threadId) {
  const result = await sendRpc("thread/resume", {
    threadId,
    cwd: state.settings.cwd,
    model: state.settings.model || null,
    excludeTurns: false,
  });
  if (result.reasoningEffort && REASONING_EFFORTS.has(result.reasoningEffort)) {
    state.settings.effort = result.reasoningEffort;
  }
  if (result.model) state.settings.model = result.model;
  if (result.cwd) state.settings.cwd = result.cwd;
  await setCurrentThread(result.thread);
  await refreshThreads();
  return result.thread;
}

async function createThread() {
  const params = {
    cwd: state.settings.cwd,
    ephemeral: false,
    sessionStartSource: "clear",
  };
  if (state.settings.model) params.model = state.settings.model;
  const result = await sendRpc("thread/start", params);
  await setCurrentThread(result.thread);
  await refreshThreads();
  return result.thread;
}

async function ensureActiveThread() {
  const threads = await refreshThreads();
  if (state.threadId && threads.some(thread => thread.id === state.threadId)) {
    const thread = await loadThreadData(state.threadId);
    await setCurrentThread(thread);
    return thread;
  }
  if (threads.length > 0) return resumeThread(threads[0].id);
  return createThread();
}

function indexCommandItem(item) {
  if (!item || item.type !== "commandExecution") return;
  const existing = state.commandLogs.find(x => x.id === item.id);
  const entry = {
    id: item.id,
    status: item.status,
    command: item.command,
    cwd: item.cwd,
    output: item.output || item.formattedOutput || "",
    updatedAt: new Date().toISOString(),
  };
  if (existing) Object.assign(existing, entry);
  else state.commandLogs.push(entry);
  if (state.commandLogs.length > 100) state.commandLogs.shift();
  broadcast("commands", state.commandLogs);
}

async function refreshActiveThreadView() {
  if (!state.threadId) return null;
  const thread = await loadThreadData(state.threadId);
  await setCurrentThread(thread);
  await refreshThreads();
  return thread;
}

function handleRpcMessage(msg) {
  if (Object.prototype.hasOwnProperty.call(msg, "id") && !msg.method) {
    const entry = pending.get(msg.id);
    if (!entry) return;
    pending.delete(msg.id);
    if (msg.error) entry.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
    else entry.resolve(msg.result);
    return;
  }

  if (Object.prototype.hasOwnProperty.call(msg, "id") && msg.method) {
    const request = {
      requestId: msg.id,
      method: msg.method,
      params: msg.params || {},
      ts: new Date().toISOString(),
    };
    state.approvals.set(String(msg.id), request);
    event(msg.method, { ...request.params, requestId: request.requestId });
    broadcast("approval", request);
    return;
  }

  if (!msg.method) return;
  const params = msg.params || {};
  if (msg.method === "thread/started") {
    state.threadId = params.thread?.id || state.threadId;
  } else if (msg.method === "turn/started") {
    state.active = true;
    state.turnId = params.turn?.id || state.turnId;
  } else if (msg.method === "turn/completed") {
    state.active = false;
    state.turnId = params.turn?.id || state.turnId;
    refreshActiveThreadView().catch(err => event("bridge/threadRefreshFailed", { error: err.message }));
  } else if (msg.method === "turn/diff/updated") {
    state.latestDiff = params.diff || "";
    broadcast("diff", { diff: state.latestDiff, ts: new Date().toISOString() });
  } else if (msg.method === "item/started" || msg.method === "item/completed") {
    indexCommandItem(params.item);
  } else if (msg.method === "serverRequest/resolved") {
    if (params.requestId !== undefined) state.approvals.delete(String(params.requestId));
    broadcast("approvalResolved", params);
  }
  event(msg.method, params);
}

async function startAppServer() {
  log(`Starting codex app-server via ${CODEX_BIN}`);
  const args = ["app-server"];
  if (CODEX_DISABLE_APPS) args.push("--disable", "apps");
  args.push("--listen", "stdio://");
  app = spawn(CODEX_BIN, args, {
    cwd: state.settings.cwd,
    stdio: ["pipe", "pipe", "pipe"],
    env: {
      ...process.env,
      LOG_FORMAT: process.env.LOG_FORMAT || "json",
    },
    windowsHide: true,
  });
  state.appServerPid = app.pid;
  fs.writeFileSync(path.join(RUNTIME_DIR, "codex-app-server.pid"), String(app.pid || ""), "utf8");
  event("bridge/appServerStarted", { pid: app.pid, bin: CODEX_BIN, cwd: state.settings.cwd, args });

  app.stdout.on("data", chunk => {
    readBuffer += chunk.toString("utf8");
    for (;;) {
      const idx = readBuffer.indexOf("\n");
      if (idx < 0) break;
      const line = readBuffer.slice(0, idx).trim();
      readBuffer = readBuffer.slice(idx + 1);
      if (!line) continue;
      try {
        handleRpcMessage(JSON.parse(line));
      } catch (err) {
        event("bridge/parseError", { error: err.message, line });
      }
    }
  });

  app.stderr.on("data", chunk => {
    const text = chunk.toString("utf8");
    appLog.write(text);
    broadcast("stderr", { ts: new Date().toISOString(), text });
  });

  app.on("error", err => {
    state.lastError = err.message;
    state.ready = false;
    event("bridge/appServerError", { error: err.message });
  });

  app.on("exit", (code, signal) => {
    state.ready = false;
    state.active = false;
    state.lastError = `app-server exited code=${code} signal=${signal}`;
    event("bridge/appServerExited", { code, signal });
  });

  const init = await sendRpc("initialize", {
    clientInfo: {
      name: "codex-remote-local",
      title: CLIENT_TITLE,
      version: "0.2.0",
    },
    capabilities: {
      experimentalApi: true,
    },
  });
  state.initialized = true;
  event("bridge/initialized", init);
  notifyRpc("initialized", {});
  await refreshModels();
  initWorkspaces();
  await ensureActiveThread();
  state.ready = true;
  event("bridge/threadReady", { threadId: state.threadId, persistent: true });
}

async function startTurn(prompt, overrides = {}) {
  if (!state.threadId) throw new Error("Thread is not ready yet");
  const turnSettings = normalizeSettings(overrides);
  state.settings = turnSettings;
  const params = {
    threadId: state.threadId,
    input: [{ type: "text", text: prompt }],
    cwd: turnSettings.cwd,
    approvalPolicy: "on-request",
    sandboxPolicy: {
      type: "workspaceWrite",
      writableRoots: [turnSettings.cwd],
      networkAccess: false,
    },
  };
  if (turnSettings.model) params.model = turnSettings.model;
  if (turnSettings.effort) params.effort = turnSettings.effort;
  const result = await sendRpc("turn/start", params);
  state.turnId = result.turn?.id || state.turnId;
  state.active = true;
  return result;
}

function staticPath(urlPath) {
  const raw = urlPath === "/" ? "/index.html" : urlPath;
  const decoded = decodeURIComponent(raw.split("?")[0]);
  const full = path.normalize(path.join(PUBLIC_DIR, decoded));
  if (!full.startsWith(PUBLIC_DIR)) return null;
  return full;
}

function contentType(file) {
  if (file.endsWith(".html")) return "text/html; charset=utf-8";
  if (file.endsWith(".css")) return "text/css; charset=utf-8";
  if (file.endsWith(".js")) return "application/javascript; charset=utf-8";
  if (file.endsWith(".svg")) return "image/svg+xml";
  return "application/octet-stream";
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.url === "/api/login" && req.method === "POST") {
      const body = await readJson(req);
      if (!safeEqual(body.token || "", ACCESS_TOKEN)) return writeJson(res, 401, { ok: false });
      res.writeHead(204, {
        "set-cookie": `codex_remote_session=${encodeURIComponent(sessionValue())}; HttpOnly; SameSite=Strict; Path=/`,
        "cache-control": "no-store",
      });
      return res.end();
    }

    if (req.url === "/health") {
      return writeJson(res, 200, { ok: true, host: HOST, port: PORT, ready: state.ready });
    }

    if (!isAuthorized(req)) {
      if (req.url.startsWith("/api/")) return writeJson(res, 401, { error: "unauthorized" });
      const file = path.join(PUBLIC_DIR, "login.html");
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      return fs.createReadStream(file).pipe(res);
    }

    if (req.url === "/api/events") {
      res.writeHead(200, {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-store",
        "connection": "keep-alive",
      });
      sseClients.add(res);
      res.write(`event: snapshot\ndata: ${JSON.stringify(snapshot())}\n\n`);
      req.on("close", () => sseClients.delete(res));
      return;
    }

    if (req.url === "/api/status") return writeJson(res, 200, snapshot());

    if (req.url === "/api/settings" && req.method === "POST") {
      const body = await readJson(req);
      const previousCwd = state.settings.cwd;
      state.settings = normalizeSettings(body);
      await refreshThreads();
      if (state.settings.cwd !== previousCwd) {
        if (state.threads.length > 0) await resumeThread(state.threads[0].id);
        else await createThread();
      }
      event("bridge/settingsUpdated", state.settings);
      return writeJson(res, 200, { ok: true, settings: state.settings, threads: state.threads });
    }

    if (req.url === "/api/models") {
      if (!state.models.length && state.ready) {
        try { await refreshModels(); } catch (err) { event("bridge/modelListFailed", { error: err.message }); }
      }
      return writeJson(res, 200, { data: state.models });
    }

    if (req.url === "/api/workspaces") {
      return writeJson(res, 200, { data: state.workspaces, current: state.settings.cwd });
    }

    if (req.url === "/api/workspaces/add" && req.method === "POST") {
      const body = await readJson(req);
      const workspace = ensureWorkspace(body.path);
      return writeJson(res, 200, { ok: true, path: workspace, data: state.workspaces });
    }

    if (req.url === "/api/fs/browse" && req.method === "POST") {
      const body = await readJson(req);
      const result = browseDirectory(body.path);
      return writeJson(res, 200, result);
    }

    if (req.url === "/api/fs/mkdir" && req.method === "POST") {
      const body = await readJson(req);
      const result = createDirectory(body.parent, body.name);
      return writeJson(res, 200, result);
    }

    if (req.url === "/api/files/upload" && req.method === "POST") {
      const body = await readJson(req);
      const files = Array.isArray(body.files) ? body.files : [];
      if (!files.length) return writeJson(res, 400, { error: "files are required" });
      const saved = files.map(file => saveUploadedFile({ ...file, cwd: body.cwd }));
      event("bridge/filesUploaded", { files: saved });
      return writeJson(res, 200, { ok: true, files: saved });
    }

    if (req.url === "/api/threads") {
      if (state.ready) await refreshThreads();
      return writeJson(res, 200, { data: state.threads, activeThreadId: state.threadId });
    }

    if (req.url === "/api/thread/new" && req.method === "POST") {
      const thread = await createThread();
      return writeJson(res, 200, { ok: true, thread });
    }

    if (req.url === "/api/thread/select" && req.method === "POST") {
      const body = await readJson(req);
      const threadId = String(body.threadId || "").trim();
      if (!threadId) return writeJson(res, 400, { error: "threadId is required" });
      const thread = await resumeThread(threadId);
      return writeJson(res, 200, { ok: true, thread });
    }

    if (req.url === "/api/prompt" && req.method === "POST") {
      const body = await readJson(req);
      const prompt = String(body.prompt || "").trim();
      if (!prompt) return writeJson(res, 400, { error: "prompt is required" });
      const result = await startTurn(prompt, {
        cwd: body.cwd,
        model: body.model,
        effort: body.effort,
      });
      return writeJson(res, 200, { ok: true, result });
    }

    if (req.url === "/api/approval" && req.method === "POST") {
      const body = await readJson(req);
      const requestId = String(body.requestId || "");
      const decision = body.decision || "decline";
      if (!state.approvals.has(requestId)) return writeJson(res, 404, { error: "approval request not found" });
      respondRpc(Number(requestId), { decision });
      state.approvals.delete(requestId);
      return writeJson(res, 200, { ok: true });
    }

    if (req.url === "/api/interrupt" && req.method === "POST") {
      if (!state.threadId || !state.turnId) return writeJson(res, 400, { error: "no active turn" });
      const result = await sendRpc("turn/interrupt", { threadId: state.threadId, turnId: state.turnId });
      return writeJson(res, 200, { ok: true, result });
    }

    const file = staticPath(req.url);
    if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) return writeJson(res, 404, { error: "not found" });
    res.writeHead(200, { "content-type": contentType(file), "cache-control": "no-store" });
    return fs.createReadStream(file).pipe(res);
  } catch (err) {
    state.lastError = err.message;
    event("bridge/httpError", { error: err.message });
    return writeJson(res, 500, { error: err.message });
  }
});

function snapshot() {
  return {
    ready: state.ready,
    initialized: state.initialized,
    threadId: state.threadId,
    turnId: state.turnId,
    active: state.active,
    lastError: state.lastError,
    latestDiff: state.latestDiff,
    commandLogs: state.commandLogs,
    approvals: Array.from(state.approvals.values()),
    events: state.events,
    appServerPid: state.appServerPid,
    host: HOST,
    port: PORT,
    startedAt: state.startedAt,
    cwd: state.settings.cwd,
    settings: state.settings,
    models: state.models,
    threads: state.threads,
    currentThread: state.currentThread,
    currentTurns: state.currentTurns,
    workspaces: state.workspaces,
    node: process.version,
    platform: `${os.platform()} ${os.release()}`,
  };
}

function shutdown() {
  log("Shutting down");
  try {
    if (app && !app.killed) app.kill();
  } catch {}
  try {
    fs.rmSync(path.join(RUNTIME_DIR, "server.pid"), { force: true });
    fs.rmSync(path.join(RUNTIME_DIR, "codex-app-server.pid"), { force: true });
  } catch {}
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

server.on("error", err => {
  state.lastError = err.message;
  console.error(err);
  process.exit(1);
});

server.listen(PORT, HOST, async () => {
  fs.writeFileSync(path.join(RUNTIME_DIR, "server.pid"), String(process.pid), "utf8");
  log(`Web UI listening on http://${HOST}:${PORT}`);
  try {
    await startAppServer();
  } catch (err) {
    state.lastError = err.message;
    event("bridge/startFailed", { error: err.message });
    log(`Failed to start app-server: ${err.stack || err.message}`);
  }
});
