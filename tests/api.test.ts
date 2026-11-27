// api/chat.ts (Vercel function) and the browser tool loop, with Gemini mocked. No network, no key.
import { afterEach, describe, expect, it, vi } from 'vitest';
import handler, { TOOL_DECLARATIONS } from '../api/chat';
import { askOnline } from '../src/copilot/online';
import raw from '../src/data/campusfest2025.json';
import { clean } from '../src/engine/engine';
import type { RawDataset } from '../src/engine/types';

function res() {
  const r = { code: 0, body: undefined as unknown, status(c: number) { r.code = c; return r; }, json(o: unknown) { r.body = o; return r; } };
  return r;
}

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_MODEL;
});

describe('api/chat', () => {
  it('GET reports configuration without leaking the key', async () => {
    process.env.GEMINI_API_KEY = 'secret-key';
    const r = res();
    await handler({ method: 'GET' }, r);
    expect(r.body).toEqual({ configured: true, model: 'gemini-3.5-flash' });
    expect(JSON.stringify(r.body)).not.toContain('secret');
  });
  it('POST without key → 503 offline', async () => {
    const r = res();
    await handler({ method: 'POST', body: { contents: [{ role: 'user', parts: [{ text: 'hi' }] }] } }, r);
    expect(r.code).toBe(503);
  });
  it('rejects tools outside the allowlist', async () => {
    process.env.GEMINI_API_KEY = 'k';
    const r = res();
    await handler({ method: 'POST', body: { contents: [{ role: 'user', parts: [{ functionResponse: { name: 'drop_tables', response: {} } }] }] } }, r);
    expect(r.code).toBe(400);
  });
  it('relays a function call and sends tool schemas + key header to Gemini', async () => {
    process.env.GEMINI_API_KEY = 'k';
    process.env.GEMINI_MODEL = 'gemini-test';
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: 'get_funnel', args: {} } }] }, finishReason: 'STOP' }] }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const r = res();
    await handler({ method: 'POST', body: { contents: [{ role: 'user', parts: [{ text: 'funnel?' }] }], context: { dataset_label: 'X', as_of: '2025-04-20' } } }, r);
    expect(r.code).toBe(200);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('models/gemini-test:generateContent');
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('k');
    const sent = JSON.parse(String(init.body));
    expect(sent.tools[0].functionDeclarations.map((t: { name: string }) => t.name)).toEqual(TOOL_DECLARATIONS.map((t) => t.name));
    expect(sent.systemInstruction.parts[0].text).toContain('cite');
  });
});

describe('browser tool loop (askOnline)', () => {
  it('executes the requested tool locally and returns the model answer with citations', async () => {
    const ds = clean(raw as unknown as RawDataset);
    let call = 0;
    const seen: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_u: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      seen.push(body);
      call++;
      const content = call === 1
        ? { role: 'model', parts: [{ functionCall: { name: 'get_channel_performance', args: { origin: 'cold' } } }] }
        : { role: 'model', parts: [{ text: 'Cold-origin: 0 of 33 confirmed (O027, …).' }] };
      return new Response(JSON.stringify({ content }), { status: 200 });
    }));
    const r = await askOnline([], 'how did cold do?', { ds, asOf: '2025-04-20', tasks: [] }, {});
    expect(r.calls[0].name).toBe('get_channel_performance');
    const wc = (r.calls[0].result.data as { warm_vs_cold: { cold: { opps: number; confirmed: number } } }).warm_vs_cold.cold;
    expect([wc.confirmed, wc.opps]).toEqual([0, 33]);
    expect(r.text).toContain('0 of 33');
    expect(r.cite.length).toBeGreaterThan(0);
    const second = seen[1] as { contents: Array<{ role: string; parts: Array<{ functionResponse?: { name: string } }> }> };
    expect(second.contents.at(-1)?.parts[0].functionResponse?.name).toBe('get_channel_performance');
  });
});
