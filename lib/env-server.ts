import "server-only";
export const SERVER_ENV = {
    openrouterApiKey: process.env.OPENROUTER_API_KEY ?? "",
    openrouterModel: process.env.OPENROUTER_MODEL ?? "openrouter/free",
    // TESTS ONLY (the E2E fake OpenRouter, tests/e2e/support/mock-openrouter.ts). Empty = the
    // official API. Never set it in a deployment: every prompt would go to that host.
    openrouterBaseUrl: process.env.OPENROUTER_BASE_URL ?? "",
} as const;
