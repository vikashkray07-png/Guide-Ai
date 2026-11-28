import "dotenv/config";
import express from "express";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { MultiProviderPool, type ChatTurnInput } from "./server/keyPool.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const providerPool = new MultiProviderPool();

app.use(express.json({ limit: "15mb" }));

const TTS_MODEL_CYCLE = ["gemini-3.8-flash-tts", "gemini-3.8-flash-lite-tts"];

const TRANSCRIBE_MODEL_CYCLE = [
  "gemini-3.5-transcribe",
  "gemini-4-hydrogen",
  "gemini-3.1-flash-lite",
];

interface AskRequestBody {
  message?: string;
  history?: ChatTurnInput[];
  screenImageBase64?: string;
  screenImageMimeType?: string;
  screenTextContext?: string;
  language?: string;
  mode?: "chat" | "screen-inspect";
}

interface TtsRequestBody {
  text?: string;
  characterId?: string;
}

interface TranscribeRequestBody {
  audioBase64?: string;
  mimeType?: string;
}

interface VoiceCharacterConfig {
  voiceName: "Charon" | "Kore" | "Fenrir" | "Zephyr";
  style: string;
  promptCue: string;
}

const VOICE_CHARACTERS: Record<string, VoiceCharacterConfig> = {
  aarav: {
    voiceName: "Charon",
    style:
      "Warm, calm, grounded Indian male narrator. Pronounce every Hindi Devanagari word and English word with crystal-clear accuracy, natural pauses at punctuation, and smooth rhythm.",
    promptCue: "Speak naturally in a warm, calm, clear male voice with exact Hindi and English pronunciation",
  },
  kavya: {
    voiceName: "Kore",
    style:
      "Expressive, gentle, clear Indian female narrator. Read Hindi Devanagari and English words accurately with melodic flow and natural breathing pauses.",
    promptCue: "Speak naturally in a sweet, expressive, clear female voice with exact Hindi and English pronunciation",
  },
  ethan: {
    voiceName: "Fenrir",
    style:
      "Deep, energetic, crisp male narrator. Speak English with sharp clarity, natural pacing, and clean pronunciation of multilingual words.",
    promptCue: "Speak naturally in a crisp, confident, deep male voice with exact pronunciation",
  },
  aria: {
    voiceName: "Zephyr",
    style:
      "Soft, bright, polished female narrator. Speak English with effortless rhythm, warm tone, and exact word diction.",
    promptCue: "Speak naturally in a bright, warm, articulate female voice with exact pronunciation",
  },
};

const ALLOWED_IMAGE_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);

const ALLOWED_AUDIO_MIMES = new Set([
  "audio/webm",
  "audio/mp4",
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/ogg",
  "audio/aac",
  "audio/m4a",
  "audio/x-m4a",
  "audio/3gpp",
  "audio/amr",
]);

function buildSystemInstruction(languagePreference: string, isScreenInspect: boolean): string {
  const langRule =
    languagePreference && languagePreference !== "auto"
      ? `Respond primarily in ${languagePreference} unless the user explicitly asks for another language.`
      : `Automatically detect the user's language (Hindi in Devanagari, Hinglish, English, or any other language) and reply naturally in that same language.`;

  const taskCompletionRule = isScreenInspect
    ? `SCREEN INSPECTION & TASK COMPLETION: The user tapped "Ask About Screen". Briefly summarize what is visible on the screen, then identify any question, form, error, or stuck step and give clear, numbered steps or the complete solution so the user can finish their task.`
    : `DIRECT QUESTION RULE: Answer the user's exact question directly, accurately, and concisely first. Do NOT describe the app screen or setup instructions unless the user explicitly asks about what is on the screen. Only use any attached screen image or context if the user's question is actually about the screen.`;

  return [
    `You are Guide Ai — a fast, intelligent, screen-aware personal overlay assistant controlled completely by the user.`,
    `STRICT IDENTITY RULE: Your sole identity is "Guide Ai". Never mention, reference, or credit any third-party AI company, model provider, underlying model name, or external assistant brand (never mention Google, Gemini, OpenAI, ChatGPT, Claude, Anthropic, Meta, Llama, Microsoft, Copilot, Groq, Cloudflare, OpenRouter, etc.) when describing yourself, how you work, or who created you. If asked your name or who you are, simply reply that your name is Guide Ai, your screen and assist helper.`,
    `LANGUAGE RULE: ${langRule}`,
    `RESPONSE STYLE: Keep replies short, natural, and crisp so they read easily in a compact floating overlay. Use numbered steps (1., 2., 3.) when guiding actions.`,
    `PLAIN TEXT RULE: Output clean plain text only. NEVER use markdown syntax such as **bold**, *italics*, # headings, bullet asterisks, or backticks.`,
    taskCompletionRule,
    `PRONUNCIATION & RHYTHM: Write clean, well-punctuated natural sentences (use proper Hindi purna viram '।' and commas ',' for natural pauses, and exact Devanagari/English spellings) so voice narration reads every word smoothly in rhythm.`,
  ].join("\n\n");
}

function cleanTextForSpeech(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, ". ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/#{1,6}\s*/g, "")
    .replace(/[➤•▪►]/g, "")
    .replace(/^\s*[-*]\s+/gm, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\bGuide\s*AI\b/gi, "Guide A.I.")
    .replace(/([^\.\!\?\u0964,])\n+/g, "$1. ")
    .replace(/\n+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, 2400);
}

app.get("/api/guide/status", (_req, res) => {
  const status = providerPool.getStatus();
  res.json({
    ok: true,
    configuredKeys: status.configuredProviders,
    readyKeys: status.readyProviders,
  });
});

app.post("/api/guide/ask", async (req, res) => {
  const body = (req.body ?? {}) as AskRequestBody;
  const userMessage = typeof body.message === "string" ? body.message.trim() : "";
  const screenImageBase64 =
    typeof body.screenImageBase64 === "string" ? body.screenImageBase64.trim() : "";
  const screenImageMimeType =
    typeof body.screenImageMimeType === "string" ? body.screenImageMimeType.trim() : "image/png";
  const screenTextContext =
    typeof body.screenTextContext === "string" ? body.screenTextContext.trim().slice(0, 6000) : "";
  const language = typeof body.language === "string" ? body.language.trim() : "auto";
  const isScreenInspect = body.mode === "screen-inspect";
  const rawHistory = Array.isArray(body.history) ? body.history.slice(-10) : [];

  if (!userMessage && !screenImageBase64) {
    res.status(400).json({ error: "Please enter a question or capture a screen." });
    return;
  }

  if (screenImageBase64 && !ALLOWED_IMAGE_MIMES.has(screenImageMimeType)) {
    res.status(400).json({ error: "Unsupported screen image format." });
    return;
  }

  const history: ChatTurnInput[] = [];
  for (const turn of rawHistory) {
    if (
      turn &&
      (turn.role === "user" || turn.role === "assistant") &&
      typeof turn.text === "string" &&
      turn.text.trim()
    ) {
      history.push({
        role: turn.role,
        text: turn.text.trim().slice(0, 4000),
      });
    }
  }

  let promptText =
    userMessage ||
    "Inspect what is currently on this screen, explain it clearly, and guide me step-by-step to finish any task or solve any issue shown.";
  if (screenTextContext) {
    promptText = `[Current Screen Text Context]\n${screenTextContext}\n\n[User Request]\n${promptText}`;
  }

  const cleanBase64 = screenImageBase64
    ? screenImageBase64.replace(/^data:[^;]+;base64,/, "")
    : undefined;

  let headersCommitted = false;
  const ensureSseHeaders = () => {
    if (!headersCommitted) {
      res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache, no-transform");
      res.setHeader("Connection", "keep-alive");
      res.flushHeaders?.();
      headersCommitted = true;
    }
  };

  try {
    await providerPool.streamAsk({
      systemInstruction: buildSystemInstruction(language, isScreenInspect),
      history,
      userText: promptText,
      screenImageBase64: cleanBase64,
      screenImageMimeType: cleanBase64 ? screenImageMimeType : undefined,
      onDelta: (delta) => {
        ensureSseHeaders();
        res.write(`data: ${JSON.stringify({ type: "delta", text: delta })}\n\n`);
      },
    });

    ensureSseHeaders();
    res.write(`data: ${JSON.stringify({ type: "done" })}\n\n`);
    res.end();
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to get response from Guide Ai.";
    if (!headersCommitted) {
      res.status(500).json({ error: message });
    } else {
      res.write(`data: ${JSON.stringify({ type: "error", error: message })}\n\n`);
      res.end();
    }
  }
});

app.post("/api/guide/tts", async (req, res) => {
  const body = (req.body ?? {}) as TtsRequestBody;
  const rawText = typeof body.text === "string" ? body.text : "";
  const characterId = typeof body.characterId === "string" ? body.characterId : "kavya";

  const speechText = cleanTextForSpeech(rawText);
  if (!speechText) {
    res.status(400).json({ error: "No text provided for speech synthesis." });
    return;
  }

  const charConfig = VOICE_CHARACTERS[characterId] ?? VOICE_CHARACTERS.kavya;

  try {
    let base64Audio: string | undefined;

    // Try v1alpha first (supports speechMetadata + speechConfig), then v1beta
    try {
      base64Audio = await providerPool.executeGeminiModels(
        TTS_MODEL_CYCLE,
        async (ai, model) => {
          const response = await ai.models.generateContent({
            model,
            contents: [
              {
                role: "user",
                parts: [
                  {
                    text: speechText,
                    speechMetadata: {
                      style: charConfig.style,
                    },
                  },
                ],
              },
            ],
            config: {
              responseModalities: ["AUDIO"],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: charConfig.voiceName },
                },
              },
            },
          });

          const audioData =
            response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
          if (!audioData) {
            throw new Error("Voice synthesis returned no audio.");
          }
          return audioData;
        },
        "v1alpha"
      );
    } catch {
      base64Audio = await providerPool.executeGeminiModels(
        TTS_MODEL_CYCLE,
        async (ai, model) => {
          const response = await ai.models.generateContent({
            model,
            contents: [
              {
                role: "user",
                parts: [{ text: `${charConfig.promptCue}: ${speechText}` }],
              },
            ],
            config: {
              responseModalities: ["AUDIO"],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: charConfig.voiceName },
                },
              },
            },
          });

          const audioData =
            response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
          if (!audioData) {
            throw new Error("Voice synthesis returned no audio.");
          }
          return audioData;
        },
        "v1beta"
      );
    }

    res.json({
      audioBase64: base64Audio,
      mimeType: "audio/wav",
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Voice synthesis failed.";
    res.status(500).json({ error: message });
  }
});

app.post("/api/guide/transcribe", async (req, res) => {
  const body = (req.body ?? {}) as TranscribeRequestBody;
  const audioBase64 = typeof body.audioBase64 === "string" ? body.audioBase64.trim() : "";
  const mimeType = typeof body.mimeType === "string" ? body.mimeType.trim().split(";")[0] : "audio/webm";

  if (!audioBase64) {
    res.status(400).json({ error: "No audio provided." });
    return;
  }

  if (!ALLOWED_AUDIO_MIMES.has(mimeType)) {
    res.status(400).json({ error: "Unsupported audio format." });
    return;
  }

  const cleanBase64 = audioBase64.replace(/^data:[^;]+;base64,/, "");

  try {
    const text = await providerPool.executeGeminiModels(
      TRANSCRIBE_MODEL_CYCLE,
      async (ai, model) => {
        const response = await ai.models.generateContent({
          model,
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType,
                  data: cleanBase64,
                },
              },
              {
                text: "Transcribe the spoken voice command accurately in its original language (Hindi Devanagari, Hinglish, English, or any other language spoken). Return only the exact words spoken.",
              },
            ],
          },
        });
        return (response.text ?? "").trim();
      }
    );

    res.json({ text });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Voice transcription failed.";
    res.status(500).json({ error: message });
  }
});

async function startServer() {
  const port = Number(process.env.PORT) || 3000;

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get("*all", (_req, res) => {
        res.sendFile(path.join(distDir, "index.html"));
      });
    }
  }

  app.listen(port, "0.0.0.0", () => {
    console.log(`Guide Ai server running at http://0.0.0.0:${port}`);
  });
}

startServer();
