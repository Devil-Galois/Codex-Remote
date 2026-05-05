const $ = (id) => document.getElementById(id);

const els = {
  appShell: $("appShell"),
  drawerBackdrop: $("drawerBackdrop"),
  sheetBackdrop: $("sheetBackdrop"),
  browserBackdrop: $("browserBackdrop"),
  settingsSheet: $("settingsSheet"),
  modelPanel: $("modelPanel"),
  effortPanel: $("effortPanel"),
  browserModal: $("browserModal"),
  browserPath: $("browserPath"),
  browserEntries: $("browserEntries"),
  browserRoots: $("browserRoots"),
  newFolderName: $("newFolderName"),
  status: $("status"),
  runState: $("runState"),
  messages: $("messages"),
  scrollSlider: $("scrollSlider"),
  eventLog: $("eventLog"),
  diffText: $("diffText"),
  approvalList: $("approvalList"),
  approvalCount: $("approvalCount"),
  commandList: $("commandList"),
  prompt: $("prompt"),
  fileInput: $("fileInput"),
  cwdInput: $("cwdInput"),
  modelSelect: $("modelSelect"),
  effortSelect: $("effortSelect"),
  workspaceList: $("workspaceList"),
  workspaceCount: $("workspaceCount"),
  threadList: $("threadList"),
  threadCount: $("threadCount"),
  workspacePath: $("workspacePath"),
  threadTitle: $("threadTitle"),
  currentThreadMeta: $("currentThreadMeta"),
  modelButton: $("modelButton"),
  effortButton: $("effortButton"),
  uploadButton: $("uploadButton"),
  executionState: $("executionState"),
  executionTitle: $("executionStateTitle"),
  executionBadge: $("executionStateBadge"),
  executionDetail: $("executionStateDetail"),
  executionProgress: $("executionProgressBar"),
  inspector: $("inspector"),
};

let currentSnapshot = null;
let eventLines = [];
let messageBuffer = "";
let browserState = null;

const effortLabels = {
  "": "默认",
  none: "无",
  minimal: "极低",
  low: "低",
  medium: "中",
  high: "高",
  xhigh: "超高",
};

function isMobile() {
  return window.matchMedia("(max-width: 760px)").matches;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function basename(path) {
  return String(path || "").split(/[/\\]/).filter(Boolean).pop() || path || "未命名";
}

function formatTime(ts) {
  if (!ts) return "";
  const n = Number(ts);
  const ms = n > 9_999_999_999 ? n : n * 1000;
  return Number.isFinite(ms) ? new Date(ms).toLocaleString() : "";
}

function setSidebarOpen(open) {
  els.appShell.classList.toggle("sidebar-open-mobile", open && isMobile());
  els.appShell.classList.toggle("sidebar-collapsed", !open && !isMobile());
  els.drawerBackdrop.classList.toggle("hidden", !(open && isMobile()));
}

function openSheet(mode) {
  els.modelPanel.classList.toggle("hidden", mode === "effort");
  els.effortPanel.classList.toggle("hidden", mode === "model");
  markSheetSelections();
  els.settingsSheet.classList.remove("hidden");
  els.sheetBackdrop.classList.remove("hidden");
}

function closeSheet() {
  els.settingsSheet.classList.add("hidden");
  els.sheetBackdrop.classList.add("hidden");
}

function openBrowser() {
  els.browserModal.classList.remove("hidden");
  els.browserBackdrop.classList.remove("hidden");
}

function closeBrowser() {
  els.browserModal.classList.add("hidden");
  els.browserBackdrop.classList.add("hidden");
}

function setInspectorOpen(open) {
  els.inspector.classList.toggle("mobile-open", open);
}

function executionPreset(mode, detail) {
  const presets = {
    idle: ["已就绪", "发送消息后显示当前执行阶段。", 8],
    sending: ["正在发送", "请求已发送，等待 Codex 开始处理。", 16],
    thinking: ["正在思考", "Codex 正在生成回复。", 36],
    running: ["执行中", "Codex 正在处理当前任务。", 58],
    command: ["正在执行命令", detail || "命令执行中。", 76],
    waiting: ["等待审批", "Codex 正在等待你批准命令或文件变更。", 84],
    done: ["本轮完成", "可以继续发送新消息。", 100],
    error: ["执行出错", detail || "执行失败。", 100],
  };
  const preset = presets[mode] || presets.idle;
  return { title: preset[0], detail: detail || preset[1], progress: preset[2] };
}

function setExecutionState(mode, detail) {
  const preset = executionPreset(mode, detail);
  els.executionState.className = `execution-state ${mode}`;
  els.executionTitle.textContent = preset.title;
  els.executionDetail.textContent = preset.detail;
  els.executionBadge.textContent = mode;
  els.executionProgress.style.width = `${preset.progress}%`;
}

function setStatus(snapshot) {
  currentSnapshot = snapshot;
  const settings = snapshot.settings || {};
  const ready = Boolean(snapshot.ready);
  const active = Boolean(snapshot.active);

  els.status.textContent = snapshot.lastError ? `error: ${snapshot.lastError}` : (ready ? "已连接" : "连接中");
  els.status.className = snapshot.lastError ? "status-error" : (ready ? "status-ready" : "");
  els.runState.textContent = active ? "running" : "idle";
  els.runState.className = `run-chip ${active ? "busy" : ""}`;
  els.workspacePath.textContent = settings.cwd || "未选择目录";
  els.workspacePath.title = settings.cwd || "";
  els.cwdInput.value = settings.cwd || "";
  if (document.activeElement !== els.modelSelect) els.modelSelect.value = settings.model || "";
  if (document.activeElement !== els.effortSelect) els.effortSelect.value = settings.effort || "";

  renderModelOptions(snapshot.models || []);
  updateBottomButtons();
  renderWorkspaces(snapshot.workspaces || [], settings.cwd);
  renderThreads(snapshot.threads || [], snapshot.threadId);
  renderThreadMeta(snapshot.currentThread);
  markSheetSelections();

  if (snapshot.lastError) setExecutionState("error", snapshot.lastError);
  else if ((snapshot.approvals || []).length) setExecutionState("waiting");
  else if (active) setExecutionState("running");
  else if (ready) setExecutionState("idle");
}

function updateBottomButtons() {
  const settings = currentSnapshot?.settings || {};
  const model = settings.model || els.modelSelect.value || "默认模型";
  const effort = settings.effort || els.effortSelect.value || "";
  const shortModel = model.replace(/^gpt-/i, "").replace(/^GPT-/i, "");
  els.modelButton.textContent = shortModel || "模型";
  els.effortButton.textContent = effortLabels[effort] || effort || "强度";
}

function markSheetSelections() {
  const effort = els.effortSelect.value || currentSnapshot?.settings?.effort || "";
  document.querySelectorAll(".effort-option").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.effort === effort);
  });
  const model = els.modelSelect.value || currentSnapshot?.settings?.model || "";
  document.querySelectorAll(".model-quick").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.model.toLowerCase() === String(model).toLowerCase());
  });
}

function setModelValue(value) {
  if (value && ![...els.modelSelect.options].some((option) => option.value === value)) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = value;
    els.modelSelect.appendChild(option);
  }
  els.modelSelect.value = value || "";
}

function renderModelOptions(models) {
  const current = currentSnapshot?.settings?.model || els.modelSelect.value || "";
  const options = [{ value: "", label: "默认模型" }];
  const seen = new Set([""]);
  for (const item of models) {
    const value = item.model || item.id || item;
    if (!value || seen.has(value)) continue;
    seen.add(value);
    options.push({ value, label: item.displayName ? `${item.displayName} (${value})` : value });
  }
  if (current && !seen.has(current)) options.push({ value: current, label: current });
  els.modelSelect.innerHTML = "";
  for (const option of options) {
    const el = document.createElement("option");
    el.value = option.value;
    el.textContent = option.label;
    els.modelSelect.appendChild(el);
  }
  els.modelSelect.value = current;
}

function renderWorkspaces(workspaces, current) {
  els.workspaceList.innerHTML = "";
  els.workspaceCount.textContent = String(workspaces.length || 0);
  if (!workspaces.length) {
    els.workspaceList.innerHTML = '<div class="empty">还没有工作目录</div>';
    return;
  }
  for (const workspace of workspaces) {
    const item = document.createElement("div");
    item.className = `workspace-item ${workspace === current ? "active" : ""}`;
    item.innerHTML = `
      <button class="workspace-main">
        <div class="workspace-name" title="${escapeHtml(basename(workspace))}">${escapeHtml(basename(workspace))}</div>
        <div class="workspace-path" title="${escapeHtml(workspace)}">${escapeHtml(workspace)}</div>
      </button>
    `;
    item.querySelector(".workspace-main").onclick = () => switchWorkspace(workspace);
    els.workspaceList.appendChild(item);
  }
}

function threadLabel(thread) {
  return thread?.name || thread?.preview || (thread?.id ? thread.id.slice(0, 8) : "新对话");
}

function renderThreads(threads, activeThreadId) {
  els.threadList.innerHTML = "";
  els.threadCount.textContent = String(threads?.length || 0);
  if (!threads || !threads.length) {
    els.threadList.innerHTML = '<div class="empty">当前目录还没有对话</div>';
    return;
  }
  for (const thread of threads) {
    const btn = document.createElement("button");
    btn.className = `thread-item ${thread.id === activeThreadId ? "active" : ""}`;
    btn.innerHTML = `
      <div class="thread-title-line" title="${escapeHtml(threadLabel(thread))}">${escapeHtml(threadLabel(thread))}</div>
      <div class="thread-preview" title="${escapeHtml(thread.preview || "")}">${escapeHtml(thread.preview || "")}</div>
      <div class="thread-meta">${escapeHtml(formatTime(thread.updatedAt) || "")}</div>
    `;
    btn.onclick = () => selectThread(thread.id);
    els.threadList.appendChild(btn);
  }
}

function renderThreadMeta(thread) {
  if (!thread) {
    els.threadTitle.textContent = "Codex Remote";
    els.currentThreadMeta.textContent = "未选择对话";
    return;
  }
  els.threadTitle.textContent = threadLabel(thread);
  els.threadTitle.title = threadLabel(thread);
  els.currentThreadMeta.innerHTML = `
    <div>Thread: ${escapeHtml(thread.id?.slice(0, 8) || "-")}</div>
    <div>更新: ${escapeHtml(formatTime(thread.updatedAt) || "-")}</div>
    <div class="meta-path" title="${escapeHtml(thread.cwd || "-")}">目录: ${escapeHtml(thread.cwd || "-")}</div>
  `;
}

function renderMarkdown(text) {
  const source = compactMessageText(text);
  const fences = [];
  let html = escapeHtml(source).replace(/```([\s\S]*?)```/g, (_, code) => {
    const token = `@@CODE${fences.length}@@`;
    fences.push(`<pre class="md-code"><code>${code.trim()}</code></pre>`);
    return token;
  });
  html = html
    .replace(/^### (.*)$/gm, "<h3>$1</h3>")
    .replace(/^## (.*)$/gm, "<h2>$1</h2>")
    .replace(/^# (.*)$/gm, "<h1>$1</h1>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>')
    .replace(/^\s*[-*] (.*)$/gm, "<li>$1</li>")
    .replace(/(<li>.*<\/li>)(\n<li>.*<\/li>)+/g, (match) => `<ul>${match}</ul>`)
    .replace(/\n{2,}/g, "<br>")
    .replace(/\n/g, "<br>");
  html = html
    .replace(/(<br>){3,}/g, "<br><br>")
    .replace(/^<br>+|<br>+$/g, "");
  fences.forEach((block, index) => {
    html = html.replace(`@@CODE${index}@@`, block);
  });
  return html;
}

function compactMessageText(text) {
  return String(text || "")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function createBubble(kind, text, meta) {
  const node = document.createElement("div");
  node.className = `bubble ${kind}`;
  node.innerHTML = `
    <div class="bubble-text"></div>
  `;
  const textNode = node.querySelector(".bubble-text");
  if (kind === "assistant") textNode.innerHTML = renderMarkdown(text);
  else textNode.textContent = compactMessageText(text);
  return node;
}

function updateScrollSlider() {
  const max = Math.max(0, els.messages.scrollHeight - els.messages.clientHeight);
  els.scrollSlider.max = String(max);
  els.scrollSlider.value = String(Math.min(els.messages.scrollTop, max));
  els.scrollSlider.classList.toggle("hidden", max < 24);
}

function scrollMessagesToBottom() {
  els.messages.scrollTop = Math.max(0, els.messages.scrollHeight - els.messages.clientHeight);
  updateScrollSlider();
}

function insertMessage(kind, text, options = {}) {
  const node = createBubble(kind, text, options.metaText || `${new Date().toLocaleTimeString()} · ${kind}`);
  els.messages.appendChild(node);
  scrollMessagesToBottom();
}

function renderHistory(turns) {
  els.messages.innerHTML = "";
  const items = [];
  for (const turn of turns || []) {
    for (const item of turn.items || []) items.push(item);
  }
  if (!items.length) {
    els.messages.innerHTML = '<div class="empty-stream">新对话。最新消息会显示在下方。</div>';
    updateScrollSlider();
    return;
  }
  for (const item of items) {
    if (item.type === "userMessage") {
      const text = (item.content || []).map((part) => part.text || "").join("\n").trim();
      if (text) insertMessage("user", text, { metaText: "user" });
    } else if (item.type === "agentMessage" && item.text) {
      insertMessage("assistant", item.text, { metaText: item.phase || "assistant" });
    } else if (item.type === "commandExecution") {
      const text = [item.command, item.output].filter(Boolean).join("\n\n");
      if (text) insertMessage("command", text, { metaText: "command" });
    } else if (item.type === "fileChange") {
      const text = (item.changes || []).map((change) => change.diff || "").filter(Boolean).join("\n\n");
      if (text) insertMessage("diff", text, { metaText: "diff" });
    }
  }
  scrollMessagesToBottom();
}

function renderStreaming() {
  let live = $("liveMessage");
  if (!messageBuffer) {
    if (live) live.remove();
    return;
  }
  if (!live) {
    live = createBubble("assistant", "", "streaming");
    live.id = "liveMessage";
    els.messages.appendChild(live);
  }
  live.querySelector(".bubble-text").innerHTML = renderMarkdown(messageBuffer);
  scrollMessagesToBottom();
}

function appendOutputFromEvent(ev) {
  const p = ev.params || {};
  if (ev.method === "item/agentMessage/delta") {
    setExecutionState("thinking", "Codex 正在生成回复。");
    const delta = p.delta || p.text || p.content || "";
    messageBuffer += typeof delta === "string" ? delta : JSON.stringify(delta);
    renderStreaming();
    return;
  }
  if (ev.method === "item/completed" && p.item?.type === "agentMessage") {
    const text = p.item.text || p.item.message || p.item.content || messageBuffer;
    if (text) insertMessage("assistant", typeof text === "string" ? text : JSON.stringify(text, null, 2));
    messageBuffer = "";
    renderStreaming();
    return;
  }
  if (ev.method === "bridge/startFailed" || ev.method === "bridge/appServerError" || ev.method === "bridge/httpError") {
    const error = p.error || JSON.stringify(p);
    setExecutionState("error", error);
    insertMessage("error", error);
  }
}

function renderEvents(ev) {
  eventLines.push(`${ev.ts || new Date().toISOString()} ${ev.method} ${JSON.stringify(ev.params || {})}`);
  if (eventLines.length > 240) eventLines = eventLines.slice(-240);
  els.eventLog.textContent = eventLines.join("\n");
}

function decisionsFor(item) {
  const available = item.params?.availableDecisions;
  const values = Array.isArray(available) && available.length ? available : ["accept", "acceptForSession", "decline", "cancel"];
  return values.map((entry) => {
    if (entry && typeof entry === "object") {
      const value = entry.value || entry.decision || entry.id || entry.name || entry.type;
      const label = entry.label || entry.title || entry.name || value;
      return { value: String(value || ""), label: String(label || value || "") };
    }
    return { value: String(entry), label: String(entry) };
  }).filter(decision => decision.value);
}

function renderApprovals(items) {
  els.approvalCount.textContent = String(items?.length || 0);
  els.approvalList.innerHTML = "";
  if (!items || !items.length) {
    els.approvalList.className = "approval-list empty";
    els.approvalList.textContent = "无待处理请求";
    return;
  }
  els.approvalList.className = "approval-list";
  for (const item of items) {
    const p = item.params || {};
    const box = document.createElement("div");
    box.className = "approval-item";
    const pre = document.createElement("pre");
    pre.textContent = [
      item.method,
      p.reason ? `reason: ${p.reason}` : "",
      p.cwd ? `cwd: ${p.cwd}` : "",
      p.command ? `command: ${Array.isArray(p.command) ? p.command.join(" ") : p.command}` : "",
    ].filter(Boolean).join("\n");
    const actions = document.createElement("div");
    actions.className = "approval-actions";
    for (const decision of decisionsFor(item)) {
      const btn = document.createElement("button");
      btn.textContent = decision.label;
      btn.className = decision.value === "decline" || decision.value === "cancel" ? "mini-button" : "mini-button primary";
      btn.onclick = () => answerApproval(item.requestId, decision.value);
      actions.appendChild(btn);
    }
    box.append(pre, actions);
    els.approvalList.appendChild(box);
  }
}

function renderCommands(items) {
  els.commandList.innerHTML = "";
  if (!items || !items.length) {
    els.commandList.innerHTML = '<div class="empty">无命令日志</div>';
    return;
  }
  for (const item of items) {
    const box = document.createElement("div");
    box.className = "log-card";
    const pre = document.createElement("pre");
    pre.textContent = [
      `${item.status || "unknown"} · ${item.cwd || ""}`,
      item.command,
      item.output,
    ].filter(Boolean).join("\n\n");
    box.appendChild(pre);
    els.commandList.appendChild(box);
  }
}

function renderBrowser(result) {
  browserState = result;
  els.browserPath.textContent = result.path || "-";
  els.browserRoots.innerHTML = "";
  els.browserEntries.innerHTML = "";
  for (const root of result.roots || []) {
    const btn = document.createElement("button");
    btn.className = "mini-button";
    btn.textContent = root;
    btn.onclick = () => browsePath(root);
    els.browserRoots.appendChild(btn);
  }
  for (const entry of result.entries || []) {
    const btn = document.createElement("button");
    btn.className = "browser-entry";
    btn.innerHTML = `
      <div class="browser-name">${escapeHtml(entry.name)}</div>
      <div class="browser-entry-path">${escapeHtml(entry.path)}</div>
    `;
    btn.onclick = () => browsePath(entry.path);
    els.browserEntries.appendChild(btn);
  }
}

async function postJson(url, body = {}) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(text || res.statusText);
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return {};
  }
}

async function fetchStatus() {
  const status = await fetch("/api/status").then((r) => r.json());
  setStatus(status);
  renderApprovals(status.approvals || []);
  renderCommands(status.commandLogs || []);
  els.diffText.textContent = status.latestDiff || "";
  renderHistory(status.currentTurns || []);
  return status;
}

async function browsePath(path) {
  const result = await postJson("/api/fs/browse", { path });
  renderBrowser(result);
}

async function addWorkspace(path, switchNow) {
  const result = await postJson("/api/workspaces/add", { path });
  renderWorkspaces(result.data || [], currentSnapshot?.settings?.cwd);
  if (switchNow) await switchWorkspace(path);
}

async function createFolder() {
  const name = els.newFolderName.value.trim();
  if (!name || !browserState?.path) return;
  try {
    const result = await postJson("/api/fs/mkdir", { parent: browserState.path, name });
    els.newFolderName.value = "";
    renderBrowser(result);
  } catch (err) {
    insertMessage("error", err.message);
  }
}

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error || new Error("read file failed"));
    reader.onload = () => {
      const dataUrl = String(reader.result || "");
      resolve(dataUrl.includes(",") ? dataUrl.slice(dataUrl.indexOf(",") + 1) : dataUrl);
    };
    reader.readAsDataURL(file);
  });
}

async function uploadSelectedFiles(files) {
  const selected = [...files];
  if (!selected.length) return;
  const maxBytes = 12 * 1024 * 1024;
  const tooLarge = selected.find(file => file.size > maxBytes);
  if (tooLarge) {
    insertMessage("error", `${tooLarge.name} 超过 12MB，未上传。`);
    return;
  }
  try {
    setExecutionState("running", "正在上传文件到当前工作目录。");
    const payload = [];
    for (const file of selected) {
      payload.push({
        name: file.name,
        contentBase64: await readFileAsBase64(file),
      });
    }
    const result = await postJson("/api/files/upload", {
      cwd: els.cwdInput.value,
      files: payload,
    });
    const lines = (result.files || []).map(file => `${file.name} -> ${file.path}`);
    insertMessage("assistant", `已上传文件：\n${lines.join("\n") || "完成"}`);
    setExecutionState("done", "文件已上传到当前工作目录。");
  } catch (err) {
    setExecutionState("error", err.message);
    insertMessage("error", err.message);
  } finally {
    els.fileInput.value = "";
  }
}

async function switchWorkspace(cwd) {
  try {
    await postJson("/api/settings", {
      cwd,
      model: els.modelSelect.value,
      effort: els.effortSelect.value,
    });
    const status = await fetchStatus();
    renderHistory(status.currentTurns || []);
    if (isMobile()) setSidebarOpen(false);
  } catch (err) {
    insertMessage("error", err.message);
  }
}

async function applyModelEffort() {
  try {
    await postJson("/api/settings", {
      model: els.modelSelect.value,
      effort: els.effortSelect.value,
    });
    await fetchStatus();
    closeSheet();
  } catch (err) {
    insertMessage("error", err.message);
  }
}

async function selectThread(threadId) {
  try {
    await postJson("/api/thread/select", { threadId });
    const status = await fetchStatus();
    renderHistory(status.currentTurns || []);
    if (isMobile()) setSidebarOpen(false);
  } catch (err) {
    insertMessage("error", err.message);
  }
}

async function createThread() {
  try {
    await postJson("/api/thread/new");
    const status = await fetchStatus();
    renderHistory(status.currentTurns || []);
    if (isMobile()) setSidebarOpen(false);
    els.prompt.focus();
  } catch (err) {
    insertMessage("error", err.message);
  }
}

async function answerApproval(requestId, decision) {
  try {
    await postJson("/api/approval", { requestId, decision });
    await fetchStatus();
  } catch (err) {
    insertMessage("error", err.message);
  }
}

function bindEvents() {
  $("toggleSidebar").onclick = () => {
    const open = isMobile()
      ? els.appShell.classList.contains("sidebar-open-mobile")
      : !els.appShell.classList.contains("sidebar-collapsed");
    setSidebarOpen(!open);
  };
  els.drawerBackdrop.onclick = () => setSidebarOpen(false);
  $("closeSidebar").onclick = () => setSidebarOpen(false);
  els.sheetBackdrop.onclick = closeSheet;
  els.browserBackdrop.onclick = closeBrowser;
  $("modelButton").onclick = () => openSheet("model");
  $("effortButton").onclick = () => openSheet("effort");
  $("uploadButton").onclick = () => els.fileInput.click();
  $("inspectToggle").onclick = () => setInspectorOpen(!els.inspector.classList.contains("mobile-open"));
  $("closeInspector").onclick = () => setInspectorOpen(false);
  $("closeSheet").onclick = closeSheet;
  $("newThread").onclick = createThread;
  $("sidebarBrowse").onclick = async () => {
    openBrowser();
    await browsePath(null);
  };
  $("closeBrowser").onclick = closeBrowser;
  $("browserUp").onclick = async () => {
    if (browserState?.parent) await browsePath(browserState.parent);
  };
  $("browserUseCurrent").onclick = async () => {
    if (!browserState?.path) return;
    await addWorkspace(browserState.path, true);
    closeBrowser();
  };
  $("browserAddCurrent").onclick = async () => {
    if (!browserState?.path) return;
    await addWorkspace(browserState.path, false);
    closeBrowser();
  };
  $("createFolder").onclick = createFolder;
  els.newFolderName.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") createFolder();
  });
  $("applyModelEffort").onclick = applyModelEffort;

  document.querySelectorAll(".effort-option").forEach((btn) => {
    btn.onclick = () => {
      els.effortSelect.value = btn.dataset.effort;
      markSheetSelections();
      updateBottomButtons();
    };
  });
  document.querySelectorAll(".model-quick").forEach((btn) => {
    btn.onclick = () => {
      setModelValue(btn.dataset.model);
      markSheetSelections();
      updateBottomButtons();
    };
  });
  els.modelSelect.onchange = () => {
    markSheetSelections();
    updateBottomButtons();
  };
  els.effortSelect.onchange = () => {
    markSheetSelections();
    updateBottomButtons();
  };
  els.prompt.addEventListener("input", () => {
    $("send").classList.toggle("ready", Boolean(els.prompt.value.trim()));
  });
  els.messages.addEventListener("scroll", updateScrollSlider);
  els.scrollSlider.addEventListener("input", () => {
    els.messages.scrollTop = Number(els.scrollSlider.value || 0);
  });
  window.addEventListener("resize", updateScrollSlider);
  els.fileInput.addEventListener("change", () => uploadSelectedFiles(els.fileInput.files));
  els.prompt.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)) $("send").click();
  });

  $("send").onclick = async () => {
    const prompt = els.prompt.value.trim();
    if (!prompt) return;
    setExecutionState("sending");
    insertMessage("user", prompt);
    els.prompt.value = "";
    $("send").classList.remove("ready");
    try {
      await postJson("/api/prompt", {
        prompt,
        cwd: els.cwdInput.value,
        model: els.modelSelect.value,
        effort: els.effortSelect.value,
      });
    } catch (err) {
      setExecutionState("error", err.message);
      insertMessage("error", err.message);
    }
  };

  $("interrupt").onclick = async () => {
    try {
      await postJson("/api/interrupt");
      setExecutionState("done", "本轮已中断。");
    } catch (err) {
      setExecutionState("error", err.message);
      insertMessage("error", err.message);
    }
  };

  document.querySelectorAll(".tab").forEach((tab) => {
    tab.onclick = () => {
      document.querySelectorAll(".tab").forEach((x) => x.classList.remove("active"));
      document.querySelectorAll(".inspector-panel").forEach((x) => x.classList.remove("active"));
      tab.classList.add("active");
      $(tab.dataset.tab).classList.add("active");
    };
  });
}

function bindEventSource() {
  const es = new EventSource("/api/events");
  es.addEventListener("snapshot", (e) => {
    const snapshot = JSON.parse(e.data);
    setStatus(snapshot);
    renderApprovals(snapshot.approvals || []);
    renderCommands(snapshot.commandLogs || []);
    els.diffText.textContent = snapshot.latestDiff || "";
    renderHistory(snapshot.currentTurns || []);
    for (const ev of snapshot.events || []) renderEvents(ev);
  });
  es.addEventListener("event", (e) => {
    const ev = JSON.parse(e.data);
    renderEvents(ev);
    if (ev.method === "turn/started") setExecutionState("thinking");
    else if (ev.method === "turn/completed") setExecutionState("done");
    else if (ev.method === "item/started" && ev.params?.item?.type === "commandExecution") {
      setExecutionState("command", ev.params.item.command || "命令执行中。");
    } else if (ev.method === "item/completed" && ev.params?.item?.type === "commandExecution") {
      setExecutionState("running", "命令已完成，Codex 正在继续处理。");
    }
    appendOutputFromEvent(ev);
  });
  es.addEventListener("approval", () => {
    setExecutionState("waiting");
    fetchStatus().catch(() => {});
    setInspectorOpen(true);
  });
  es.addEventListener("approvalResolved", () => {
    setExecutionState("running", "审批已处理，Codex 继续运行。");
    fetchStatus().catch(() => {});
  });
  es.addEventListener("diff", (e) => {
    els.diffText.textContent = JSON.parse(e.data).diff || "";
  });
  es.addEventListener("commands", (e) => {
    renderCommands(JSON.parse(e.data));
  });
  es.addEventListener("models", (e) => {
    renderModelOptions(JSON.parse(e.data));
  });
  es.addEventListener("workspaces", (e) => {
    renderWorkspaces(JSON.parse(e.data), currentSnapshot?.settings?.cwd);
  });
  es.addEventListener("threads", (e) => {
    renderThreads(JSON.parse(e.data), currentSnapshot?.threadId);
  });
  es.addEventListener("thread", (e) => {
    const payload = JSON.parse(e.data);
    renderThreadMeta(payload.thread);
    renderHistory(payload.turns || []);
  });
  es.addEventListener("stderr", (e) => {
    const d = JSON.parse(e.data);
    renderEvents({ ts: d.ts, method: "app-server/stderr", params: { text: d.text } });
  });
  es.onerror = () => {
    els.status.textContent = "连接断开";
    els.status.className = "status-error";
  };
}

bindEvents();
bindEventSource();
if (isMobile()) setSidebarOpen(false);
else setSidebarOpen(true);
fetchStatus().catch((err) => {
  els.status.textContent = err.message || "连接失败";
  els.status.className = "status-error";
});
