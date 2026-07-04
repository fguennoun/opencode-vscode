import * as vscode from "vscode";
import { OpenCodeClient, AgentInfo, ModelInfo, SessionInfo } from "../opencode/client";

export class OpenCodeChatPanel implements vscode.WebviewViewProvider {
  public static readonly viewType = "opencode-vscode.chatPanel";

  private _view?: vscode.WebviewView;
  private _connected = false;
  private _agents: AgentInfo[] = [];
  private _models: ModelInfo[] = [];
  private _currentAgent = "";
  private _currentModel = "";

  constructor(
    private _context: vscode.ExtensionContext,
    private _client: OpenCodeClient
  ) {}

  setConnected(connected: boolean): void {
    this._connected = connected;
    this._view?.webview.postMessage({ type: "setConnected", connected });
  }

  setConnecting(connecting: boolean): void {
    this._view?.webview.postMessage({ type: "setConnecting", connecting });
  }

  appendMessage(role: "user" | "assistant" | "system", text: string): void {
    this._view?.webview.postMessage({ type: "appendMessage", role, text });
  }

  clearChat(): void {
    this._view?.webview.postMessage({ type: "clearChat" });
  }

  resolveWebviewView(
    webviewView: vscode.WebviewView,
    _context: vscode.WebviewViewResolveContext,
    _token: vscode.CancellationToken
  ): void {
    this._view = webviewView;
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [this._context.extensionUri],
    };
    webviewView.webview.html = this._getHtml();
    webviewView.webview.postMessage({ type: "setConnected", connected: this._connected });

    webviewView.webview.onDidReceiveMessage(async (message) => {
      switch (message.type) {
        case "sendMessage":
          await this._handleSendMessage(message.text, message.agent, message.model);
          break;
        case "clearChat":
          this.clearChat();
          break;
        case "startServer":
          vscode.commands.executeCommand("opencode-vscode.startServer");
          break;
        case "reconnect":
          vscode.commands.executeCommand("opencode-vscode.reconnect");
          break;
        case "refreshAgents":
          await this._refreshAgents();
          break;
        case "refreshModels":
          await this._refreshModels();
          break;
        case "setAgent":
          this._currentAgent = message.agent;
          await this._client.setAgent(message.agent);
          this._sendConfig();
          break;
        case "setModel":
          this._currentModel = message.model;
          await this._client.setModel(message.model);
          this._sendConfig();
          break;
        case "switchSession":
          await this._client.switchSession(message.sessionId);
          this.clearChat();
          this.appendMessage("system", `📂 Session basculée : ${message.sessionId.slice(0, 8)}...`);
          this._sendConfig();
          break;
        case "newSession":
          await this._client.newSession();
          this.clearChat();
          this.appendMessage("system", "💡 Nouvelle session démarrée.");
          this._sendConfig();
          break;
        case "listSessions":
          await this._listSessions();
          break;
        case "getConfig":
          await this._sendConfig();
          break;
      }
    });
  }

  private async _refreshAgents(): Promise<void> {
    const agents = await this._client.listAgents();
    this._agents = agents;
    this._view?.webview.postMessage({ type: "agentsList", agents });
  }

  private async _refreshModels(): Promise<void> {
    const models = await this._client.listModels();
    this._models = models;
    this._view?.webview.postMessage({ type: "modelsList", models });
  }

  private async _sendConfig(): Promise<void> {
    const cfg = await this._client.getConfig();
    const info = await this._client.getSessionInfo();
    this._currentAgent = cfg.default_agent || "";
    this._currentModel = cfg.model || "";
    this._view?.webview.postMessage({
      type: "config",
      model: this._currentModel,
      agent: this._currentAgent,
      sessionId: this._client.currentSessionId(),
      sessionAgent: info?.agent || "",
      sessionModel: info?.model || "",
    });
  }

  private async _listSessions(): Promise<void> {
    const sessions = await this._client.listSessions();
    this._view?.webview.postMessage({ type: "sessionsList", sessions });
  }

  private async _handleSendMessage(text: string, agent?: string, model?: string): Promise<void> {
    if (!text.trim()) return;

    this.appendMessage("user", text);

    if (!this._connected) {
      this.appendMessage("assistant", "⏳ _Tentative de connexion au serveur..._");
      this.setConnecting(true);
      vscode.commands.executeCommand("opencode-vscode.reconnect");
      await new Promise(r => setTimeout(r, 2000));
      this.setConnecting(false);
      if (!this._connected) {
        this._updateLastMessage(
          "⚠️ **Non connecté au serveur OpenCode.**\n\n" +
          "Cliquez sur **▶ Démarrer** ci-dessus pour lancer le serveur, ou ouvrez un terminal et tapez `opencode serve`."
        );
        return;
      }
    }

    this.appendMessage("assistant", "⏳ _Réflexion en cours..._");

    const response = await this._client.sendMessage(text, (_chunk) => {}, { agent, model });
    this._updateLastMessage(response);
  }

  private _updateLastMessage(text: string): void {
    this._view?.webview.postMessage({ type: "updateLastMessage", text });
  }

  private _getHtml(): string {
    return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>OpenCode Chat</title>
<style>
* { margin: 0; padding: 0; box-sizing: border-box; }
body {
  font-family: var(--vscode-font-family);
  font-size: var(--vscode-font-size);
  color: var(--vscode-editor-foreground);
  background: var(--vscode-sideBar-background);
  display: flex;
  flex-direction: column;
  height: 100vh;
  overflow: hidden;
}

#header {
  padding: 4px 8px;
  font-size: 11px;
  border-bottom: 1px solid var(--vscode-panel-border);
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
#status-indicator {
  display: inline-block;
  width: 7px; height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
}
#status-indicator.connected { background: #4ecdc4; }
#status-indicator.disconnected { background: #ff6b6b; }
#header select {
  background: var(--vscode-dropdown-background);
  color: var(--vscode-dropdown-foreground);
  border: 1px solid var(--vscode-dropdown-border);
  border-radius: 3px;
  padding: 1px 4px;
  font-size: 11px;
  max-width: 120px;
}
#header .label {
  opacity: 0.6;
  font-size: 10px;
}
#header .model-badge {
  font-size: 10px;
  opacity: 0.7;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 140px;
}
#header .icon-btn {
  background: transparent;
  border: 1px solid var(--vscode-panel-border);
  color: var(--vscode-foreground);
  border-radius: 3px;
  cursor: pointer;
  padding: 1px 6px;
  font-size: 12px;
  opacity: 0.7;
  margin-left: auto;
}
#header .icon-btn:hover { opacity: 1; background: var(--vscode-list-hoverBackground); }

.disconnected-banner {
  background: var(--vscode-inputValidation-warningBackground);
  border: 1px solid var(--vscode-inputValidation-warningBorder);
  color: var(--vscode-inputValidation-warningForeground);
  padding: 6px 10px;
  font-size: 12px;
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.disconnected-banner.hidden { display: none; }
.disconnected-banner button {
  background: var(--vscode-button-background);
  color: var(--vscode-button-foreground);
  border: none;
  padding: 2px 8px;
  border-radius: 3px;
  cursor: pointer;
  font-size: 11px;
  font-weight: 600;
}
.disconnected-banner button:hover { background: var(--vscode-button-hoverBackground); }
.disconnected-banner button:disabled { opacity: 0.5; cursor: not-allowed; }
.disconnected-banner.connecting { border-color: var(--vscode-focusBorder); }

#chat-container {
  flex: 1;
  overflow-y: auto;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.message {
  padding: 6px 10px;
  border-radius: 5px;
  max-width: 95%;
  word-wrap: break-word;
  white-space: pre-wrap;
  line-height: 1.5;
  animation: fadeIn 0.2s ease;
}
@keyframes fadeIn { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } }
.message.user {
  background: var(--vscode-textBlockQuote-background);
  align-self: flex-end;
  border: 1px solid var(--vscode-focusBorder);
}
.message.assistant {
  background: var(--vscode-editor-inactiveSelectionBackground);
  align-self: flex-start;
}
.message.system {
  background: transparent;
  align-self: center;
  font-style: italic;
  opacity: 0.7;
  font-size: 12px;
}
.message .role-label {
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  opacity: 0.5;
  margin-bottom: 3px;
}
.message .content code {
  background: var(--vscode-textCodeBlock-background);
  padding: 1px 4px;
  border-radius: 3px;
  font-family: var(--vscode-editor-font-family);
  font-size: 12px;
}
.message .content pre {
  background: var(--vscode-textCodeBlock-background);
  padding: 8px;
  border-radius: 4px;
  overflow-x: auto;
  margin: 4px 0;
  border: 1px solid var(--vscode-panel-border);
}
.message .content pre code { background: none; padding: 0; font-size: 12px; }

#input-container {
  display: flex;
  gap: 4px;
  padding: 6px;
  border-top: 1px solid var(--vscode-panel-border);
  background: var(--vscode-sideBar-background);
}
#message-input {
  flex: 1;
  padding: 5px 8px;
  border: 1px solid var(--vscode-input-border);
  background: var(--vscode-input-background);
  color: var(--vscode-input-foreground);
  border-radius: 3px;
  resize: none;
  font-family: var(--vscode-font-family);
  font-size: var(--vscode-font-size);
  min-height: 26px;
  max-height: 100px;
  outline: none;
}
#message-input:focus { border-color: var(--vscode-focusBorder); }
#message-input::placeholder { color: var(--vscode-input-placeholderForeground); }
#input-container button {
  background: var(--vscode-button-background);
  color: var(--vscode-button-foreground);
  border: none;
  padding: 3px 10px;
  border-radius: 3px;
  cursor: pointer;
  font-size: var(--vscode-font-size);
}
#input-container button:hover { background: var(--vscode-button-hoverBackground); }

#footer {
  padding: 3px 8px;
  font-size: 10px;
  border-top: 1px solid var(--vscode-panel-border);
  display: flex;
  justify-content: space-between;
  opacity: 0.6;
}
#footer button {
  background: none;
  border: none;
  color: var(--vscode-textLink-foreground);
  cursor: pointer;
  font-size: 10px;
  padding: 0 4px;
}
#footer button:hover { text-decoration: underline; }

#sessions-panel {
  display: none;
  position: absolute;
  top: 0; left: 0; right: 0; bottom: 0;
  background: var(--vscode-sideBar-background);
  z-index: 10;
  padding: 8px;
  overflow-y: auto;
}
#sessions-panel.open { display: block; }
#sessions-panel .back {
  background: none;
  border: none;
  color: var(--vscode-textLink-foreground);
  cursor: pointer;
  font-size: 12px;
  margin-bottom: 8px;
}
.session-item {
  padding: 6px 8px;
  border-radius: 4px;
  cursor: pointer;
  border: 1px solid transparent;
  margin-bottom: 4px;
}
.session-item:hover {
  background: var(--vscode-list-hoverBackground);
  border-color: var(--vscode-panel-border);
}
.session-item .title { font-weight: 600; font-size: 12px; }
.session-item .meta { font-size: 10px; opacity: 0.6; }
</style>
</head>
<body>

<div id="header">
  <span id="status-indicator" class="disconnected"></span>
  <select id="mode-select"><option value="">Mode</option></select>
  <select id="agent-select"><option value="">Agent</option></select>
  <span class="model-badge" id="model-badge"></span>
  <button class="icon-btn" id="sessionsBtn" title="Sessions">📋</button>
  <button class="icon-btn" id="clearBtn" title="Nouvelle session">+</button>
</div>

<div id="disconnected-banner" class="disconnected-banner hidden">
  <span id="banner-text">🔌 Serveur déconnecté</span>
  <button id="startServerBtn">▶ Démarrer</button>
  <button id="reconnectBtn">🔄 Reconnecter</button>
</div>

<div id="chat-container">
  <div class="message system">
    <div class="content">
      💡 Connectez-vous au serveur avec **▶ Démarrer** ou \`opencode serve\`.<br>
      Commandes : <code>/plan</code> <code>/build</code> <code>/agent</code> <code>/model</code> <code>/sessions</code> <code>/help</code>
    </div>
  </div>
</div>

<div id="sessions-panel">
  <button class="back" id="sessionsBack">← Retour</button>
  <div id="sessions-list"></div>
</div>

<div id="input-container">
  <textarea id="message-input" rows="1" placeholder="Message ou /command... (Entrée envoyer, Maj+Entrée ligne)"></textarea>
  <button id="sendBtn">➤</button>
</div>

<div id="footer">
  <span id="session-id-display"></span>
  <button id="refreshBtn">🔄 Refresh</button>
</div>

<script>
(function() {
  const vscodeApi = acquireVsCodeApi();

  const chatContainer = document.getElementById('chat-container');
  const messageInput = document.getElementById('message-input');
  const sendBtn = document.getElementById('sendBtn');
  const clearBtn = document.getElementById('clearBtn');
  const sessionsBtn = document.getElementById('sessionsBtn');
  const statusIndicator = document.getElementById('status-indicator');
  const disconnectedBanner = document.getElementById('disconnected-banner');
  const bannerText = document.getElementById('banner-text');
  const startServerBtn = document.getElementById('startServerBtn');
  const reconnectBtn = document.getElementById('reconnectBtn');
  const modeSelect = document.getElementById('mode-select');
  const agentSelect = document.getElementById('agent-select');
  const modelBadge = document.getElementById('model-badge');
  const sessionsPanel = document.getElementById('sessions-panel');
  const sessionsList = document.getElementById('sessions-list');
  const sessionsBack = document.getElementById('sessionsBack');
  const sessionIdDisplay = document.getElementById('session-id-display');
  const refreshBtn = document.getElementById('refreshBtn');

  let agents = [];
  let models = [];
  let currentAgent = '';
  let currentModel = '';
  let currentSessionId = '';

  // ---- Envoi message ----
  function sendMessage() {
    const text = messageInput.value.trim();
    if (!text) return;

    // Slash commands
    if (text.startsWith('/')) {
      handleSlashCommand(text);
      messageInput.value = '';
      messageInput.style.height = 'auto';
      return;
    }

    vscodeApi.postMessage({ type: 'sendMessage', text, agent: currentAgent, model: currentModel });
    messageInput.value = '';
    messageInput.style.height = 'auto';
  }

  function handleSlashCommand(cmd) {
    const parts = cmd.split(' ');
    const command = parts[0].toLowerCase();

    switch (command) {
      case '/help':
        appendSystem(
          '**Commandes disponibles :**\\n' +
          '\x60/plan\x60 \u2014 Mode Plan (agent de planification)\\n' +
          '\x60/build\x60 \u2014 Mode Build (agent de r\u00e9alisation)\\n' +
          '\x60/agent <id>\x60 \u2014 Changer d\\'agent\\n' +
          '\x60/model <id>\x60 \u2014 Changer de mod\u00e8le\\n' +
          '\x60/sessions\x60 \u2014 Lister les sessions\\n' +
          '\x60/session <id>\x60 \u2014 Basculer vers une session\\n' +
          '\x60/connect\x60 \u2014 Reconnecter au serveur\\n' +
          '\x60/exit\x60 \u2014 Quitter le chat\\n' +
          '\x60/refresh\x60 \u2014 Recharger agents/mod\u00e8les'
        );
        break;
      case '/plan':
        vscodeApi.postMessage({ type: 'setAgent', agent: 'plan' });
        appendSystem('🔄 Passage en mode **Plan**...');
        break;
      case '/build':
        vscodeApi.postMessage({ type: 'setAgent', agent: 'build' });
        appendSystem('🔄 Passage en mode **Build**...');
        break;
      case '/agent':
        if (parts[1]) {
          vscodeApi.postMessage({ type: 'setAgent', agent: parts[1] });
          appendSystem('🔄 Agent chang\u00E9 : \`' + parts[1] + '\`');
        } else {
          appendSystem('📋 Agents disponibles :\\n' + agents.map(a => '\`' + a.id + '\`' + (a.description ? ' \u2014 ' + a.description : '')).join('\\n'));
        }
        break;
      case '/model':
        if (parts[1]) {
          vscodeApi.postMessage({ type: 'setModel', model: parts[1] });
          appendSystem('🔄 Mod\u00E8le chang\u00E9 : \\u0060' + parts[1] + '\\u0060');
        } else {
          appendSystem('📋 Mod\u00E8les disponibles :\\n' + models.map(m => '\\u0060' + m.id + '\\u0060 (' + m.providerID + ')').join('\\n'));
        }
        break;
      case '/sessions':
        vscodeApi.postMessage({ type: 'listSessions' });
        break;
      case '/session':
        if (parts[1]) {
          vscodeApi.postMessage({ type: 'switchSession', sessionId: parts[1] });
        }
        break;
      case '/connect':
        vscodeApi.postMessage({ type: 'reconnect' });
        appendSystem('🔄 Reconnexion...');
        break;
      case '/exit':
        window.close();
        break;
      case '/refresh':
        vscodeApi.postMessage({ type: 'refreshAgents' });
        vscodeApi.postMessage({ type: 'refreshModels' });
        appendSystem('🔄 Rechargement...');
        break;
      default:
        appendSystem('❌ Commande inconnue : \\u0060' + command + '\\u0060. Tapez /help pour la liste.');
    }
  }

  function appendSystem(text) {
    const div = document.createElement('div');
    div.className = 'message system';
    div.innerHTML = '<div class="content">' + formatMessage(escapeHtml(text)) + '</div>';
    chatContainer.appendChild(div);
    chatContainer.scrollTop = chatContainer.scrollHeight;
  }

  // ---- Event listeners ----
  sendBtn.addEventListener('click', sendMessage);

  messageInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });
  messageInput.addEventListener('input', () => {
    messageInput.style.height = 'auto';
    messageInput.style.height = Math.min(messageInput.scrollHeight, 100) + 'px';
  });

  clearBtn.addEventListener('click', () => vscodeApi.postMessage({ type: 'newSession' }));
  startServerBtn.addEventListener('click', () => vscodeApi.postMessage({ type: 'startServer' }));
  reconnectBtn.addEventListener('click', () => vscodeApi.postMessage({ type: 'reconnect' }));
  refreshBtn.addEventListener('click', () => {
    vscodeApi.postMessage({ type: 'refreshAgents' });
    vscodeApi.postMessage({ type: 'refreshModels' });
    vscodeApi.postMessage({ type: 'getConfig' });
  });
  sessionsBtn.addEventListener('click', () => {
    vscodeApi.postMessage({ type: 'listSessions' });
    sessionsPanel.classList.add('open');
  });
  sessionsBack.addEventListener('click', () => sessionsPanel.classList.remove('open'));

  modeSelect.addEventListener('change', () => {
    const mode = modeSelect.value;
    if (mode) vscodeApi.postMessage({ type: 'setAgent', agent: mode });
  });

  agentSelect.addEventListener('change', () => {
    const agent = agentSelect.value;
    if (agent) vscodeApi.postMessage({ type: 'setAgent', agent });
  });

  // ---- Message handler ----
  window.addEventListener('message', (event) => {
    const msg = event.data;

    switch (msg.type) {
      case 'appendMessage': {
        const div = document.createElement('div');
        div.className = 'message ' + (msg.role || 'assistant');
        const safeText = escapeHtml(msg.text);
        div.innerHTML = '<div class="role-label">' + msg.role + '</div><div class="content">' + formatMessage(safeText) + '</div>';
        chatContainer.appendChild(div);
        chatContainer.scrollTop = chatContainer.scrollHeight;
        break;
      }
      case 'updateLastMessage': {
        const last = chatContainer.lastElementChild;
        if (last) {
          const safeText = escapeHtml(msg.text);
          last.querySelector('.content').innerHTML = formatMessage(safeText);
          chatContainer.scrollTop = chatContainer.scrollHeight;
        }
        break;
      }
      case 'clearChat': {
        chatContainer.innerHTML = '';
        const w = document.createElement('div');
        w.className = 'message system';
        w.innerHTML = '<div class="content">💡 Nouvelle session démarrée.</div>';
        chatContainer.appendChild(w);
        break;
      }
      case 'setConnected': {
        statusIndicator.className = msg.connected ? 'connected' : 'disconnected';
        disconnectedBanner.classList.toggle('hidden', msg.connected);
        if (msg.connected) {
          disconnectedBanner.classList.remove('connecting');
          bannerText.textContent = '🔌 Serveur déconnecté';
          startServerBtn.disabled = false;
          reconnectBtn.disabled = false;
          vscodeApi.postMessage({ type: 'refreshAgents' });
          vscodeApi.postMessage({ type: 'refreshModels' });
          vscodeApi.postMessage({ type: 'getConfig' });
        }
        break;
      }
      case 'setConnecting': {
        if (msg.connecting) {
          disconnectedBanner.classList.remove('hidden');
          disconnectedBanner.classList.add('connecting');
          bannerText.textContent = '⏳ Connexion au serveur...';
          startServerBtn.disabled = true;
          reconnectBtn.disabled = true;
        } else {
          disconnectedBanner.classList.remove('connecting');
          bannerText.textContent = '🔌 Serveur déconnecté';
          startServerBtn.disabled = false;
          reconnectBtn.disabled = false;
        }
        break;
      }
      case 'agentsList': {
        agents = msg.agents || [];
        updateAgentSelect();
        break;
      }
      case 'modelsList': {
        models = msg.models || [];
        updateModelSelect();
        break;
      }
      case 'config': {
        currentAgent = msg.agent || '';
        currentModel = msg.model || '';
        currentSessionId = msg.sessionId || '';
        modelBadge.textContent = currentModel || '';
        sessionIdDisplay.textContent = currentSessionId ? '📄 ' + currentSessionId.slice(0, 8) + '...' : '';
        updateModeSelect();
        updateAgentSelect();
        break;
      }
      case 'sessionsList': {
        const list = msg.sessions || [];
        sessionsList.innerHTML = '';
        if (list.length === 0) {
          sessionsList.innerHTML = '<div class="message system"><div class="content">Aucune session.</div></div>';
        }
        list.forEach(s => {
          const item = document.createElement('div');
          item.className = 'session-item';
          item.innerHTML = '<div class="title">' + escapeHtml(s.title) + '</div><div class="meta">' + s.id.slice(0, 12) + '...' + (s.agent ? ' | agent: ' + s.agent : '') + '</div>';
          item.addEventListener('click', () => {
            vscodeApi.postMessage({ type: 'switchSession', sessionId: s.id });
            sessionsPanel.classList.remove('open');
          });
          sessionsList.appendChild(item);
        });
        break;
      }
    }
  });

  function updateModeSelect() {
    const planAgent = agents.find(a => a.id === 'plan');
    const buildAgent = agents.find(a => a.id === 'build');
    modeSelect.innerHTML = '';
    if (planAgent || buildAgent) {
      if (planAgent) {
        const opt = document.createElement('option');
        opt.value = 'plan'; opt.textContent = '📋 Plan';
        modeSelect.appendChild(opt);
      }
      if (buildAgent) {
        const opt = document.createElement('option');
        opt.value = 'build'; opt.textContent = '🔨 Build';
        modeSelect.appendChild(opt);
      }
      modeSelect.value = currentAgent === 'plan' ? 'plan' : currentAgent === 'build' ? 'build' : '';
    } else {
      const opt = document.createElement('option');
      opt.value = ''; opt.textContent = 'Mode';
      modeSelect.appendChild(opt);
    }
  }

  function updateAgentSelect() {
    const currentVal = agentSelect.value;
    agentSelect.innerHTML = '<option value="">Agent</option>';
    const shown = agents.filter(a => a.mode !== 'subagent');
    shown.forEach(a => {
      const opt = document.createElement('option');
      opt.value = a.id; opt.textContent = a.id + (a.description ? ' (' + a.description + ')' : '');
      agentSelect.appendChild(opt);
    });
    if (currentAgent && shown.some(a => a.id === currentAgent)) agentSelect.value = currentAgent;
  }

  function updateModelSelect() {
    // models are shown in badge only, no dropdown for now
  }

  function escapeHtml(text) {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function formatMessage(text) {
    let lines = text.split('\\\\n');
    let inCodeBlock = false;
    let formatted = '';
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line.startsWith('\`\`\`')) {
        if (inCodeBlock) { formatted += '</code></pre>'; inCodeBlock = false; }
        else { formatted += '<pre><code>'; inCodeBlock = true; }
        continue;
      }
      if (inCodeBlock) { formatted += line + '\\\\n'; }
      else {
        let p = line
          .replace(/\\*\\*(.+?)\\*\\*/g, '<strong>$1</strong>')
          .replace(/\`([^\`]+)\`/g, '<code>$1</code>')
          .replace(/https?:\\/\\/[^\\s]+/g, '<a href="$&" target="_blank">$&</a>');
        formatted += p + '<br>';
      }
    }
    if (inCodeBlock) formatted += '</code></pre>';
    return formatted;
  }
})();
</script>
</body>
</html>`;
  }
}
