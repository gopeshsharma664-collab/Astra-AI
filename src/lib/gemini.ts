import type { Attachment, ChatMessage, Source } from "./types";

const SYSTEM_INSTRUCTION = `You are Astra AI, a thoughtful and capable assistant. Give thorough, well-structured answers appropriate to the question. Use clear headings, concise paragraphs, bullet lists, comparison tables when useful, and bold key points. Preserve code formatting and explain important assumptions. Never claim to have searched or verified something unless supported by the available sources.`;

type GeminiPart = { text: string } | { inlineData: { mimeType: string; data: string } };
type GeminiContent = { role: "user" | "model"; parts: GeminiPart[] };
type GroundingChunk = {
  web?: { uri?: string; title?: string };
  retrievedContext?: { uri?: string; title?: string };
};
type Candidate = {
  content?: { parts?: Array<{ text?: string }> };
  finishReason?: string;
  groundingMetadata?: {
    groundingChunks?: GroundingChunk[];
    groundingSupports?: Array<{
      segment?: { text?: string };
      groundingChunkIndices?: number[];
    }>;
  };
};
type GeminiResponse = { candidates?: Candidate[]; error?: { message?: string } };

export type GeminiResult = {
  text: string;
  finishReason?: string;
  sources: Source[];
  videos: Source[];
};

function dataFromUrl(dataUrl: string): string {
  return dataUrl.slice(dataUrl.indexOf(",") + 1);
}

function attachmentParts(attachments: Attachment[] = []): GeminiPart[] {
  return attachments.flatMap((file) => {
    const encoded = dataFromUrl(file.dataUrl);
    const parts: GeminiPart[] = [{
      inlineData: { mimeType: file.mimeType || "application/octet-stream", data: encoded },
    }];
    if (file.mimeType.startsWith("text/") || /application\/(json|javascript|xml|x-yaml)/i.test(file.mimeType) || /\.(md|json|js|jsx|ts|tsx|py|html|css|yml|yaml|xml|csv|sql|sh|txt)$/i.test(file.name)) {
      const bytes = Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
      parts.push({ text: `\n\nFile "${file.name}" contents:\n${new TextDecoder().decode(bytes)}` });
    }
    return parts;
  });
}

function collectSources(candidate: Candidate): Source[] {
  const chunks = candidate.groundingMetadata?.groundingChunks ?? [];
  const supports = candidate.groundingMetadata?.groundingSupports ?? [];
  const snippets = new Map<number, string>();
  supports.forEach((support) => {
    support.groundingChunkIndices?.forEach((index) => {
      if (support.segment?.text) snippets.set(index, support.segment.text);
    });
  });
  return chunks.flatMap((chunk, index) => {
    const source = chunk.web ?? chunk.retrievedContext;
    if (!source?.uri) return [];
    let hostname = source.uri;
    try {
      hostname = new URL(source.uri).hostname;
    } catch {
      // Keep the original URI as a readable fallback for malformed source metadata.
    }
    return [{ title: source.title || hostname, uri: source.uri, snippet: snippets.get(index) }];
  });
}

function uniqueSources(sources: Source[]): Source[] {
  return [...new Map(sources.map((source) => [source.uri, source])).values()];
}

function parseEventData(data: string): GeminiResponse | undefined {
  if (!data || data === "[DONE]") return undefined;
  try {
    return JSON.parse(data) as GeminiResponse;
  } catch {
    return undefined;
  }
}

export async function streamGemini(
  apiKey: string,
  model: string,
  history: ChatMessage[],
  onText: (text: string) => void,
  signal: AbortSignal,
): Promise<GeminiResult> {
  if (!apiKey.trim()) throw new Error("Add your Gemini API key in Settings to start chatting.");
  let contents: GeminiContent[] = history.map((message) => ({
    role: message.role === "assistant" ? "model" : "user",
    parts: [
      { text: message.apiText ?? message.text },
      ...attachmentParts(message.attachments),
    ],
  }));
  let allText = "";
  let finishReason: string | undefined;
  let sources: Source[] = [];

  while (true) {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM_INSTRUCTION }] },
          contents,
          tools: [{ googleSearch: {} }],
          generationConfig: {},
        }),
      },
    );

    if (!response.ok) {
      const body = await response.json().catch(() => undefined) as GeminiResponse | undefined;
      throw new Error(body?.error?.message || `Gemini request failed (${response.status}). Check your API key and model.`);
    }
    if (!response.body) throw new Error("Gemini returned an empty response stream.");

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let turnText = "";
    let candidate: Candidate | undefined;
    let ended = false;

    while (!ended) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const events = buffer.split(/\r?\n\r?\n/);
      buffer = events.pop() ?? "";
      for (const event of events) {
        const data = event.split(/\r?\n/).find((line) => line.startsWith("data:"))?.slice(5).trim();
        const payload = data ? parseEventData(data) : undefined;
        const nextCandidate = payload?.candidates?.[0];
        if (nextCandidate) {
          candidate = nextCandidate;
          const text = nextCandidate.content?.parts?.map((part) => part.text ?? "").join("") ?? "";
          if (text) {
            turnText += text;
            allText += text;
            onText(allText);
          }
          if (nextCandidate.finishReason) finishReason = nextCandidate.finishReason;
          sources = uniqueSources([...sources, ...collectSources(nextCandidate)]);
        }
      }
      ended = done;
    }
    if (buffer.trim()) {
      const data = buffer.split(/\r?\n/).find((line) => line.startsWith("data:"))?.slice(5).trim();
      const payload = data ? parseEventData(data) : undefined;
      const finalCandidate = payload?.candidates?.[0];
      if (finalCandidate) {
        candidate = finalCandidate;
        const text = finalCandidate.content?.parts?.map((part) => part.text ?? "").join("") ?? "";
        if (text) {
          turnText += text;
          allText += text;
          onText(allText);
        }
        if (finalCandidate.finishReason) finishReason = finalCandidate.finishReason;
        sources = uniqueSources([...sources, ...collectSources(finalCandidate)]);
      }
    }
    if (!candidate) throw new Error("Gemini returned no response. Try again or choose another model.");
    if (finishReason !== "MAX_TOKENS") break;
    contents = [
      ...contents,
      { role: "model", parts: [{ text: turnText }] },
      { role: "user", parts: [{ text: "Continue seamlessly from where you stopped. Do not repeat previous text." }] },
    ];
  }

  const videos = sources.filter((source) => /youtube\.com|youtu\.be/i.test(source.uri));
  return { text: allText, finishReason, sources, videos };
}
