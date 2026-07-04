type SdkModule = {
  createOpencodeClient: (config: { baseUrl: string; directory?: string }) => any;
};

export interface AgentInfo {
  id: string;
  description?: string;
  model?: string;
  mode: string;
  hidden: boolean;
}

export interface ModelInfo {
  id: string;
  providerID: string;
  name: string;
}

export interface SessionInfo {
  id: string;
  title: string;
  agent?: string;
  model?: string;
}

export class OpenCodeClient {
  private _client: any = null;
  private _sessionId: string | null = null;
  private _connected = false;
  private _sdk: SdkModule | null = null;
  private _host = "127.0.0.1";
  private _port = 4096;

  get connected(): boolean {
    return this._connected;
  }

  get host(): string {
    return this._host;
  }

  get port(): number {
    return this._port;
  }

  private async loadSdk(): Promise<SdkModule> {
    if (!this._sdk) {
      this._sdk = await import("@opencode-ai/sdk/v2/client");
    }
    return this._sdk;
  }

  async connect(host: string, port: number): Promise<boolean> {
    this._host = host;
    this._port = port;
    try {
      const sdk = await this.loadSdk();
      this._client = sdk.createOpencodeClient({
        baseUrl: `http://${host}:${port}`,
      });

      const health = await this._client.global.health();
      if (health?.data) {
        const body = health.data;
        const healthy = body.healthy ?? (typeof body === "object" && Object.values(body).some((v: any) => v?.healthy));
        if (healthy) {
          this._connected = true;
          await this.ensureSession();
          return true;
        }
      }
      return false;
    } catch (err) {
      this._connected = false;
      console.error("OpenCode connect error:", err);
      return false;
    }
  }

  disconnect(): void {
    this._client = null;
    this._sessionId = null;
    this._connected = false;
  }

  currentSessionId(): string | null {
    return this._sessionId;
  }

  async listAgents(): Promise<AgentInfo[]> {
    try {
      const res = await this._client.v2.agent.list();
      const unwrap = (d: any) => d?.data?.data ?? d?.data ?? [];
      return (Array.isArray(unwrap(res)) ? unwrap(res) : [])
        .filter((a: any) => !a.hidden)
        .map((a: any) => ({ id: a.id, description: a.description, model: a.model?.id, mode: a.mode, hidden: a.hidden }));
    } catch { return []; }
  }

  async listModels(): Promise<ModelInfo[]> {
    try {
      const res = await this._client.v2.model.list();
      const unwrap = (d: any) => d?.data?.data ?? d?.data ?? [];
      return (Array.isArray(unwrap(res)) ? unwrap(res) : [])
        .map((m: any) => ({ id: m.id, providerID: m.providerID, name: m.name }));
    } catch { return []; }
  }

  async listSessions(): Promise<SessionInfo[]> {
    try {
      const res = await this._client.session.list();
      const list = res?.data ?? [];
      const arr = Array.isArray(list) ? list : [];
      return arr.map((s: any) => ({ id: s.id, title: s.title, agent: s.agent, model: s.model?.id }));
    } catch { return []; }
  }

  async getSessionInfo(): Promise<SessionInfo | null> {
    if (!this._sessionId) return null;
    try {
      const res = await this._client.session.get({ sessionID: this._sessionId });
      const data = res?.data;
      const s = data?.id ? data : (data?.[200] ?? null);
      return s ? { id: s.id, title: s.title, agent: s.agent, model: s.model?.id } : null;
    } catch { return null; }
  }

  async getConfig(): Promise<{ model?: string; default_agent?: string }> {
    try {
      const res = await this._client.config.get();
      const data = res?.data;
      const cfg = data?.model ? data : (data?.[200] ?? null);
      return { model: cfg?.model, default_agent: cfg?.default_agent };
    } catch { return {}; }
  }

  async setModel(model: string): Promise<boolean> {
    try {
      await this._client.config.update({ config: { model } });
      return true;
    } catch { return false; }
  }

  async setAgent(agent: string): Promise<boolean> {
    try {
      await this._client.config.update({ config: { default_agent: agent } });
      return true;
    } catch { return false; }
  }

  async switchSession(sessionId: string): Promise<boolean> {
    try {
      const res = await this._client.session.get({ sessionID: sessionId });
      const data = res?.data;
      if (data?.id || data?.[200]?.id) {
        this._sessionId = sessionId;
        return true;
      }
      return false;
    } catch { return false; }
  }

  async newSession(title?: string): Promise<string | null> {
    try {
      const res = await this._client.session.create({ title: title || "OpenCode VS Code" });
      this._sessionId = res?.data?.id ?? null;
      return this._sessionId;
    } catch { return null; }
  }

  private async ensureSession(): Promise<string> {
    if (this._sessionId) return this._sessionId;

    const sessions = await this._client.session.list();
    const list = sessions?.data ?? [];
    const sessionList = Array.isArray(list) ? list : [];

    if (sessionList.length > 0) {
      this._sessionId = sessionList[0].id;
    } else {
      const session = await this._client.session.create({ title: "OpenCode VS Code" });
      this._sessionId = session?.data?.id;
    }

    return this._sessionId!;
  }

  async sendMessage(
    message: string,
    onChunk: (text: string) => void,
    options?: { agent?: string; model?: string }
  ): Promise<string> {
    if (!this._client || !this._connected) {
      return "Non connecté au serveur OpenCode. Lancez 'opencode serve' dans un terminal.";
    }

    try {
      const sessionId = await this.ensureSession();

      const body: any = {
        sessionID: sessionId,
        parts: [{ type: "text", text: message }],
      };
      if (options?.agent) body.agent = options.agent;
      if (options?.model) body.model = { id: options.model, providerID: options.model.split("/")[0] };

      const result = await this._client.session.prompt(body);

      const parts = result?.data?.parts ?? result?.data?.[200]?.parts ?? [];
      const fullText = parts
        .filter((p: any) => p.type === "text")
        .map((p: any) => p.text)
        .join("\n");

      const response = fullText || "(Pas de réponse textuelle)";
      onChunk(response);
      return response;
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      console.error("OpenCode send error:", errorMsg);
      return `Erreur: ${errorMsg}`;
    }
  }
}
