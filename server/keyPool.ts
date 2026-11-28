import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import type { Content, Part } from "@google/genai";

export type ProviderKind = "gemini" | "openai-compat" | "anthropic" | "cloudflare";

export interface ProviderTarget {
  id: string;
  slotLabel: string;
  kind: ProviderKind;
  apiKey: string;
  baseUrl?: string;
  accountId?: string;
  model: string;
  supportsVision: boolean;
}

interface TargetHealth {
  cooldownUntil: number;
  consecutiveErrors: number;
}

export interface ChatTurnInput {
  role: "user" | "assistant";
  text: string;
}

export interface StreamAskParams {
  systemInstruction: string;
  history: ChatTurnInput[];
  userText: string;
  screenImageBase64?: string;
  screenImageMimeType?: string;
  onDelta: (chunk: string) => void;
}

const DEFAULT_QUOTA_COOLDOWN_MS = 65_000;
const INVALID_KEY_COOLDOWN_MS = 300_000;
const MODEL_UNAVAILABLE_COOLDOWN_MS = 600_000;
const TRANSIENT_COOLDOWN_MS = 10_000;

const GEMINI_FREE_MODELS = ["gemini-4-hydrogen", "gemini-3.1-flash-lite"];

const GROQ_FREE_MODELS: Array<{ model: string; vision: boolean }> = [
  { model: "meta-llama/llama-4-scout-17b-16e-instruct", vision: true },
  { model: "llama-3.3-70b-versatile", vision: false },
  { model: "llama-3.1-8b-instant", vision: false },
];

const CLOUDFLARE_FREE_MODELS: Array<{ model: string; vision: boolean }> = [
  { model: "@cf/meta/llama-3.3-70b-instruct-fp8-fast", vision: false },
  { model: "@cf/meta/llama-3.1-8b-instruct-fast", vision: false },
];

function isValidExternalHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      host.startsWith("169.254.") ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function isPlaceholderValue(val: string): boolean {
  const trimmed = val.trim();
  return (
    !trimmed ||
    trimmed === "MY_GEMINI_API_KEY" ||
    trimmed.startsWith("YOUR_") ||
    trimmed === "undefined"
  );
}

function extractErrorMessage(err: unknown): string {
  if (!err) return "Unknown error";
  if (typeof err === "string") return err;
  if (err instanceof Error) return err.message;
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}

function getHttpStatus(err: unknown): number | undefined {
  if (typeof err === "object" && err !== null) {
    const record = err as Record<string, unknown>;
    if (typeof record.status === "number") return record.status;
    if (typeof record.code === "number") return record.code;
  }
  return undefined;
}

function isQuotaError(err: unknown): boolean {
  const status = getHttpStatus(err);
  if (status === 429 || status === 402) return true;
  const msg = extractErrorMessage(err).toLowerCase();
  return (
    msg.includes("429") ||
    msg.includes("resource_exhausted") ||
    msg.includes("quota") ||
    msg.includes("rate limit") ||
    msg.includes("rate_limit") ||
    msg.includes("insufficient_quota") ||
    msg.includes("too many requests") ||
    msg.includes("credit balance") ||
    msg.includes("neurons")
  );
}

function isKeyAuthError(err: unknown): boolean {
  const status = getHttpStatus(err);
  if (status === 401 || status === 403) return true;
  const msg = extractErrorMessage(err).toLowerCase();
  return (
    msg.includes("api_key_invalid") ||
    msg.includes("api key not valid") ||
    msg.includes("invalid_api_key") ||
    msg.includes("invalid api key") ||
    msg.includes("authentication") ||
    msg.includes("unauthorized") ||
    msg.includes("permission_denied")
  );
}

function isModelNotFoundError(err: unknown): boolean {
  const status = getHttpStatus(err);
  if (status === 404) return true;
  const msg = extractErrorMessage(err).toLowerCase();
  return msg.includes("not_found") || msg.includes("is not found") || msg.includes("model_not_found");
}

function inferExternalProvider(
  apiKey: string,
  explicitBaseUrl?: string,
  explicitModel?: string
): { kind: ProviderKind; baseUrl?: string; model: string; supportsVision: boolean } | null {
  const cleanUrl = (explicitBaseUrl ?? "").trim().replace(/\/+$/, "");
  const cleanModel = (explicitModel ?? "").trim();

  if (cleanUrl && !isValidExternalHttpsUrl(cleanUrl)) {
    return null;
  }

  if (apiKey.startsWith("sk-ant-") || cleanUrl.includes("anthropic.com")) {
    return {
      kind: "anthropic",
      baseUrl: cleanUrl || "https://api.anthropic.com/v1",
      model: cleanModel || "claude-3-5-haiku-latest",
      supportsVision: true,
    };
  }

  if (apiKey.startsWith("AIza") && !cleanUrl) {
    return {
      kind: "gemini",
      model: cleanModel || "gemini-4-hydrogen",
      supportsVision: true,
    };
  }

  if (!cleanUrl) {
    if (apiKey.startsWith("gsk_")) {
      return {
        kind: "openai-compat",
        baseUrl: "https://api.groq.com/openai/v1",
        model: cleanModel || "meta-llama/llama-4-scout-17b-16e-instruct",
        supportsVision: true,
      };
    }
    if (apiKey.startsWith("sk-or-")) {
      return {
        kind: "openai-compat",
        baseUrl: "https://openrouter.ai/api/v1",
        model: cleanModel || "google/gemini-2.0-flash-exp:free",
        supportsVision: true,
      };
    }
    if (apiKey.startsWith("csk-")) {
      return {
        kind: "openai-compat",
        baseUrl: "https://api.cerebras.ai/v1",
        model: cleanModel || "llama-3.3-70b",
        supportsVision: false,
      };
    }
    if (apiKey.startsWith("sk-")) {
      return {
        kind: "openai-compat",
        baseUrl: "https://api.openai.com/v1",
        model: cleanModel || "gpt-4o-mini",
        supportsVision: true,
      };
    }
    return null;
  }

  return {
    kind: "openai-compat",
    baseUrl: cleanUrl,
    model: cleanModel || "gpt-4o-mini",
    supportsVision: true,
  };
}

export class MultiProviderPool {
  private targets: ProviderTarget[] = [];
  private health = new Map<string, TargetHealth>();
  private cycleCursor = 0;
  private cachedCloudflareAccounts = new Map<string, string>();

  constructor() {
    this.reload();
  }

  reload(): void {
    const nextTargets: ProviderTarget[] = [];
    const seenTargetIds = new Set<string>();

    const addTarget = (target: ProviderTarget) => {
      if (!seenTargetIds.has(target.id)) {
        seenTargetIds.add(target.id);
        nextTargets.push(target);
      }
    };

    // 1. Primary Provider: Gemini (GEMINI_API_KEY, GEMINI_API_KEY_2, GEMINI_API_KEY_3)
    const geminiKeys = [
      process.env.GEMINI_API_KEY ?? "",
      process.env.GEMINI_API_KEY_2 ?? "",
      process.env.GEMINI_API_KEY_3 ?? "",
      ...(process.env.GEMINI_API_KEYS ? process.env.GEMINI_API_KEYS.split(",") : []),
    ]
      .map((k) => k.trim())
      .filter((k) => !isPlaceholderValue(k));

    const uniqueGeminiKeys = Array.from(new Set(geminiKeys));
    for (const model of GEMINI_FREE_MODELS) {
      uniqueGeminiKeys.forEach((apiKey, idx) => {
        addTarget({
          id: `gemini-${idx}-${model}`,
          slotLabel: `gemini-${idx + 1}`,
          kind: "gemini",
          apiKey,
          model,
          supportsVision: true,
        });
      });
    }

    // 2. Second Provider: Groq (GROQ_API_KEY or PROVIDER_2_API_KEY starting with gsk_)
    const groqKey = (process.env.GROQ_API_KEY ?? "").trim();
    if (!isPlaceholderValue(groqKey)) {
      const explicitGroqModel = (process.env.GROQ_MODEL ?? "").trim();
      const groqModels = explicitGroqModel
        ? [{ model: explicitGroqModel, vision: explicitGroqModel.includes("llama-4") || explicitGroqModel.includes("vision") }, ...GROQ_FREE_MODELS]
        : GROQ_FREE_MODELS;

      for (const gm of groqModels) {
        addTarget({
          id: `groq-${gm.model}`,
          slotLabel: "groq",
          kind: "openai-compat",
          apiKey: groqKey,
          baseUrl: "https://api.groq.com/openai/v1",
          model: gm.model,
          supportsVision: gm.vision,
        });
      }
    }

    // 3. Third Provider: Cloudflare Workers AI (CLOUDFLARE_API_TOKEN / CLOUDFLARE_API_KEY + optional CLOUDFLARE_ACCOUNT_ID)
    const cfToken = (
      process.env.CLOUDFLARE_API_TOKEN ??
      process.env.CLOUDFLARE_API_KEY ??
      ""
    ).trim();
    const cfAccountId = (process.env.CLOUDFLARE_ACCOUNT_ID ?? "").trim();
    if (!isPlaceholderValue(cfToken)) {
      const explicitCfModel = (process.env.CLOUDFLARE_MODEL ?? "").trim();
      const cfModels = explicitCfModel
        ? [{ model: explicitCfModel, vision: false }, ...CLOUDFLARE_FREE_MODELS]
        : CLOUDFLARE_FREE_MODELS;

      for (const cm of cfModels) {
        addTarget({
          id: `cloudflare-${cm.model}`,
          slotLabel: "cloudflare",
          kind: "cloudflare",
          apiKey: cfToken,
          accountId: isPlaceholderValue(cfAccountId) ? undefined : cfAccountId,
          model: cm.model,
          supportsVision: cm.vision,
        });
      }
    }

    // 4. Optional Generic Slots (PROVIDER_2_API_KEY, PROVIDER_3_API_KEY)
    const externalSlots = [
      {
        slotNum: 2,
        apiKey: (process.env.PROVIDER_2_API_KEY ?? "").trim(),
        baseUrl: process.env.PROVIDER_2_BASE_URL,
        model: process.env.PROVIDER_2_MODEL,
      },
      {
        slotNum: 3,
        apiKey: (process.env.PROVIDER_3_API_KEY ?? "").trim(),
        baseUrl: process.env.PROVIDER_3_BASE_URL,
        model: process.env.PROVIDER_3_MODEL,
      },
    ];

    for (const ext of externalSlots) {
      if (isPlaceholderValue(ext.apiKey)) continue;
      if (ext.apiKey === groqKey || ext.apiKey === cfToken) continue;

      const inferred = inferExternalProvider(ext.apiKey, ext.baseUrl, ext.model);
      if (!inferred) continue;

      if (inferred.kind === "gemini") {
        for (const model of GEMINI_FREE_MODELS) {
          addTarget({
            id: `site${ext.slotNum}-${model}`,
            slotLabel: `slot-${ext.slotNum}`,
            kind: "gemini",
            apiKey: ext.apiKey,
            model,
            supportsVision: true,
          });
        }
      } else {
        addTarget({
          id: `site${ext.slotNum}-${inferred.model}`,
          slotLabel: `slot-${ext.slotNum}`,
          kind: inferred.kind,
          apiKey: ext.apiKey,
          baseUrl: inferred.baseUrl,
          model: inferred.model,
          supportsVision: inferred.supportsVision,
        });
      }
    }

    this.targets = nextTargets;
  }

  getStatus(): { configuredProviders: number; readyProviders: number } {
    this.reload();
    const now = Date.now();
    const slotIds = new Set<string>();
    const readySlots = new Set<string>();

    for (const t of this.targets) {
      slotIds.add(t.slotLabel);
      const h = this.health.get(t.id);
      if (!h || h.cooldownUntil <= now) {
        readySlots.add(t.slotLabel);
      }
    }

    return {
      configuredProviders: slotIds.size,
      readyProviders: readySlots.size,
    };
  }

  private getOrderedTargets(filterFn?: (t: ProviderTarget) => boolean): ProviderTarget[] {
    const pool = filterFn ? this.targets.filter(filterFn) : this.targets;
    if (pool.length === 0) return [];

    const total = pool.length;
    const offset = this.cycleCursor % total;
    const rotated: ProviderTarget[] = [];
    for (let i = 0; i < total; i++) {
      rotated.push(pool[(offset + i) % total]);
    }

    const now = Date.now();
    const ready: ProviderTarget[] = [];
    const cooling: Array<{ target: ProviderTarget; until: number }> = [];

    for (const t of rotated) {
      const h = this.health.get(t.id);
      if (!h || h.cooldownUntil <= now) {
        ready.push(t);
      } else {
        cooling.push({ target: t, until: h.cooldownUntil });
      }
    }

    cooling.sort((a, b) => a.until - b.until);
    return [...ready, ...cooling.map((c) => c.target)];
  }

  private markSuccess(target: ProviderTarget): void {
    this.health.set(target.id, { cooldownUntil: 0, consecutiveErrors: 0 });
    const idx = this.targets.findIndex((t) => t.id === target.id);
    if (idx >= 0) {
      this.cycleCursor = idx;
    }
  }

  private markFailure(target: ProviderTarget, err: unknown): void {
    const prev = this.health.get(target.id) ?? { cooldownUntil: 0, consecutiveErrors: 0 };
    const nextErrors = prev.consecutiveErrors + 1;
    const now = Date.now();

    if (isQuotaError(err)) {
      const multiplier = Math.min(nextErrors, 5);
      this.health.set(target.id, {
        cooldownUntil: now + DEFAULT_QUOTA_COOLDOWN_MS * multiplier,
        consecutiveErrors: nextErrors,
      });
    } else if (isKeyAuthError(err)) {
      this.health.set(target.id, {
        cooldownUntil: now + INVALID_KEY_COOLDOWN_MS,
        consecutiveErrors: nextErrors,
      });
    } else if (isModelNotFoundError(err)) {
      this.health.set(target.id, {
        cooldownUntil: now + MODEL_UNAVAILABLE_COOLDOWN_MS,
        consecutiveErrors: nextErrors,
      });
    } else {
      this.health.set(target.id, {
        cooldownUntil: now + TRANSIENT_COOLDOWN_MS,
        consecutiveErrors: nextErrors,
      });
    }

    if (this.targets.length > 1) {
      this.cycleCursor = (this.cycleCursor + 1) % this.targets.length;
    }
  }

  async streamAsk(params: StreamAskParams): Promise<{ targetId: string }> {
    this.reload();
    let candidates = this.getOrderedTargets();
    if (!params.screenImageBase64 && candidates.length > 1) {
      const now = Date.now();
      const readyFast = candidates.filter((t) => {
        const h = this.health.get(t.id);
        return t.model === "gemini-3.1-flash-lite" && (!h || h.cooldownUntil <= now);
      });
      if (readyFast.length > 0) {
        const readyIds = new Set(readyFast.map((t) => t.id));
        candidates = [...readyFast, ...candidates.filter((t) => !readyIds.has(t.id))];
      }
    }
    if (candidates.length === 0) {
      throw new Error(
        "No API keys configured on the server. Add GEMINI_API_KEY, GROQ_API_KEY, and CLOUDFLARE_API_TOKEN in Settings > Secrets."
      );
    }

    let lastError: unknown;

    for (const target of candidates) {
      try {
        if (target.kind === "gemini") {
          await this.streamViaGemini(target, params);
        } else if (target.kind === "anthropic") {
          await this.streamViaAnthropic(target, params);
        } else if (target.kind === "cloudflare") {
          await this.streamViaCloudflare(target, params);
        } else {
          await this.streamViaOpenAICompat(target, params);
        }
        this.markSuccess(target);
        return { targetId: target.id };
      } catch (err) {
        lastError = err;
        console.warn(
          `[GuidePool] ${target.id} failed (${getHttpStatus(err) ?? "err"}): ${extractErrorMessage(err).slice(0, 160)}`
        );
        this.markFailure(target, err);
      }
    }

    if (isQuotaError(lastError)) {
      throw new Error(
        "All configured provider keys and models have reached their temporary quota limit. Please try again shortly."
      );
    }
    if (isKeyAuthError(lastError)) {
      throw new Error(
        "Configured provider API keys could not be verified. Please check Settings > Secrets."
      );
    }
    throw new Error(extractErrorMessage(lastError) || "Guide Ai request failed.");
  }

  private async streamViaGemini(target: ProviderTarget, params: StreamAskParams): Promise<void> {
    const ai = new GoogleGenAI({
      apiKey: target.apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } },
    });

    const contents: Content[] = params.history.map((turn) => ({
      role: turn.role === "assistant" ? "model" : "user",
      parts: [{ text: turn.text }],
    }));

    const parts: Part[] = [];
    if (params.screenImageBase64 && params.screenImageMimeType) {
      parts.push({
        inlineData: {
          mimeType: params.screenImageMimeType,
          data: params.screenImageBase64,
        },
      });
    }
    parts.push({ text: params.userText });
    contents.push({ role: "user", parts });

    const thinkingConfig =
      target.model === "gemini-3.1-flash-lite"
        ? { thinkingLevel: ThinkingLevel.MINIMAL }
        : { thinkingLevel: ThinkingLevel.LOW };

    const responseStream = await ai.models.generateContentStream({
      model: target.model,
      contents,
      config: {
        systemInstruction: params.systemInstruction,
        thinkingConfig,
      },
    });

    let emitted = false;
    for await (const chunk of responseStream) {
      const delta = chunk.text ?? "";
      if (delta) {
        emitted = true;
        params.onDelta(delta);
      }
    }
    if (!emitted) {
      throw new Error("Empty response from provider.");
    }
  }

  private async resolveCloudflareAccountId(apiToken: string): Promise<string> {
    const cached = this.cachedCloudflareAccounts.get(apiToken);
    if (cached) return cached;

    const res = await fetch("https://api.cloudflare.com/client/v4/accounts?per_page=1", {
      headers: {
        Authorization: `Bearer ${apiToken}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(10_000),
    });

    if (!res.ok) {
      const err = new Error(
        "Could not resolve Cloudflare Account ID. Please set CLOUDFLARE_ACCOUNT_ID in Settings > Secrets."
      ) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }

    const data = (await res.json()) as {
      result?: Array<{ id?: string }>;
    };
    const accountId = data.result?.[0]?.id?.trim();
    if (!accountId) {
      throw new Error(
        "Cloudflare Account ID not found. Please add CLOUDFLARE_ACCOUNT_ID in Settings > Secrets."
      );
    }

    this.cachedCloudflareAccounts.set(apiToken, accountId);
    return accountId;
  }

  private async streamViaCloudflare(
    target: ProviderTarget,
    params: StreamAskParams
  ): Promise<void> {
    const accountId =
      target.accountId || (await this.resolveCloudflareAccountId(target.apiKey));

    if (!/^[a-fA-F0-9]{16,64}$/.test(accountId) && !/^[a-zA-Z0-9_-]{8,64}$/.test(accountId)) {
      throw new Error("Invalid Cloudflare Account ID format.");
    }

    const baseUrl = `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1`;
    await this.streamViaOpenAICompat(
      { ...target, baseUrl },
      params
    );
  }

  private async streamViaOpenAICompat(
    target: ProviderTarget,
    params: StreamAskParams
  ): Promise<void> {
    if (!target.baseUrl) {
      throw new Error("Missing provider endpoint URL.");
    }

    const buildPayload = (includeImage: boolean) => {
      const msgs: Array<{ role: string; content: unknown }> = [
        { role: "system", content: params.systemInstruction },
        ...params.history.map((turn) => ({
          role: turn.role,
          content: turn.text,
        })),
      ];

      if (
        includeImage &&
        target.supportsVision &&
        params.screenImageBase64 &&
        params.screenImageMimeType
      ) {
        msgs.push({
          role: "user",
          content: [
            { type: "text", text: params.userText },
            {
              type: "image_url",
              image_url: {
                url: `data:${params.screenImageMimeType};base64,${params.screenImageBase64}`,
              },
            },
          ],
        });
      } else {
        msgs.push({ role: "user", content: params.userText });
      }
      return msgs;
    };

    const hasImage = Boolean(
      target.supportsVision && params.screenImageBase64 && params.screenImageMimeType
    );

    let response = await fetch(`${target.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${target.apiKey}`,
      },
      body: JSON.stringify({
        model: target.model,
        messages: buildPayload(hasImage),
        stream: true,
      }),
      signal: AbortSignal.timeout(25_000),
    });

    if (!response.ok && response.status === 400 && hasImage) {
      response = await fetch(`${target.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${target.apiKey}`,
        },
        body: JSON.stringify({
          model: target.model,
          messages: buildPayload(false),
          stream: true,
        }),
        signal: AbortSignal.timeout(25_000),
      });
    }

    if (!response.ok) {
      const errBody = await response.text().catch(() => "");
      const err = new Error(errBody || `HTTP ${response.status}`) as Error & { status?: number };
      err.status = response.status;
      throw err;
    }

    const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
    if (contentType.includes("application/json")) {
      const json = (await response.json()) as {
        error?: { message?: string };
        errors?: Array<{ message?: string }>;
        choices?: Array<{ message?: { content?: string } }>;
        result?: { response?: string };
      };
      if (json.error?.message) {
        throw new Error(json.error.message);
      }
      if (json.errors?.length && json.errors[0]?.message) {
        throw new Error(json.errors[0].message);
      }
      const text =
        json.choices?.[0]?.message?.content ?? json.result?.response ?? "";
      if (!text.trim()) {
        throw new Error("Empty response from provider.");
      }
      params.onDelta(text);
      return;
    }

    const reader = response.body?.getReader();
    if (!reader) {
      throw new Error("Streaming body unavailable.");
    }

    const decoder = new TextDecoder();
    let buffer = "";
    let emitted = false;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const dataStr = trimmed.slice(5).trim();
        if (!dataStr || dataStr === "[DONE]") continue;
        try {
          const parsed = JSON.parse(dataStr) as {
            error?: { message?: string };
            choices?: Array<{ delta?: { content?: string }; message?: { content?: string } }>;
            response?: string;
          };
          if (parsed.error?.message) {
            throw new Error(parsed.error.message);
          }
          const content =
            parsed.choices?.[0]?.delta?.content ??
            parsed.choices?.[0]?.message?.content ??
            parsed.response;
          if (content) {
            emitted = true;
            params.onDelta(content);
          }
        } catch (err) {
          if (err instanceof Error && !err.message.includes("JSON")) {
            throw err;
          }
        }
      }
    }

    if (!emitted) {
      throw new Error("Empty response from provider.");
    }
  }

  private async streamViaAnthropic(
    target: ProviderTarget,
    params: StreamAskParams
  ): Promise<void> {
    const baseUrl = target.baseUrl || "https://api.anthropic.com/v1";
    const messages: Array<{ role: string; content: unknown }> = params.history.map((turn) => ({
      role: turn.role,
      content: turn.text,
    }));

    if (params.screenImageBase64 && params.screenImageMimeType) {
      messages.push({
        role: "user",
        content: [
          {
            type: "image",
            source: {
              type: "base64",
              media_type: params.screenImageMimeType,
              data: params.screenImageBase64,
            },
          },
          { type: "text", text: params.userText },
        ],
      });
    } else {
      messages.push({ role: "user", content: params.userText });
    }

    const response = await fetch(`${baseUrl}/messages`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": target.apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: target.model,
        max_tokens: 1500,
        system: params.systemInstruction,
        messages,
        stream: true,
      }),
    });

    if (!response.ok) {
      const errBody = await response.text().catch(() => "");
      const err = new Error(errBody || `HTTP ${response.status}`) as Error & { status?: number };
      err.status = response.status;
      throw err;
    }

    const reader = response.body?.getReader();
    if (!reader) {
      throw new Error("Streaming body unavailable.");
    }

    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const dataStr = trimmed.slice(5).trim();
        if (!dataStr) continue;
        try {
          const parsed = JSON.parse(dataStr) as {
            type?: string;
            delta?: { type?: string; text?: string };
          };
          if (parsed.type === "content_block_delta" && parsed.delta?.text) {
            params.onDelta(parsed.delta.text);
          }
        } catch {
          // Ignore partial SSE JSON
        }
      }
    }
  }

  async executeGeminiModels<T>(
    models: string[],
    fn: (ai: GoogleGenAI, model: string) => Promise<T>,
    apiVersion?: string
  ): Promise<T> {
    this.reload();
    const geminiKeys = Array.from(
      new Set(
        this.targets.filter((t) => t.kind === "gemini").map((t) => t.apiKey)
      )
    );

    if (geminiKeys.length === 0) {
      throw new Error("No voice-capable API key configured on the server.");
    }

    let lastError: unknown;
    const now = Date.now();

    for (const model of models) {
      for (let idx = 0; idx < geminiKeys.length; idx++) {
        const apiKey = geminiKeys[idx];
        const bucketId = `gemini-aux-${idx}-${model}`;
        const h = this.health.get(bucketId);
        if (h && h.cooldownUntil > now) continue;

        const ai = new GoogleGenAI({
          apiKey,
          ...(apiVersion ? { apiVersion } : {}),
          httpOptions: { headers: { "User-Agent": "aistudio-build" } },
        });
        try {
          const result = await fn(ai, model);
          this.health.set(bucketId, { cooldownUntil: 0, consecutiveErrors: 0 });
          return result;
        } catch (err) {
          lastError = err;
          const prev = this.health.get(bucketId) ?? { cooldownUntil: 0, consecutiveErrors: 0 };
          this.health.set(bucketId, {
            cooldownUntil:
              now +
              (isQuotaError(err) ? DEFAULT_QUOTA_COOLDOWN_MS : TRANSIENT_COOLDOWN_MS),
            consecutiveErrors: prev.consecutiveErrors + 1,
          });
        }
      }
    }

    throw new Error(extractErrorMessage(lastError) || "Request failed.");
  }
}
