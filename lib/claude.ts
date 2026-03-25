import { extractJSON } from "./json-utils";

export async function askClaude(
  systemPrompt: string,
  userMessage: string
): Promise<string> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new Error("OPENROUTER_API_KEY is not configured");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 60_000);

  try {
    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: "anthropic/claude-sonnet-4",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userMessage },
        ],
        max_tokens: 4096,
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error(`OpenRouter API error ${response.status}: ${errorText.substring(0, 200)}`);
      throw new Error(`AI API request failed with status ${response.status}`);
    }

    const data = await response.json();
    return data.choices?.[0]?.message?.content || "";
  } finally {
    clearTimeout(timeout);
  }
}

export async function askClaudeJSON<T>(
  systemPrompt: string,
  userMessage: string
): Promise<T> {
  const fullSystemPrompt = `${systemPrompt}

CRITICAL: You MUST respond with ONLY valid JSON. No markdown, no explanation, no text before or after the JSON.
If your JSON contains code strings, make sure all special characters are properly escaped for JSON (backslashes, quotes, newlines).`;

  const result = await askClaude(fullSystemPrompt, userMessage);
  return extractJSON<T>(result);
}
