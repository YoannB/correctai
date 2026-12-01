import { expect, test, type APIRequestContext } from "@playwright/test";
import { MOCK_OPENROUTER_PORT, MOCK_PREFIX } from "./support/mock-openrouter";

// SERVER CONTRACT of the agent output contract (docs/ai-capabilities.md → Output contract):
// the FAKE OpenRouter returns the reply each spec chooses, the real route handles it. The
// CorrectAI `correct` agent declares `output: json` + `outputFields: corrected`.
//
// Quota: under `next dev` the in-memory store enforces the server quota, so every answer
// carries `quota.remaining` and the refund is checked here. In CI (`next start`, fail-open,
// no Netlify Blobs) the quota is not enforced and no `quota` field is sent: the refund is then
// proven by tests/unit/quota-core.test.ts, and this spec says so in its annotations.

const MOCK = `http://127.0.0.1:${MOCK_OPENROUTER_PORT}`;
const LIMIT = Number(process.env.NEXT_PUBLIC_AI_DAILY_LIMIT ?? "0");

function uniqueId(suffix: string): string {
    const info = test.info();
    return `out-${suffix}-${info.workerIndex}-${info.testId}-${info.retry}`;
}

type RunReply = { status: number; body: { text?: string; error?: { code: string }; quota?: { remaining: number } } };

async function runWithReply(request: APIRequestContext, ip: string, id: string, reply: string): Promise<RunReply> {
    const response = await request.post("/api/run", {
        headers: { "x-forwarded-for": ip },
        data: {
            agentId: "correct",
            prompt: `${MOCK_PREFIX}${JSON.stringify({ id, reply })}`,
            inputs: { locale: "en" },
        },
    });
    const seen = await request.get(`${MOCK}/seen?id=${encodeURIComponent(id)}`);
    expect(
        (await seen.json()).seen,
        "the app did not call the fake OpenRouter: start the dev server with OPENROUTER_BASE_URL",
    ).toBe(true);
    return { status: response.status(), body: await response.json() };
}

test.describe("POST /api/run — agent output contract (fake OpenRouter)", () => {
    test.describe.configure({ mode: "serial" });
    test.skip(LIMIT <= 0, "AI daily limit is 0: every call is denied before the model");

    test("broken JSON → 502 unusable", async ({ request }) => {
        const r = await runWithReply(request, uniqueId("broken"), uniqueId("broken-call"), '{"corrected": "cut');
        expect(r.status).toBe(502);
        expect(r.body).toMatchObject({ error: { code: "unusable" } });
        expect(r.body.text).toBeUndefined();
    });

    test("required field empty → 502 unusable", async ({ request }) => {
        const r = await runWithReply(
            request,
            uniqueId("empty-field"),
            uniqueId("empty-field-call"),
            '{"corrected":" "}',
        );
        expect(r.status).toBe(502);
        expect(r.body).toMatchObject({ error: { code: "unusable" } });
    });

    test("JSON wrapped in a fence and prose → 200 with canonical JSON", async ({ request }) => {
        const reply = 'Here you go:\n```json\n{ "corrected": "All good." }\n```\nAnything else?';
        const r = await runWithReply(request, uniqueId("fenced"), uniqueId("fenced-call"), reply);
        expect(r.status).toBe(200);
        expect(r.body.text).toBe('{"corrected":"All good."}');
    });

    test("an unusable reply is refunded: only the usable one is counted", async ({ request }) => {
        const ip = uniqueId("refund");
        const first = await runWithReply(request, ip, uniqueId("refund-1"), "not json at all");
        const second = await runWithReply(request, ip, uniqueId("refund-2"), "[1, 2]");
        const ok = await runWithReply(request, ip, uniqueId("refund-3"), '{"corrected":"Fine."}');

        expect(first.status).toBe(502);
        expect(second.status).toBe(502);
        expect(ok.status).toBe(200);

        if (ok.body.quota === undefined) {
            test.info().annotations.push({
                type: "quota not enforced",
                description: "fail-open (CI): refund covered by tests/unit/quota-core.test.ts",
            });
            expect(first.body.quota).toBeUndefined();
            return;
        }
        // Both unusable replies were refunded, the usable one costs exactly one credit.
        expect(first.body.quota).toEqual({ remaining: LIMIT });
        expect(second.body.quota).toEqual({ remaining: LIMIT });
        expect(ok.body.quota).toEqual({ remaining: LIMIT - 1 });
    });
});
