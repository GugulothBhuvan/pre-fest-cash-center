// Browser side of the Gemini tool loop: the model asks for a tool, the browser runs it on the live state,
// and sends the result back. The API key never reaches the browser.
import { runTool, type TaskProposal, type ToolContext, type ToolResult } from './tools';

export interface GeminiPart {
  text?: string;
  functionCall?: { name: string; args?: Record<string, unknown> };
  functionResponse?: { name: string; response: Record<string, unknown> };
  [k: string]: unknown;
}
export interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

export interface ToolCallLog {
  name: string;
  args: Record<string, unknown>;
  result: ToolResult;
}

export async function checkOnline(): Promise<{ configured: boolean; model?: string }> {
  try {
    const r = await fetch('/api/chat', { method: 'GET' });
    if (!r.ok) return { configured: false };
    const ct = r.headers.get('content-type') ?? '';
    if (!ct.includes('json')) return { configured: false };
    return (await r.json()) as { configured: boolean; model?: string };
  } catch {
    return { configured: false };
  }
}

export async function askOnline(
  history: GeminiContent[],
  userText: string,
  ctx: ToolContext,
  meta: Record<string, unknown>,
): Promise<{ history: GeminiContent[]; text: string; calls: ToolCallLog[]; proposal?: TaskProposal; cite: string[] }> {
  const h: GeminiContent[] = [...history, { role: 'user', parts: [{ text: userText }] }];
  const calls: ToolCallLog[] = [];
  let proposal: TaskProposal | undefined;
  for (let step = 0; step < 6; step++) {
    const r = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ contents: h, context: meta }),
    });
    const j = (await r.json().catch(() => ({}))) as { content?: GeminiContent; error?: string };
    if (!r.ok || !j.content) throw new Error(j.error ?? `HTTP ${r.status}`);
    const content: GeminiContent = { role: 'model', parts: j.content.parts ?? [] };
    h.push(content);
    const fcs = content.parts.filter((p) => p.functionCall);
    if (!fcs.length) {
      const text = content.parts
        .map((p) => p.text ?? '')
        .join('')
        .trim();
      return { history: h, text: text || '(no answer)', calls, proposal, cite: [...new Set(calls.flatMap((c) => c.result.cite))] };
    }
    const responses: GeminiPart[] = fcs.map((p) => {
      const { name, args = {} } = p.functionCall!;
      const result = runTool(name, args, ctx);
      calls.push({ name, args, result });
      if (result.proposal) proposal = result.proposal;
      return { functionResponse: { name, response: { ok: result.ok, result: result.data, cite: result.cite.slice(0, 60), cite_total: result.cite.length } } };
    });
    h.push({ role: 'user', parts: responses });
  }
  return { history: h, text: 'Stopped after 6 tool steps without a final answer.', calls, proposal, cite: [...new Set(calls.flatMap((c) => c.result.cite))] };
}
