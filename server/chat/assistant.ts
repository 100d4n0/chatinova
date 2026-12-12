import { invokeLLM } from "../_core/llm";
import { getMessages, type MessageView } from "./service";

function describe(message: MessageView): string {
  if (message.deleted) return "";
  const author = message.senderName || "Sistema";
  switch (message.kind) {
    case "image":
      return `${author}: [foto] ${message.body ?? ""}`.trim();
    case "video":
      return `${author}: [vídeo] ${message.body ?? ""}`.trim();
    case "audio":
      return `${author}: [áudio] ${message.body ?? ""}`.trim();
    case "file":
      return `${author}: [arquivo ${message.attachmentName ?? ""}] ${message.body ?? ""}`.trim();
    case "system":
      return `Sistema: ${message.body ?? ""}`;
    default:
      return `${author}: ${message.body ?? ""}`;
  }
}

function extractText(result: Awaited<ReturnType<typeof invokeLLM>>): string {
  const content = result.choices?.[0]?.message?.content;
  if (typeof content === "string") return content.trim();
  if (Array.isArray(content)) {
    return content
      .map(part => (part.type === "text" ? part.text : ""))
      .join(" ")
      .trim();
  }
  return "";
}

async function transcriptFor(conversationId: number, userId: number, limit = 60): Promise<string> {
  const { messages } = await getMessages(conversationId, userId, { limit });
  return messages.map(describe).filter(Boolean).join("\n").slice(0, 12000);
}

const SYSTEM_PROMPT =
  "Você é o assistente de atendimento do Nexo Chat, um mensageiro usado por uma empresa de SaaS. " +
  "Responda sempre em português do Brasil, com tom direto e cordial. Não invente fatos que não estejam na conversa.";

export async function summarizeConversation(conversationId: number, userId: number): Promise<{ summary: string }> {
  const transcript = await transcriptFor(conversationId, userId);
  if (!transcript) throw new Error("Ainda não há mensagens nesta conversa para resumir.");
  const result = await invokeLLM({
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      {
        role: "user",
        content:
          `Resuma a conversa abaixo para um colega que vai assumir o atendimento.\n\n${transcript}\n\n` +
          "Use no máximo 5 tópicos curtos em texto simples (sem markdown), seguidos de uma linha começando com " +
          '"Pendências:" quando houver algo em aberto.',
      },
    ],
    maxTokens: 700,
  });
  const summary = extractText(result);
  if (!summary) throw new Error("O assistente não retornou um resumo. Tente novamente.");
  return { summary };
}

export async function suggestReplies(
  conversationId: number,
  userId: number
): Promise<{ suggestions: string[] }> {
  const transcript = await transcriptFor(conversationId, userId, 30);
  if (!transcript) throw new Error("Ainda não há mensagens nesta conversa.");
  const result = await invokeLLM({
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      {
        role: "user",
        content:
          `Conversa recente:\n\n${transcript}\n\n` +
          "Sugira 3 respostas curtas (máximo 2 frases cada) que o atendente poderia enviar agora. " +
          "Responda apenas com as 3 sugestões, uma por linha, sem numeração, sem markdown e sem comentários.",
      },
    ],
    maxTokens: 400,
  });
  const text = extractText(result);
  if (!text) throw new Error("O assistente não retornou sugestões. Tente novamente.");
  const suggestions = text
    .split("\n")
    .map(line => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
    .filter(line => line.length > 3)
    .slice(0, 3);
  if (suggestions.length === 0) throw new Error("O assistente não retornou sugestões. Tente novamente.");
  return { suggestions };
}
