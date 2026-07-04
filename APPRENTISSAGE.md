# Apprendre à créer des extensions VS Code avec OpenCode

Ce document explique en détail comment fonctionne **chaque fichier** de l'extension OpenCode VS Code, pour vous aider à comprendre et créer vos propres extensions.

---

## Table des matières

1. [Architecture d'une extension VS Code](#1-architecture-dune-extension-vs-code)
2. [package.json - Le manifeste](#2-packagejson---le-manifeste)
3. [extension.ts - Le point d'entrée](#3-extensionts---le-point-dentrée)
4. [client.ts - Communication avec OpenCode](#4-clientts---communication-avec-opencode)
5. [ChatPanelProvider.ts - L'interface WebView](#5-chatpanelproviderts---linterface-webview)
6. [Aller plus loin](#6-aller-plus-loin)

---

## 1. Architecture d'une extension VS Code

```
┌─────────────────────────────────────────────────────────────┐
│                    VS Code (Electron)                       │
│  ┌──────────────────────────────────────────────────────┐   │
│  │              Extension Host (processus séparé)       │   │
│  │  ┌──────────────┐  ┌──────────────┐  ┌────────────┐  │   │
│  │  │ extension.ts │  │  client.ts   │  │   Chat     │  │   │
│  │  │ (point       │◄─┤  (SDK        │  │   Panel    │  │   │
│  │  │  d'entrée)   │  │   OpenCode)  │  │  (WebView) │  │   │
│  │  └──────┬───────┘  └──────┬───────┘  └─────┬──────┘  │   │
│  │         │                  │               │         │   │
│  │         └──────────────────┴───────────────┘         │   │
│  │                        │                             │   │
│  └────────────────────────┼─────────────────────────────┘   │
│                           │ HTTP                            │
│  ┌────────────────────────┼──────────────────────────────┐  │
│  │    opencode serve      │   http://127.0.0.1:4096      │  │
│  │    (Serveur OpenCode)  ◄──────────────────────────────┘  │
│  └───────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────┘
```

### Points clés à comprendre

Une extension VS Code :
- **N'est pas une application web standalone** - elle s'exécute dans l'"Extension Host" de VS Code
- **A accès à l'API complète de VS Code** (éditeur, fichiers, fenêtres, etc.)
- **Peut créer des interfaces HTML** via les WebViews
- **Est écrite en TypeScript** (ou JavaScript)
- **Est compilée** avant d'être exécutée

VS Code fournit des **API spécialisées** via le module `vscode` :
- `vscode.window` : tout ce qui touche à l'interface (éditeurs, panneaux, barre d'état)
- `vscode.commands` : enregistrer et exécuter des commandes
- `vscode.workspace` : accès aux fichiers et à la configuration
- `vscode.languages` : intégration avec le langage (complétion, diagnostics)

---

## 2. package.json - Le manifeste

Fichier : `package.json`

Le `package.json` d'une extension VS Code n'est **pas** un simple fichier de dépendances. C'est le **manifeste** qui déclare à VS Code ce que fait l'extension.

### Les champs importants

```json
{
  "name": "opencode-vscode",
  "displayName": "OpenCode VS Code",
  "activationEvents": ["onStartupFinished"],
  "main": "./out/extension.js",
  "contributes": { ... }
}
```

| Champ | Rôle |
|---|---|
| `name` | Identifiant unique de l'extension (slug) |
| `displayName` | Nom affiché dans le marketplace |
| `activationEvents` | Quand l'extension est chargée en mémoire |
| `main` | Point d'entrée compilé (fichier .js) |
| `contributes` | Tout ce que l'extension ajoute à VS Code |

### activationEvents

Déclencheurs d'activation possibles :

```json
"activationEvents": [
  "onStartupFinished"           // Au démarrage de VS Code
  "onCommand:extension.foo"     // Quand une commande est appelée
  "onLanguage:javascript"       // Quand un fichier JS est ouvert
  "*"                           // Au tout début (déconseillé)
]
```

Notre extension utilise `onStartupFinished` pour se connecter au serveur OpenCode dès que VS Code est prêt.

### contributes

Ce champ déclare à VS Code ce que l'extension apporte :

```json
"contributes": {
  "commands": [...],         // Nouvelles commandes
  "keybindings": [...],      // Raccourcis clavier
  "menus": {...},            // Éléments de menu contextuel
  "viewsContainers": {...},  // Conteneurs dans la barre d'activité
  "views": {...},            // Vues dans l'interface
  "configuration": {...}     // Paramètres utilisateur
}
```

Chaque section est expliquée ci-dessous.

### commands vs keybindings vs menus

Ces trois concepts sont liés mais distincts :

```
commands : des actions identifiées par une chaîne (ex: "opencode-vscode.openChat")
keybindings : associent une touche à une commande
menus : associent un emplacement (clic droit) à une commande
```

**Une commande doit d'abord exister** (déclarée dans `commands`) avant de pouvoir être utilisée dans `keybindings` ou `menus`.

### viewsContainers et views

```json
"viewsContainers": {
  "activitybar": [
    {
      "id": "opencode-vscode",
      "title": "OpenCode",
      "icon": "$(symbol-parameter)"
    }
  ]
},
"views": {
  "opencode-vscode": [
    {
      "type": "webview",
      "id": "opencode-vscode.chatPanel",
      "name": "Chat"
    }
  ]
}
```

Ce système crée :
1. Une **icône** dans la barre d'activité (à gauche dans VS Code)
2. Un **panneau** accessible via cette icône
3. Le panneau est une **webview** (page HTML) nommée "Chat"

L'icône utilise la syntaxe `$(iconName)` des [Product Icon References](https://code.visualstudio.com/api/references/icons-in-labels) de VS Code.

### configuration

Déclare les paramètres modifiables par l'utilisateur :

```json
"configuration": {
  "title": "OpenCode VS Code",
  "properties": {
    "opencode-vscode.serverPort": {
      "type": "number",
      "default": 4096,
      "description": "Port du serveur OpenCode"
    }
  }
}
```

Ces paramètres apparaissent dans `Ctrl+,` (Settings) et sont accessibles dans le code via :
```typescript
const config = vscode.workspace.getConfiguration("opencode-vscode");
const port = config.get<number>("serverPort", 4096);
```

---

## 3. extension.ts - Le point d'entrée

Fichier : `src/extension.ts`

### Le cycle de vie d'une extension

```
VS Code démarre
    │
    ▼
Vérifie les activationEvents
    │
    ▼
Charge l'extension en mémoire
    │
    ▼
Appelle activate(context)
    │
    ├── Enregistre les commandes
    ├── Enregistre les providers
    └── Initialise les ressources
    │
    ▼
L'extension est active...
    │
    ▼
VS Code se ferme
    │
    ▼
Appelle deactivate()
```

### activate()

```typescript
export function activate(context: vscode.ExtensionContext) {
  // 1. Créer les objets métier
  const client = new OpenCodeClient();

  // 2. Enregistrer les ressources dans context.subscriptions
  context.subscriptions.push(
    vscode.commands.registerCommand("ma-commande", () => { ... })
  );

  // 3. Initialiser
  tryConnect();
}
```

`context.subscriptions` est un **tableau de nettoyage (disposables)**. Quand l'extension est désactivée, VS Code appelle `.dispose()` sur chaque élément. Cela évite les fuites mémoire.

### registerCommand()

```typescript
vscode.commands.registerCommand("id-de-la-commande", callback)
```

- `"id-de-la-commande"` doit correspondre au `command` défini dans package.json
- `callback` est la fonction exécutée quand l'utilisateur déclenche la commande

### createStatusBarItem()

```typescript
const item = vscode.window.createStatusBarItem(
  vscode.StatusBarAlignment.Right, // Droite = côté notifications
  100                               // Priorité (plus haut = plus à gauche)
);
item.text = "$(symbol-parameter) OpenCode";
item.command = "opencode-vscode.openChat"; // Action au clic
item.show();
```

---

## 4. client.ts - Communication avec OpenCode

Fichier : `src/opencode/client.ts`

### Principe

On utilise le SDK officiel `@opencode-ai/sdk` pour dialoguer avec le serveur OpenCode via HTTP.

### Pourquoi un import dynamique ?

```typescript
const sdk = await import("@opencode-ai/sdk/client");
```

Le SDK est un module **ESM** (`"type": "module"` dans son package.json).
VS Code exécute les extensions en **CommonJS**.
Un module ESM ne peut pas être importé avec `import` statique depuis un module CommonJS.
On utilise donc `import()` dynamique, qui fonctionne comme une promesse.

### L'appel API typique

```typescript
// 1. Créer le client HTTP
const client = sdk.createOpencodeClient({
  baseUrl: "http://127.0.0.1:4096"
});

// 2. Vérifier que le serveur est vivant
const health = await client.global.health();
// → { data: { healthy: true, version: "1.17.13" } }

// 3. Créer une session (conversation)
const session = await client.session.create({
  body: { title: "Ma session" }
});

// 4. Envoyer un message
const result = await client.session.prompt({
  path: { id: session.data.id },
  body: {
    parts: [{ type: "text", text: "Bonjour !" }]
  }
});

// 5. Lire la réponse
const reponse = result.data.parts
  .filter(p => p.type === "text")
  .map(p => p.text)
  .join("\n");
```

### Gestion d'erreurs

```typescript
try {
  const health = await client.global.health();
} catch (err) {
  // Le serveur n'est pas joignable
  // Peut-être que 'opencode serve' n'est pas lancé
  console.error("Erreur de connexion:", err);
}
```

---

## 5. ChatPanelProvider.ts - L'interface WebView

Fichier : `src/chat/ChatPanelProvider.ts`

### Qu'est-ce qu'une WebView ?

Une **WebView** est une page HTML complète qui s'affiche dans VS Code. Contrairement à une page web normale, elle :
- Ne peut pas accéder à Internet (par défaut)
- Peut communiquer avec l'extension via `postMessage()`
- Utilise les variables CSS de VS Code pour le thème
- Est isolée du reste de VS Code pour la sécurité

### Architecture de communication

```
┌──────────────────────────────────────────────────────────┐
│                    Extension Host                        │
│  ┌────────────────────────────────────────────────────┐  │
│  │                   WebView                          │  │
│  │                                                    │  │
│  │  TypeScript          │  postMessage()              │  │
│  │  (ChatPanelProvider) │──────────────► HTML/JS      │  │
│  │                      │                             │  │
│  │  onDidReceiveMessage │◄────────────── postMessage()│  │
│  │                      │                             │  │
│  └────────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────┘
```

### WebviewViewProvider

```typescript
export class MonProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = "mon-extension.maVue";

  resolveWebviewView(webviewView, context, token) {
    // 1. Activer les scripts
    webviewView.webview.options.enableScripts = true;

    // 2. Fournir le HTML
    webviewView.webview.html = "<html>...</html>";

    // 3. Écouter les messages de la webview
    webviewView.webview.onDidReceiveMessage((message) => {
      if (message.type === "sendMessage") {
        // Traiter le message
      }
    });
  }
}
```

### Enregistrement

```typescript
// Dans extension.ts
context.subscriptions.push(
  vscode.window.registerWebviewViewProvider(
    "opencode-vscode.chatPanel",  // ID déclaré dans package.json
    new ChatPanelProvider(context, client)
  )
);
```

### Du côté HTML/JS

```html
<script>
  // acquireVsCodeApi() est fourni par VS Code
  const vscode = acquireVsCodeApi();

  // Envoyer un message à l'extension
  vscode.postMessage({ type: "sendMessage", text: "Bonjour !" });

  // Recevoir un message de l'extension
  window.addEventListener("message", (event) => {
    const msg = event.data;
    if (msg.type === "appendMessage") {
      // Afficher le message
    }
  });
</script>
```

### Variables CSS VS Code

```css
/* Ces variables suivent automatiquement le thème VS Code (clair/sombre) */
body {
  font-family: var(--vscode-font-family);
  font-size: var(--vscode-font-size);
  color: var(--vscode-editor-foreground);
  background: var(--vscode-sideBar-background);
}

.bouton {
  background: var(--vscode-button-background);
  color: var(--vscode-button-foreground);
  border-color: var(--vscode-focusBorder);
}
```

Liste complète : [VS Code Theme Color Reference](https://code.visualstudio.com/api/references/theme-color)

---

## 6. Aller plus loin

### Ressources officielles

- [VS Code Extension API](https://code.visualstudio.com/api) - Documentation officielle
- [Extension Samples](https://github.com/microsoft/vscode-extension-samples) - Exemples officiels
- [WebView Guide](https://code.visualstudio.com/api/extension-guides/webview) - Guide des WebViews

### Prochaines fonctionnalités possibles

Maintenant que vous comprenez les bases, vous pouvez ajouter :

1. **Inline completions** (ghost text)
   ```typescript
   vscode.languages.registerInlineCompletionItemProvider(
     { pattern: "**" },
     new MonProvider()
   )
   ```

2. **Code actions** (ampoule)
   ```typescript
   vscode.languages.registerCodeActionsProvider(
     { pattern: "**" },
     new MonProvider()
   )
   ```

3. **Hover provider** (infobulle au survol)
   ```typescript
   vscode.languages.registerHoverProvider(
     { pattern: "**" },
     new MonProvider()
   )
   ```

4. **Diagnostics** (soulignements d'erreurs)
   ```typescript
   const collection = vscode.languages.createDiagnosticCollection("mon-outil");
   ```

### Déboguer son extension

- **F5** : Lance l'extension dans une nouvelle fenêtre VS Code (Extension Development Host)
- **Ctrl+Shift+I** : Ouvre les outils de développement de la WebView
- **Définir un point d'arrêt** dans le code TypeScript
- Utiliser `console.log()` et voir la sortie dans "Output" → "Extension Host"

### Publier son extension

```bash
npm install -g @vscode/vsce
vsce package    # Crée un fichier .vsix
vsce publish    # Publie sur le marketplace (nécessite un compte)
```
