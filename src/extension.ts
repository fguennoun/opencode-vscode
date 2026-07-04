/**
 * ============================================================
 *  extension.ts - Point d'entrée de l'extension OpenCode VS Code
 * ============================================================
 *
 * Ce fichier est le point d'entrée principal. VS Code l'exécute
 * quand l'extension est activée (voir "activationEvents" dans package.json).
 *
 * Concepts VS Code utilisés ici :
 *   - activationEvents : moment où l'extension est chargée
 *   - context.subscriptions : liste des ressources à nettoyer à la désactivation
 *   - commands.registerCommand : enregistrer des commandes utilisateur
 *   - window.registerWebviewViewProvider : créer une vue personnalisée (le chat)
 *   - window.createStatusBarItem : icône dans la barre d'état
 * ============================================================
 */

// VS Code fournit son API via le module 'vscode'
import * as vscode from "vscode";

// Nos modules personnalisés
import { OpenCodeClient } from "./opencode/client";
import { OpenCodeChatPanel } from "./chat/ChatPanelProvider";

// Variables globales à l'extension (accessibles partout dans ce fichier)
let client: OpenCodeClient;
let chatPanelProvider: OpenCodeChatPanel;
let statusBarItem: vscode.StatusBarItem;
let serverTerminal: vscode.Terminal | undefined;

// ------------------------------------------------------------------
//  activate()
//  Appelée automatiquement par VS Code au démarrage de l'extension
//  Reçoit un ExtensionContext contenant les ressources de l'extension
// ------------------------------------------------------------------
export function activate(context: vscode.ExtensionContext) {
  console.log("OpenCode VS Code : activation...");

  // 1. Créer le client qui communique avec le serveur OpenCode
  client = new OpenCodeClient();

  // 2. Créer le provider du panneau de chat (webview)
  chatPanelProvider = new OpenCodeChatPanel(context, client);

  // 3. Créer l'icône dans la barre d'état (status bar)
  statusBarItem = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Right, // côté droit de la barre
    100 // priorité d'affichage
  );
  statusBarItem.command = "opencode-vscode.openChat"; // clic -> ouvre le chat
  statusBarItem.text = "$(symbol-event) OpenCode";
  statusBarItem.tooltip = "Cliquer pour ouvrir le chat OpenCode";
  statusBarItem.show();

  // 4. Enregistrer toutes les commandes et providers
  registerCommands(context);
  registerViews(context);

  // 5. Tentative de connexion au serveur OpenCode
  tryConnect();
}

// ------------------------------------------------------------------
//  registerCommands()
//  Enregistre les commandes qui pourront être appelées depuis :
//    - Les raccourcis clavier (keybindings)
//    - Les menus contextuels (clic droit)
//    - La palette de commandes (Ctrl+Shift+P)
// ------------------------------------------------------------------
function registerCommands(context: vscode.ExtensionContext) {
  // Ouvre le panneau de chat dans la barre latérale
  const openChat = vscode.commands.registerCommand(
    "opencode-vscode.openChat",
    () => {
      vscode.commands.executeCommand("workbench.view.extension.opencode-vscode");
    }
  );

  // Ajoute le fichier actuellement ouvert au contexte du chat
  const addFile = vscode.commands.registerCommand(
    "opencode-vscode.addFileToChat",
    async (uri: vscode.Uri) => {
      const document = await vscode.workspace.openTextDocument(uri);
      const content = document.getText();
      const fileName = uri.path.split("/").pop() || uri.fsPath;
      client.sendMessage(
        `Voici le fichier \`${fileName}\`:\n\`\`\`${document.languageId}\n${content}\n\`\`\``,
        () => {}
      );
      chatPanelProvider.appendMessage("user", `Fichier ajouté : ${fileName}`);
      vscode.commands.executeCommand("workbench.view.extension.opencode-vscode");
    }
  );

  // Ajoute la sélection de code au contexte du chat
  const addSelection = vscode.commands.registerCommand(
    "opencode-vscode.addSelectionToChat",
    () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor || editor.selection.isEmpty) return;
      const code = editor.document.getText(editor.selection);
      const lang = editor.document.languageId;
      chatPanelProvider.appendMessage("user", `\`\`\`${lang}\n${code}\n\`\`\``);
      vscode.commands.executeCommand("workbench.view.extension.opencode-vscode");
    }
  );

  // Crée une nouvelle session de chat
  const newSession = vscode.commands.registerCommand(
    "opencode-vscode.newSession",
    () => {
      chatPanelProvider.clearChat();
      vscode.window.showInformationMessage("Nouvelle session OpenCode démarrée");
    }
  );

  // Démarre le serveur OpenCode dans un terminal VS Code intégré
  const startServer = vscode.commands.registerCommand(
    "opencode-vscode.startServer",
    () => {
      if (serverTerminal) {
        serverTerminal.show();
        return;
      }
      serverTerminal = vscode.window.createTerminal("OpenCode Server");
      serverTerminal.sendText("opencode serve");
      serverTerminal.show();
      vscode.window.onDidCloseTerminal((t) => {
        if (t === serverTerminal) serverTerminal = undefined;
      });
      console.log("OpenCode: serveur démarré, tentative de connexion...");
      chatPanelProvider.setConnecting(true);
      // Polling : essaie toutes les 2s pendant 30s max
      let attempts = 0;
      const maxAttempts = 15;
      const poll = setInterval(async () => {
        attempts++;
        console.log(`OpenCode: tentative de connexion #${attempts}`);
        const connected = await tryConnect();
        if (connected) {
          console.log("OpenCode: connecté !");
          clearInterval(poll);
          chatPanelProvider.setConnecting(false);
        } else if (attempts >= maxAttempts) {
          console.log("OpenCode: échec de connexion après 30s");
          clearInterval(poll);
          chatPanelProvider.setConnecting(false);
        }
      }, 2000);
    }
  );

  // Arrête le serveur OpenCode
  const stopServer = vscode.commands.registerCommand(
    "opencode-vscode.stopServer",
    () => {
      if (serverTerminal) {
        serverTerminal.dispose();
        serverTerminal = undefined;
      }
      client.disconnect();
      updateConnectionStatus(false);
    }
  );

  // Reconnecte au serveur OpenCode
  const reconnect = vscode.commands.registerCommand(
    "opencode-vscode.reconnect",
    () => {
      tryConnect();
    }
  );

  context.subscriptions.push(openChat, addFile, addSelection, newSession, startServer, stopServer, reconnect);
}

// ------------------------------------------------------------------
//  registerViews()
//  Enregistre les vues personnalisées dans l'interface VS Code
// ------------------------------------------------------------------
function registerViews(context: vscode.ExtensionContext) {
  // Enregistre le provider du panneau de chat
  // "opencode-vscode.chatPanel" correspond à l'ID déclaré dans package.json
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(
      "opencode-vscode.chatPanel",
      chatPanelProvider
    )
  );
}

// ------------------------------------------------------------------
//  tryConnect()
//  Tente de se connecter au serveur OpenCode au démarrage
// ------------------------------------------------------------------
function updateConnectionStatus(connected: boolean) {
  if (connected) {
    statusBarItem.text = "$(symbol-event) OpenCode";
    statusBarItem.tooltip = "Connecté au serveur OpenCode";
  } else {
    statusBarItem.text = "$(warning) OpenCode (déconnecté)";
    statusBarItem.tooltip = "Serveur OpenCode introuvable - lancer 'opencode serve'";
  }
  chatPanelProvider.setConnected(connected);
}

async function tryConnect(): Promise<boolean> {
  const config = vscode.workspace.getConfiguration("opencode-vscode");
  const host = config.get<string>("serverHost", "127.0.0.1");
  const port = config.get<number>("serverPort", 4096);

  const connected = await client.connect(host, port);
  updateConnectionStatus(connected);
  return connected;
}

// ------------------------------------------------------------------
//  deactivate()
//  Appelée par VS Code quand l'extension est désactivée
//  Nettoie les ressources (important pour éviter les fuites mémoire)
// ------------------------------------------------------------------
export function deactivate() {
  if (client) client.disconnect();
  if (statusBarItem) statusBarItem.dispose();
}
