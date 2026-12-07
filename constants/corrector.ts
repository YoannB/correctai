// CorrectAI tool settings (tool-specific; constants/site.ts holds the site identity and configuration).

/** Input cap: the LinkedIn post norm. Mirrors `maxPromptChars` in capabilities/agents/correct.md. */
export const MAX_CHARS = 3000;
/** Visible lines of BOTH panes (same `rows` => same height, docs/text-tools.md). */
export const EDITOR_ROWS = 10;
/** Example ids, in display order; copy in messages/*.json → corrector.examples.<id>. */
export const EXAMPLE_IDS = ["linkedin", "pro", "long"] as const;
export type ExampleId = (typeof EXAMPLE_IDS)[number];
/** Example loaded on arrival (its stored correction is shown, no AI call). */
export const DEFAULT_EXAMPLE: ExampleId = "long";
/** Agent file id (capabilities/agents/<id>.md). */
export const CORRECT_AGENT_ID = "correct";
/**
 * Colour of each verdict level (lib/correct/verdict → VerdictLevel). Form-only corrections stay
 * green whatever the percentage (the text is still the author's); orange = rewording.
 */
export const LEVEL_TONES = {
    perfect: "success",
    great: "success",
    good: "success",
    low: "success",
    reworded: "warning",
} as const;
