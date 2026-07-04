/**
 * ============================================================
 *  ChatPanelProvider.ts - Panneau de chat pour OpenCode
 * ============================================================
 *
 * Ce fichier crée un panneau de discussion dans la barre latérale
 * de VS Code. C'est une WebView : une page HTML/JS affichée dans l'IDE.
 *
 * Concepts VS Code utilisés :
 *   - WebviewViewProvider : interface pour fournir une vue webview
 *   - Webview.postMessage() : envoyer un message à la webview (VS Code -> Web)
 *   - Webview.onDidReceiveMessage : recevoir un message du Web (Web -> VS Code)
 *
 * Architecture des communications :
 *   Extension (TypeScript)  <--postMessage/onDidReceiveMessage-->  WebView (HTML/JS)
 *
 * Le HTML est généré par la méthode getHtml(). Il contient :
 *   - L'interface du chat (messages, input, boutons)
 *   - Le JavaScript qui gère l'envoi/l'affichage des messages
 *   - Du CSS qui utilise les variables CSS de VS Code pour le thème
 * ============================================================
 */

import * as vscode from "vscode";
import { OpenCodeClient } from "../opencode/client";

/**
 * WebviewViewProvider est l'interface VS Code qui permet de créer
 * une vue personnalisée dans la barre latérale.
 */
export class OpenCodeChatPanel implements vscode.WebviewViewProvider {
  /**
   * Identifiant unique de la vue. Doit correspondre à celui déclaré
   * dans package.json (contributes.views).
   */
  public static readonly viewType = "opencode-vscode.chatPanel";

  private _view?: vscode.WebviewView;
  private _connected = false;

  constructor(
    private _context: vscode.ExtensionContext,
    private _client: OpenCodeClient
  ) {}

  /**
   * Met à jour l'état de connexion affiché dans le chat.
   */
  setConnected(connected: boolean): void {
    this._connected = connected;
    this._view?.webview.postMessage({
      type: "setConnected",
      connected,
    });
  }

  /**
   * Affiche "Connexion en cours..." dans le bandeau.
   */
  setConnecting(connecting: boolean): void {
    this._view?.webview.postMessage({
      type: "setConnecting",
      connecting,
    });
  }

  get connected(): boolean {
    return this._connected;
  }

  /**
   * Ajoute un message dans le chat (utile pour les messages système).
   */
  appendMessage(role: "user" | "assistant" | "system", text: string): void {
    this._view?.webview.postMessage({
      type: "appendMessage",
      role,
      text,
    });
  }

  /**
   * Vide le chat.
   */
  clearChat(): void {
    this._view?.webview.postMessage({ type: "clearChat" });
  }

  /**
   * resolveWebviewView() est appelée par VS Code quand la vue
   * doit être affichée (première ouverture ou retour à la vue).
   *
   * C'est ici qu'on initialise l'HTML et les gestionnaires d'événements.
   */
  resolveWebviewView(
    webviewView: vscode.WebviewView,
    _context: vscode.WebviewViewResolveContext,
    _token: vscode.CancellationToken
  ): void {
    this._view = webviewView;

    // Configuration de la webview
    webviewView.webview.options = {
      enableScripts: true,         // Permet d'exécuter du JavaScript
      localResourceRoots: [this._context.extensionUri],
    };

    // Génère et charge le HTML de la webview
    webviewView.webview.html = this._getHtml();

    // Envoie l'état de connexion actuel (la vue peut se charger après tryConnect)
    webviewView.webview.postMessage({
      type: "setConnected",
      connected: this._connected,
    });

    /**
     * onDidReceiveMessage() reçoit les messages envoyés par la webview
     * via acquireVsCodeApi().postMessage().
     *
     * Types de messages reçus :
     *   "sendMessage" -> l'utilisateur a envoyé un message
     *   "clearChat"   -> l'utilisateur a vidé le chat
     *   "startServer" -> l'utilisateur clique sur "Démarrer"
     *   "reconnect"   -> l'utilisateur clique sur "Reconnecter"
     */
    webviewView.webview.onDidReceiveMessage(async (message) => {
      switch (message.type) {
        case "sendMessage":
          await this._handleSendMessage(message.text);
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
      }
    });
  }

  /**
   * Gère l'envoi d'un message à l'IA OpenCode.
   *
   * Étapes :
   *   1. Affiche le message de l'utilisateur dans le chat
   *   2. Affiche un indicateur "En cours..."
   *   3. Envoie la requête au serveur OpenCode
   *   4. Remplace l'indicateur par la réponse
   */
  private async _handleSendMessage(text: string): Promise<void> {
    if (!text.trim()) return;

    // Message de l'utilisateur
    this._appendMessage("user", text);

    // Si déconnecté, tente une reconnexion automatique avant d'abandonner
    if (!this._connected) {
      this._appendMessage("assistant", "⏳ _Tentative de connexion au serveur..._");
      this.setConnecting(true);
      vscode.commands.executeCommand("opencode-vscode.reconnect");
      // Attend un peu que la connexion s'établisse
      await new Promise(r => setTimeout(r, 2000));
      this.setConnecting(false);
      if (!this._connected) {
        // Toujours pas connecté -> message d'erreur
        this._updateLastMessage(
          "⚠️ **Non connecté au serveur OpenCode.**\n\n" +
          "Cliquez sur **▶ Démarrer** ci-dessus pour lancer le serveur, ou ouvrez un terminal et tapez `opencode serve`.\n\n" +
          "Vous pouvez aussi configurer la connexion dans les paramètres VS Code (`opencode-vscode.*`)."
        );
        return;
      }
    }

    // Indicateur de chargement dans l'attente de la réponse
    this._appendMessage("assistant", "⏳ _Réflexion en cours..._");

    // Envoie la requête et reçoit la réponse
    const response = await this._client.sendMessage(text, (_chunk) => {
      // Ici on pourrait mettre à jour le message en streaming
    });

    // Remplace "Réflexion en cours..." par la réponse réelle
    this._updateLastMessage(response);
  }

  /**
   * Ajoute un message au chat via la webview.
   */
  private _appendMessage(role: "user" | "assistant" | "system", text: string): void {
    this._view?.webview.postMessage({ type: "appendMessage", role, text });
  }

  /**
   * Met à jour le dernier message (utilisé après le streaming).
   */
  private _updateLastMessage(text: string): void {
    this._view?.webview.postMessage({ type: "updateLastMessage", text });
  }

  /**
   * Génère le HTML complet de la webview.
   *
   * C'est une application HTML/JS complète qui tourne dans la webview.
   *
   * Points importants :
   *   - acquireVsCodeApi() : fonction VS Code qui permet la communication
   *   - postMessage() : envoyer un message à l'extension
   *   - window.addEventListener("message") : recevoir les messages
   *   - Les variables CSS --vscode-* suivent le thème VS Code
   */
  private _getHtml(): string {
    return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>OpenCode Chat</title>
  <style>
    /* ---- Utilisation des variables CSS de VS Code pour le thème ---- */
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

    /* ---- En-tête avec le statut de connexion ---- */
    #header {
      padding: 6px 10px;
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      border-bottom: 1px solid var(--vscode-panel-border);
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    #status-indicator {
      display: inline-block;
      width: 8px;
      height: 8px;
      border-radius: 50%;
      margin-right: 6px;
    }
    #status-indicator.connected { background: #4ecdc4; }
    #status-indicator.disconnected { background: #ff6b6b; }

    /* ---- Zone des messages ---- */
    #chat-container {
      flex: 1;
      overflow-y: auto;
      padding: 10px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    /* ---- Style des messages ---- */
    .message {
      padding: 8px 12px;
      border-radius: 6px;
      max-width: 95%;
      word-wrap: break-word;
      white-space: pre-wrap;
      line-height: 1.5;
      animation: fadeIn 0.2s ease;
    }
    @keyframes fadeIn {
      from { opacity: 0; transform: translateY(4px); }
      to { opacity: 1; transform: translateY(0); }
    }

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
      margin-bottom: 4px;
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
      padding: 10px;
      border-radius: 4px;
      overflow-x: auto;
      margin: 6px 0;
      border: 1px solid var(--vscode-panel-border);
    }
    .message .content pre code {
      background: none;
      padding: 0;
      font-size: 12px;
    }

    /* ---- Zone de saisie ---- */
    #input-container {
      display: flex;
      gap: 4px;
      padding: 8px;
      border-top: 1px solid var(--vscode-panel-border);
      background: var(--vscode-sideBar-background);
    }
    #message-input {
      flex: 1;
      padding: 6px 10px;
      border: 1px solid var(--vscode-input-border);
      background: var(--vscode-input-background);
      color: var(--vscode-input-foreground);
      border-radius: 4px;
      resize: none;
      font-family: var(--vscode-font-family);
      font-size: var(--vscode-font-size);
      min-height: 28px;
      max-height: 120px;
      outline: none;
    }
    #message-input:focus {
      border-color: var(--vscode-focusBorder);
    }
    #message-input::placeholder {
      color: var(--vscode-input-placeholderForeground);
    }
    #input-container button {
      background: var(--vscode-button-background);
      color: var(--vscode-button-foreground);
      border: none;
      padding: 4px 12px;
      border-radius: 4px;
      cursor: pointer;
      font-size: var(--vscode-font-size);
      font-weight: 500;
    }
    #input-container button:hover {
      background: var(--vscode-button-hoverBackground);
    }
    #input-container button.icon-btn {
      background: transparent;
      border: 1px solid var(--vscode-panel-border);
      color: var(--vscode-foreground);
      padding: 4px 8px;
      opacity: 0.7;
    }
    #input-container button.icon-btn:hover {
      opacity: 1;
      background: var(--vscode-list-hoverBackground);
    }

    /* ---- Message de déconnexion avec bouton d'action ---- */
    .disconnected-banner {
      background: var(--vscode-inputValidation-warningBackground);
      border: 1px solid var(--vscode-inputValidation-warningBorder);
      color: var(--vscode-inputValidation-warningForeground);
      padding: 8px 12px;
      border-radius: 4px;
      margin: 0 10px 6px 10px;
      font-size: 12px;
      display: flex;
      align-items: center;
      gap: 8px;
      justify-content: center;
    }
    .disconnected-banner button {
      background: var(--vscode-button-background);
      color: var(--vscode-button-foreground);
      border: none;
      padding: 3px 10px;
      border-radius: 3px;
      cursor: pointer;
      font-size: 11px;
      font-weight: 600;
      white-space: nowrap;
    }
    .disconnected-banner button:hover {
      background: var(--vscode-button-hoverBackground);
    }
    .disconnected-banner button:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
    .disconnected-banner.connecting {
      border-color: var(--vscode-focusBorder);
    }
  </style>
</head>
<body>

  <!-- En-tête avec statut de connexion -->
  <div id="header">
    <span>
      <span id="status-indicator" class="disconnected"></span>
      OpenCode
    </span>
    <button class="icon-btn" id="clearBtn" title="Nouvelle session">+</button>
  </div>

  <!-- Bannière de déconnexion (cachée par défaut) -->
  <div id="disconnected-banner" class="disconnected-banner" style="display:none;">
    <span id="banner-text">🔌 Serveur déconnecté</span>
    <button id="startServerBtn">▶ Démarrer</button>
    <button id="reconnectBtn">🔄 Reconnecter</button>
  </div>

  <!-- Zone d'affichage des messages -->
  <div id="chat-container">
    <div class="message system">
      <div class="content">
        💡 Connectez-vous au serveur OpenCode avec <code>opencode serve</code> dans un terminal.<br>
        Utilisez les commandes du menu contextuel (clic droit) pour ajouter du code.
      </div>
    </div>
  </div>

  <!-- Zone de saisie -->
  <div id="input-container">
    <textarea id="message-input" rows="1" placeholder="Posez une question à OpenCode... (Entrée pour envoyer, Maj+Entrée pour sauter une ligne)"></textarea>
    <button id="sendBtn" title="Envoyer">➤</button>
  </div>

  <script>
    (function() {
      // acquireVsCodeApi() est fourni par VS Code dans les webviews
      // Il permet de communiquer avec l'extension hôte
      const vscodeApi = acquireVsCodeApi();

      // Références aux éléments du DOM
      const chatContainer = document.getElementById('chat-container');
      const messageInput = document.getElementById('message-input');
      const sendBtn = document.getElementById('sendBtn');
      const clearBtn = document.getElementById('clearBtn');
      const statusIndicator = document.getElementById('status-indicator');
      const disconnectedBanner = document.getElementById('disconnected-banner');
      const bannerText = document.getElementById('banner-text');
      const startServerBtn = document.getElementById('startServerBtn');
      const reconnectBtn = document.getElementById('reconnectBtn');

      /**
       * Envoie un message à l'extension VS Code.
       * L'extension le reçoit via onDidReceiveMessage().
       */
      function sendMessage() {
        const text = messageInput.value.trim();
        if (!text) return;

        // Envoie le message à l'extension (TypeScript)
        vscodeApi.postMessage({ type: 'sendMessage', text });

        // Vide le champ de saisie
        messageInput.value = '';
        messageInput.style.height = 'auto';
      }

      // ---- Écouteurs d'événements (Event Listeners) ----

      // Clic sur le bouton Envoyer
      sendBtn.addEventListener('click', sendMessage);

      // Touche Entrée pour envoyer (Maj+Entrée pour nouvelle ligne)
      messageInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          sendMessage();
        }
      });

      // Ajuste automatiquement la hauteur du textarea
      messageInput.addEventListener('input', () => {
        messageInput.style.height = 'auto';
        messageInput.style.height = Math.min(messageInput.scrollHeight, 120) + 'px';
      });

      // Bouton Nouvelle session
      clearBtn.addEventListener('click', () => {
        vscodeApi.postMessage({ type: 'clearChat' });
      });

      // Bouton Démarrer le serveur
      startServerBtn.addEventListener('click', () => {
        vscodeApi.postMessage({ type: 'startServer' });
      });

      // Bouton Reconnecter
      reconnectBtn.addEventListener('click', () => {
        vscodeApi.postMessage({ type: 'reconnect' });
      });

      /**
       * Réception des messages de l'extension VS Code.
       * window.addEventListener('message') capte les postMessage() envoyés
       * par la partie TypeScript de l'extension.
       */
      window.addEventListener('message', (event) => {
        const msg = event.data;

        switch (msg.type) {
          // Ajouter un message dans le chat
          case 'appendMessage': {
            const div = document.createElement('div');
            div.className = 'message ' + (msg.role || 'assistant');

            // Échappe le HTML pour éviter les injections XSS
            const safeText = escapeHtml(msg.text);

            div.innerHTML = '<div class="role-label">' + msg.role + '</div><div class="content">' + formatMessage(safeText) + '</div>';
            chatContainer.appendChild(div);
            chatContainer.scrollTop = chatContainer.scrollHeight;
            break;
          }

          // Mettre à jour le dernier message (après chargement)
          case 'updateLastMessage': {
            const lastMessage = chatContainer.lastElementChild;
            if (lastMessage) {
              const safeText = escapeHtml(msg.text);
              lastMessage.querySelector('.content').innerHTML = formatMessage(safeText);
              chatContainer.scrollTop = chatContainer.scrollHeight;
            }
            break;
          }

          // Vider le chat
          case 'clearChat': {
            chatContainer.innerHTML = '';
            // Message d'accueil
            const welcome = document.createElement('div');
            welcome.className = 'message system';
            welcome.innerHTML = '<div class="content">💡 Nouvelle session démarrée.</div>';
            chatContainer.appendChild(welcome);
            break;
          }

          // Mettre à jour l'indicateur de connexion
          case 'setConnected': {
            statusIndicator.className = msg.connected ? 'connected' : 'disconnected';
            disconnectedBanner.style.display = msg.connected ? 'none' : 'flex';
            if (msg.connected) {
              disconnectedBanner.className = 'disconnected-banner';
              bannerText.textContent = '🔌 Serveur déconnecté';
              startServerBtn.disabled = false;
              reconnectBtn.disabled = false;
            }
            break;
          }

          // Afficher "Connexion en cours..."
          case 'setConnecting': {
            if (msg.connecting) {
              disconnectedBanner.style.display = 'flex';
              disconnectedBanner.className = 'disconnected-banner connecting';
              bannerText.textContent = '⏳ Connexion au serveur...';
              startServerBtn.disabled = true;
              reconnectBtn.disabled = true;
            } else {
              disconnectedBanner.className = 'disconnected-banner';
              bannerText.textContent = '🔌 Serveur déconnecté';
              startServerBtn.disabled = false;
              reconnectBtn.disabled = false;
            }
            break;
          }
        }
      });

      /**
       * Échappe les caractères HTML pour la sécurité (XSS prevention).
       */
      function escapeHtml(text) {
        return text
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;');
      }

      /**
       * Formate un message avec support basique du markdown :
       * - **gras** -> strong
       * - \`code\` -> inline code
       * - \`\`\`...\`\`\` -> blocks de code
       * - Lien -> hyperlink
       */
      function formatMessage(text) {
        // Traduit les retours à la ligne en <br>
        // Mais d'abord on protège les blocs de code
        let lines = text.split('\\n');
        let inCodeBlock = false;
        let formatted = '';

        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];

          if (line.startsWith('\`\`\`')) {
            if (inCodeBlock) {
              formatted += '</code></pre>';
              inCodeBlock = false;
            } else {
              formatted += '<pre><code>';
              inCodeBlock = true;
            }
            continue;
          }

          if (inCodeBlock) {
            formatted += line + '\\n';
          } else {
            // Traitement inline : gras, code, liens
            let processed = line
              .replace(/\\*\\*(.+?)\\*\\*/g, '<strong>$1</strong>')
              .replace(/\`([^\`]+)\`/g, '<code>$1</code>')
              .replace(/https?:\\/\\/[^\\s]+/g, '<a href="$&" target="_blank">$&</a>');

            formatted += processed + '<br>';
          }
        }

        if (inCodeBlock) {
          formatted += '</code></pre>';
        }

        return formatted;
      }
    })();
  </script>
</body>
</html>`;
  }
}
