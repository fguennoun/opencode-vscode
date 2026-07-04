import * as vscode from "vscode";

type SdkModule = {
  createOpencodeClient: (config: { baseUrl: string; directory?: string }) => any;
};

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
    onChunk: (text: string) => void
  ): Promise<string> {
    if (!this._client || !this._connected) {
      return "Non connecté au serveur OpenCode. Lancez 'opencode serve' dans un terminal.";
    }

    try {
      const sessionId = await this.ensureSession();

      const result = await this._client.session.prompt({
        sessionID: sessionId,
        parts: [
          {
            type: "text",
            text: message,
          },
        ],
      });

      const parts = result?.data?.parts ?? [];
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
