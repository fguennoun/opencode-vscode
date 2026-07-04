# Guide d'utilisation - OpenCode VS Code

Extension VS Code pour utiliser **OpenCode** comme composant visuel dans votre IDE, sans passer par le terminal.

## Prérequis

- **OpenCode** installé (`npm install -g opencode-ai`)
- **Node.js** 18+
- **VS Code** 1.94+

## Installation

```bash
# 1. Cloner ou copier le projet
git clone <url-du-projet> opencode-vscode
cd opencode-vscode

# 2. Installer les dépendances
npm install

# 3. Compiler l'extension
npm run compile

# 4. Ouvrir dans VS Code
code .
```

Puis appuyez sur **F5** pour lancer l'extension en mode debug.

## Utilisation

### 1. Démarrer le serveur OpenCode

**Depuis le panneau de chat** : Cliquez sur **▶ Démarrer** dans la bannière orange quand l'extension est déconnectée.

**Depuis la palette de commandes** : `Ctrl+Shift+P` → `OpenCode: Démarrer le serveur`

**Manuellement** : Dans un terminal VS Code intégré (`` Ctrl+` ``) :
```bash
opencode serve
```

Le serveur écoute sur `http://127.0.0.1:4096`. L'extension tente automatiquement de se connecter toutes les 2 secondes pendant 30 secondes après le démarrage.

### 2. Ouvrir le Chat OpenCode

- **Raccourci clavier** : `Ctrl+Shift+I`
- **Barre d'activité** : Cliquez sur l'icône 🏠 OpenCode
- **Palette de commandes** : `Ctrl+Shift+P` puis `OpenCode: Ouvrir le Chat`

### 3. Envoyer un message

Tapez votre message dans le champ en bas du panneau de chat et appuyez sur **Entrée**. Si l'extension est déconnectée, elle tente une reconnexion automatique avant d'afficher une erreur.

### 4. Ajouter du code au contexte

**Fichier entier** : Clic droit sur un fichier dans l'explorateur → `OpenCode: Ajouter le fichier au chat`

**Sélection** : Sélectionnez du code dans l'éditeur → Clic droit → `OpenCode: Ajouter la sélection au chat`

Le code sera envoyé à OpenCode qui pourra l'analyser, le modifier ou répondre à vos questions.

### 5. Nouvelle session

Cliquez sur le bouton `+` dans l'en-tête du chat, ou utilisez la commande `OpenCode: Nouvelle session`.

### 6. Changer de mode / agent / modèle

L'en-tête du chat propose :
- **Sélecteur Mode** : bascule entre `Plan` et `Build` (visible si ces agents existent)
- **Sélecteur d'agent** : choisit l'agent actif parmi les agents non cachés
- **Badge modèle** : affiche le modèle actuellement configuré

Les changements sont persistés dans la configuration du serveur.

### 7. Commandes slash

Tapez `/` dans le champ de saisie pour les commandes rapides :

| Commande | Action |
|---|---|
| `/plan` | Mode Plan |
| `/build` | Mode Build |
| `/agent <id>` | Change d'agent |
| `/model <id>` | Change de modèle |
| `/sessions` | Liste les sessions |
| `/session <id>` | Bascule vers une session |
| `/connect` | Reconnecte au serveur |
| `/refresh` | Recharge agents/modèles |
| `/help` | Affiche l'aide |
| `/exit` | Ferme le chat |

### 8. Panneau des sessions

Cliquez sur le bouton **📋** dans l'en-tête pour lister toutes les sessions. Cliquez sur une session pour y basculer.

## Commandes disponibles (VS Code)

| Commande | Raccourci | Description |
|---|---|---|
| `OpenCode: Ouvrir le Chat` | `Ctrl+Shift+I` | Ouvre le panneau de chat |
| `OpenCode: Démarrer le serveur` | - | Lance `opencode serve` dans un terminal intégré |
| `OpenCode: Arrêter le serveur` | - | Stoppe le terminal serveur |
| `OpenCode: Reconnecter au serveur` | - | Retente la connexion au serveur |
| `OpenCode: Ajouter le fichier au chat` | (clic droit explorateur) | Ajoute le fichier courant au contexte |
| `OpenCode: Ajouter la sélection au chat` | (clic droit éditeur) | Ajoute la sélection au contexte |
| `OpenCode: Nouvelle session` | - | Démarre une nouvelle conversation |

## Interface du chat

Le panneau de chat affiche :

- **En-tête** : indicateur de connexion 🟢/🔴, sélecteurs Mode/Agent, badge modèle, boutons Sessions 📋 et Nouvelle session +
- **Bannière de statut** : 🔴 orange si déconnecté, 🟢 vert si connecté
  - **▶ Démarrer** : lance le serveur OpenCode dans un terminal
  - **🔄 Reconnecter** : retente la connexion
- **État "Connexion..."** : les boutons sont désactivés pendant la tentative
- **Panneau latéral des sessions** : liste et bascule entre sessions
- **Pied de page** : ID de session active, bouton 🔄 Refresh

## Configuration

Les paramètres sont accessibles via `Ctrl+,` → chercher `opencode-vscode` :

| Paramètre | Défaut | Description |
|---|---|---|
| `opencode-vscode.serverPort` | `4096` | Port du serveur OpenCode |
| `opencode-vscode.serverHost` | `127.0.0.1` | Hôte du serveur OpenCode |
| `opencode-vscode.autoConnect` | `true` | Connexion auto au démarrage |
| `opencode-vscode.model` | `""` | Modèle IA (vide = défaut) |

## Dépannage

| Problème | Solution |
|---|---|
| "Non connecté au serveur" | Cliquez **▶ Démarrer** dans le panneau ou lancez `opencode serve` |
| Connexion refusée | Vérifiez que le port 4096 est libre |
| Pas de réponse de l'IA | Vérifiez votre connexion API OpenCode (`opencode providers list`) |
| L'extension ne compile pas | `npm install` puis `npm run compile` |
| Le bouton Démarrer ne fait rien | Recompilez l'extension après modifications |

## Structure du projet

```
opencode-vscode/
├── media/
│   └── opencode-icon.svg        # Icône personnalisée pour la barre d'activité
├── src/
│   ├── extension.ts             # Point d'entrée de l'extension
│   ├── opencode/
│   │   └── client.ts            # Client SDK OpenCode (utilise @opencode-ai/sdk/v2)
│   └── chat/
│       └── ChatPanelProvider.ts # Panneau de chat (WebView HTML/JS/CSS)
├── package.json                 # Manifeste de l'extension
├── tsconfig.json                # Configuration TypeScript
├── GUIDE.md                     # Ce guide
└── APPRENTISSAGE.md             # Documentation pour apprendre à créer des extensions
```

## Développement

### Architecture

```
VS Code (Extension Host)
├── extension.ts
│   ├── crée le OpenCodeClient (communication HTTP)
│   ├── crée le OpenCodeChatPanel (WebViewProvider)
│   ├── crée la status bar item
│   └── enregistre les commandes (startServer, stopServer, reconnect)
│
├── opencode/client.ts
│   └── importe @opencode-ai/sdk/v2/client (ESM → import dynamique)
│       ├── connect()          → global.health() + ensureSession()
│       ├── sendMessage()      → session.prompt()
│       ├── listAgents()       → v2.agent.list()
│       ├── listModels()       → v2.model.list()
│       ├── setAgent()         → config.update()
│       ├── setModel()         → config.update()
│       ├── listSessions()     → session.list()
│       ├── getSessionInfo()   → session.get()
│       ├── switchSession()    → session.get() + internal state
│       ├── newSession()       → session.create()
│       └── getConfig()        → config.get()
│
└── chat/ChatPanelProvider.ts
    └── WebView (HTML/JS/CSS inliné)
        ├── postMessage() → extension (sendMessage, setAgent, setModel,
        │                     startServer, reconnect, refreshAgents,
        │                     refreshModels, listSessions, switchSession,
        │                     newSession, getConfig)
        └── onmessage ← extension (appendMessage, updateLastMessage,
                             setConnected, setConnecting, agentsList,
                             modelsList, config, sessionsList)
```

### SDK

L'extension utilise `@opencode-ai/sdk` en version 2 (voie `/v2/client`). L'import est dynamique car VS Code exécute en CommonJS mais le SDK est en ESM :

```typescript
const sdk = await import("@opencode-ai/sdk/v2/client");
```
