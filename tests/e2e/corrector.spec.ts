import { expect, test, type Page } from "@playwright/test";
import { firstToast, mockRun, mockRunSequence, mockRunWithCounter } from "./support/ai";
import { usageCount } from "./support/storage";

// CorrectAI tool (components/home/Corrector.tsx). /api/run is mocked: no spec reaches the model.
// "/fr" forces French (headless Chromium negotiates English on "/").

async function ready(page: Page) {
    await page.goto("/fr");
    await expect(page.locator("#app-splash")).toHaveClass(/is-leaving/);
}

const tool = (page: Page) => page.locator("section.corrector");
const input = (page: Page) => tool(page).getByRole("textbox", { name: "Texte à corriger" });
const result = (page: Page) => tool(page).getByRole("region", { name: "Texte corrigé" });
const runButton = (page: Page) => tool(page).getByRole("button", { name: /Lancer la correction|Correction.../ });
const example = (page: Page, name: string) => tool(page).getByRole("radio", { name });

// Retries until React owns the field: under `next dev` a fill can land before hydration ends.
async function typeText(page: Page, text: string) {
    await expect(async () => {
        await input(page).fill(text);
        await expect(input(page)).toHaveValue(text, { timeout: 500 });
    }).toPass();
}

// What /api/run answers for the `correct` agent: canonical JSON holding the declared field.
const reply = (corrected: string) => ({ text: JSON.stringify({ corrected }) });

test.describe("Corrector — examples, guard, stale result", () => {
    test("arrives on the default example with its stored correction (no AI call)", async ({ page }) => {
        const counter = await mockRunWithCounter(page, { body: reply("x") });
        await ready(page);
        await expect(example(page, "Un texte plus long")).toBeChecked();
        await expect(input(page)).toHaveValue(/de votre coté/);
        await expect(result(page).locator("mark.diff--replace")).toHaveText("côté");
        await expect(tool(page).getByText("Très bon !")).toBeVisible();
        await expect(tool(page).getByText("Prêt à poster")).toBeVisible();
        expect(counter.hits).toBe(0);
    });

    test("switching examples needs no confirmation; typed text does", async ({ page }) => {
        await ready(page);
        await example(page, "Un message pro").click();
        await expect(input(page)).toHaveValue(/vous contacté/);

        await typeText(page, "Mon propre texte avec une faute.");
        // The old result no longer matches the source: placeholder + "Modifié" flag.
        await expect(result(page)).toContainText("Le texte corrigé apparaîtra ici");
        await expect(tool(page).getByText("Modifié")).toBeVisible();

        await example(page, "Un commentaire LinkedIn").click();
        const dialog = page.getByRole("dialog");
        await expect(dialog).toContainText("Un commentaire LinkedIn");
        await dialog.getByRole("button", { name: "Annuler" }).click();
        await expect(input(page)).toHaveValue("Mon propre texte avec une faute.");

        await tool(page)
            .getByRole("button", { name: /Vider les deux zones/ })
            .click();
        await page.getByRole("dialog").getByRole("button", { name: "Réinitialiser" }).click();
        await expect(input(page)).toHaveValue("");
        await expect(runButton(page)).toBeDisabled();
    });

    test("the detected language follows the typed text", async ({ page }) => {
        await ready(page);
        await typeText(page, "I hope you are doing well and that this message finds you in good health.");
        await expect(tool(page).locator(".corrector__lang")).toContainText("English");
    });

    test("the French LinkedIn example is detected as French (not Español)", async ({ page }) => {
        await ready(page);
        await example(page, "Un commentaire LinkedIn").click();
        await expect(input(page)).toHaveValue(/Tres beau partage/);
        await expect(tool(page).locator(".corrector__lang")).toContainText("Français");
    });
});

test.describe("Corrector — AI call (client boundary)", () => {
    test("useful reply: pending guard, diff + verdict, credit consumed", async ({ page }) => {
        const counter = await mockRunWithCounter(page, {
            delayMs: 400,
            body: reply("Bonjour à tous, la réunion est décalée."),
        });
        await ready(page);
        await typeText(page, "Bonjour a tous, la reunion est decalee.");
        await runButton(page).click();
        await expect(input(page)).toBeDisabled();
        await expect(result(page).locator("mark.diff--replace").first()).toHaveText("à");
        await expect(input(page)).toBeEnabled();
        expect(counter.hits).toBe(1);
        expect(await usageCount(page)).toBe(1);
        // Visible confirmation: success toast + highlighted result pane.
        await expect(firstToast(page)).toContainText("Correction terminée : le texte corrigé est à jour.");
        await expect(tool(page).locator(".corrector__result--fresh")).toHaveCount(1);
    });

    // lib/correct/verdict: colour and label follow the KIND and NUMBER of edits, not the percentage.
    for (const [name, source, corrected, label, badge, tone] of [
        [
            "one accent in a short text (75%)",
            "Il va a Paris",
            "Il va à Paris",
            "Très bon !",
            "Prêt à poster",
            "success",
        ],
        [
            "three form fixes at 50%",
            "Tu es alle a la fete.",
            "Tu es allé à la fête.",
            "Nombreuses corrections",
            "à relire",
            "success",
        ],
        ["a rewording", "Il va a Paris", "Il part pour Lyon", "Reformulation détectée", "Tag « IA » requis", "warning"],
    ] as const) {
        test(`verdict: ${name}`, async ({ page }) => {
            await mockRun(page, { body: reply(corrected) });
            await ready(page);
            await typeText(page, source);
            await runButton(page).click();
            const score = tool(page).locator(`.corrector-score--${tone}`);
            await expect(score.getByText(label, { exact: true })).toBeVisible();
            await expect(score.getByText(badge)).toBeVisible();
        });
    }

    test("on an example whose stored correction is already shown, the reply is still confirmed", async ({ page }) => {
        // The default example already displays its correction: without feedback the call looked like a no-op.
        await mockRun(page, { body: reply("Texte déjà parfait.") });
        await ready(page);
        await typeText(page, "Texte déjà parfait.");
        await runButton(page).click();
        await expect(firstToast(page)).toContainText("aucune faute détectée");
        await expect(tool(page).locator(".corrector__result--fresh")).toHaveCount(1);
    });

    // Broken model replies are the SERVER's job now (output contract of capabilities/agents/correct.md,
    // covered by api-run-output.spec.ts): the browser only sees 200 + canonical JSON or 502 unusable.
    test("an unusable reply (502 unusable): dedicated toast, nothing shown, credit not consumed", async ({ page }) => {
        await mockRun(page, { status: 502, body: { error: { code: "unusable", message: "unusable" } } });
        await ready(page);
        await typeText(page, "Tres beau partage ! Cela me rappel un projet.");
        await runButton(page).click();
        await expect(firstToast(page)).toContainText("La réponse de l'IA est inutilisable");
        await expect(runButton(page)).toBeEnabled();
        await expect(result(page)).toContainText("Le texte corrigé apparaîtra ici");
        expect(await usageCount(page)).toBeNull();
    });

    test("the counter follows the server: quota.remaining wins over the local count", async ({ page }) => {
        // The server says 1 credit left (2 used today, e.g. from another tab): the badge shows 2, not 1.
        await mockRun(page, { body: { ...reply("Un texte à corriger."), quota: { remaining: 1 } } });
        await ready(page);
        await typeText(page, "Un texte a corriger.");
        await runButton(page).click();
        await expect(result(page).locator("mark.diff--replace")).toHaveText("à");
        expect(await usageCount(page)).toBe(2);
        // And on an error carrying the quota (here exhausted), the badge is aligned too.
        await mockRun(page, {
            status: 429,
            body: { error: { code: "rate", message: "quota" }, quota: { remaining: 0 } },
        });
        await typeText(page, "Un autre texte a corriger.");
        await runButton(page).click();
        await expect(firstToast(page)).toBeVisible();
        expect(await usageCount(page)).toBe(3);
    });

    for (const [name, mock] of [
        ["HTTP error", { status: 500, body: { error: { code: "provider", message: "provider" } } }],
        ["empty 200 reply", { body: { text: "" } }],
        ["rate limit", { status: 429, body: { error: { code: "rate", message: "quota" } } }],
    ] as const) {
        test(`${name}: error toast, button re-enabled, credit not consumed`, async ({ page }) => {
            await mockRun(page, mock);
            await ready(page);
            await typeText(page, "Un texte a corriger.");
            await runButton(page).click();
            await expect(firstToast(page)).toBeVisible();
            await expect(runButton(page)).toBeEnabled();
            expect(await usageCount(page)).toBeNull();
        });
    }

    test("credit consumed only on a useful reply: error then success", async ({ page }) => {
        await mockRunSequence(page, [
            { status: 429, body: { error: { code: "rate", message: "quota" } } },
            { body: reply("Un texte à corriger.") },
        ]);
        await ready(page);
        await typeText(page, "Un texte a corriger.");
        await runButton(page).click();
        await expect(firstToast(page)).toBeVisible();
        expect(await usageCount(page)).toBeNull();
        await runButton(page).click();
        await expect(result(page).locator("mark.diff--replace")).toHaveText("à");
        expect(await usageCount(page)).toBe(1);
    });
});
