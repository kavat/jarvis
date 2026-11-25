const BASE_URL = (
  process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434"
).replace(/\/$/, "");

const NEEDS_TOOLS = /\b(aggiungi|segna|fissa|ricorda|ricordami|salva|cancella|elimina|rimuovi|agenda|impegn[oi]|appuntament[oi]|calendario|memoria)\b/i;
const noToolsModels = new Set(); // modelli che su Ollama non supportano i tools nativi

export async function status() {
  try {
    const r = await fetch(`${BASE_URL}/api/tags`, {
      signal: AbortSignal.timeout(3000),
    });

    if (!r.ok) {
      return { online: false, models: [] };
    }

    const data = await r.json();

    return {
      online: true,
      models: (data.models || []).map((m) => m.name),
    };
  } catch {
    return { online: false, models: [] };
  }
}

export async function streamChat(
  { model, messages, tools = [] },
  onText,
  signal
) {
  const lastUserMsg = [...messages].reverse().find((m) => m.role === "user")?.content || "";
  const isSmallModel = /:(0\.5|1|1\.5|2|3)b\b/i.test(model);
  const canTryTools = !noToolsModels.has(model) && tools.length > 0 && (!isSmallModel || NEEDS_TOOLS.test(lastUserMsg));

  const callOllama = async (withTools) => {
    const ollamaTools = withTools
      ? tools.map((tool) => ({
          type: "function",
          function: {
            name: tool.name,
            description: tool.description,
            parameters: tool.parameters,
          },
        }))
      : undefined;

    return fetch(`${BASE_URL}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages,
        tools: ollamaTools,
        stream: true,
        think: false,
        keep_alive: "15m",
        options: {
          temperature: 0.4,
          num_predict: 180,
          num_ctx: 2048,
        },
      }),
      signal,
    });
  };

  let r = await callOllama(canTryTools);

  if (r.status === 400 && canTryTools) {
    const errText = await r.text();
    if (/does not support tools/i.test(errText)) {
      noToolsModels.add(model);
      r = await callOllama(false);
    } else {
      throw Object.assign(new Error(`Ollama 400: ${errText.slice(0, 300)}`), { status: 400 });
    }
  }

  if (!r.ok) {
    const err = await r.text();
    throw Object.assign(
      new Error(`Ollama ${r.status}: ${err.slice(0, 300)}`),
      { status: r.status }
    );
  }

  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";
  const calls = [];

  for await (const chunk of r.body) {
    buffer += decoder.decode(chunk, { stream: true });

    let index;
    while ((index = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (!line) continue;

      let event;
      try {
        event = JSON.parse(line);
      } catch {
        continue;
      }

      const msg = event.message;
      if (!msg) continue;

      if (msg.content) {
        text += msg.content;
        onText(msg.content);
      }

      if (Array.isArray(msg.tool_calls)) {
        for (const tc of msg.tool_calls) {
          if (!tc.function?.name) continue;
          calls.push({
            id: tc.id || `ollama-${calls.length}-${Date.now()}`,
            name: tc.function.name,
            arguments:
              typeof tc.function.arguments === "string"
                ? tc.function.arguments
                : JSON.stringify(tc.function.arguments || {}),
          });
        }
      }
    }
  }

  return { text, calls };
}
