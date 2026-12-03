import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { ARTICLES_ENABLED } from "../../constants/site";
import { mockRun } from "./support/ai";
import { blockDisqus } from "./support/disqus";
import { lp } from "./support/locale-path";
import { localized } from "./support/pathnames";

// Minimum accessibility (docs/seo-layout.md → Accessibility): axe-core, WCAG 2.0/2.1 A + AA rules,
// on every public page type, in both themes and two locales. No rule is disabled: a failure is a
// real violation to fix in the code (or, for a brand colour, a design decision to take).
// Third-party iframes (Disqus, YouTube) are not ours to fix: they are excluded by selector, and
// Disqus is blocked anyway (never loaded from a spec, tests/e2e/comments.spec.ts covers it).

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
const LOCALES = ["fr", "en"] as const;
const THEMES = ["dark", "light"] as const;
// The browser language of each locale: the DEFAULT locale has no URL prefix (lp()), so "/" is
// negotiated from Accept-Language; without it a French-default site (CorrectAI) serves English.
const BROWSER_LOCALE = { fr: "fr-FR", en: "en-US" } as const;

// Hydrated (SplashLoader hid the splash) and settled: the scan sees the page a visitor uses.
async function ready(page: Page) {
    await expect(page.locator("#app-splash")).toHaveClass(/is-leaving/);
    await page.waitForTimeout(300);
}

async function scan(page: Page) {
    const results = await new AxeBuilder({ page })
        .withTags(WCAG_TAGS)
        // Third-party embeds (their markup is not ours): YouTube player, Disqus thread.
        .exclude('iframe[src*="youtube"]')
        .exclude("#disqus_thread")
        .analyze();
    // A readable failure: rule, impact, and the first offending nodes.
    const report = results.violations.map((v) => ({
        rule: v.id,
        impact: v.impact,
        help: v.help,
        nodes: v.nodes.slice(0, 5).map((n) => n.target.join(" ")),
        // axe's own explanation for the first node (contrast ratio and colours, missing name...).
        why: v.nodes[0]?.failureSummary,
    }));
    expect(report).toEqual([]);
}

// The served URL of the first entry of the article listing (slugs are translated per locale).
async function firstArticleUrl(page: Page, locale: string): Promise<string> {
    await page.goto(localized(locale, "/articles"));
    const href = await page.locator(".article-feed .article-teaser__title a").first().getAttribute("href");
    if (!href) throw new Error("no article in the listing");
    return href;
}

for (const theme of THEMES) {
    test.describe(`axe WCAG 2.1 AA, ${theme} theme`, () => {
        // The demo follows the system theme on a first visit (initialThemeMode="system").
        test.use({ colorScheme: theme });
        test.beforeEach(async ({ page }) => {
            await blockDisqus(page);
        });

        for (const locale of LOCALES)
            test.describe(locale, () => {
                test.use({ locale: BROWSER_LOCALE[locale] });
                const pages: [string, string][] = [
                    ["home", lp(locale, "/")],
                    ["legal", localized(locale, "/legal")],
                    ["privacy", localized(locale, "/privacy")],
                    ["cookies", localized(locale, "/cookies")],
                    ["sitemap", localized(locale, "/sitemap")],
                    ["404", lp(locale, "/this-page-does-not-exist")],
                ];
                if (ARTICLES_ENABLED) pages.push(["articles list", localized(locale, "/articles")]);

                for (const [name, url] of pages) {
                    test(`${locale} ${name}`, async ({ page }) => {
                        await page.goto(url);
                        await ready(page);
                        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
                        // The scan really ran in the locale it is named after.
                        await expect(page.locator("html")).toHaveAttribute("lang", locale);
                        await scan(page);
                    });
                }

                test(`${locale} article`, async ({ page }) => {
                    test.skip(!ARTICLES_ENABLED, "articles section disabled (ARTICLES_ENABLED = false)");
                    await page.goto(await firstArticleUrl(page, locale));
                    await ready(page);
                    await scan(page);
                });
            });
    });
}

// CorrectAI's tool (components/home/Corrector.tsx) in every state a visitor can see: the
// home scan above covers the arrival state (stored correction, "success" band); these drive it
// through the other score bands, the stale result, the confirm dialog and the toasts.
// /api/run is mocked (tests/e2e/support/ai.ts): no spec reaches the model.
const SCORE_CASES = [
    // [tone, source, corrected]: similarity 100 / 94 / 25 (lib/text/similarity, constants/corrector BAND_TONES).
    ["success", "Texte deja parfait.", "Texte deja parfait."],
    [
        "warning",
        "Le chat dort sur le canape du salon depuis ce matin avec son ami le chien.",
        "Le chat dort sur le canapé du salon depuis ce matin avec son ami le chien.",
    ],
    ["error", "Le chat dort sur le canape du salon.", "Le chien mange dans la cuisine du voisin."],
] as const;

for (const theme of THEMES) {
    test.describe(`axe WCAG 2.1 AA, CorrectAI tool, ${theme} theme`, () => {
        test.use({ colorScheme: theme, locale: BROWSER_LOCALE.fr });
        const tool = (page: Page) => page.locator("section.corrector");
        const input = (page: Page) => tool(page).getByRole("textbox", { name: "Texte à corriger" });

        async function correct(page: Page, source: string, corrected: string) {
            await mockRun(page, { body: { text: JSON.stringify({ corrected }) } });
            await page.goto(lp("fr", "/"));
            await ready(page);
            await expect(async () => {
                await input(page).fill(source);
                await expect(input(page)).toHaveValue(source, { timeout: 500 });
            }).toPass();
            await tool(page)
                .getByRole("button", { name: /Lancer la correction/ })
                .click();
        }

        for (const [tone, source, corrected] of SCORE_CASES) {
            test(`score band "${tone}", result pane, legend and toast`, async ({ page }) => {
                await correct(page, source, corrected);
                await expect(tool(page).locator(`.corrector-score--${tone}`)).toBeVisible();
                await expect(page.locator('.toast-region [role="alert"]').first()).toBeVisible();
                await page.waitForTimeout(500); // toast fade-in over
                await scan(page);
            });
        }

        test("stale result (edited source) and the reset confirm dialog", async ({ page }) => {
            await page.goto(lp("fr", "/"));
            await ready(page);
            await expect(async () => {
                await input(page).fill("Mon propre texte.");
                await expect(input(page)).toHaveValue("Mon propre texte.", { timeout: 500 });
            }).toPass();
            await expect(tool(page).getByText("Modifié")).toBeVisible();
            await scan(page);
            await tool(page)
                .getByRole("button", { name: /Vider les deux zones/ })
                .click();
            await expect(page.getByRole("dialog")).toBeVisible();
            // Past the fade-in: mid-transition the dimmed text would fail contrast for no reason.
            await page.waitForTimeout(500);
            await scan(page);
        });

        test("error toast (unusable reply)", async ({ page }) => {
            await mockRun(page, { status: 502, body: { error: { code: "unusable", message: "unusable" } } });
            await page.goto(lp("fr", "/"));
            await ready(page);
            await expect(async () => {
                await input(page).fill("Un texte a corriger.");
                await expect(input(page)).toHaveValue("Un texte a corriger.", { timeout: 500 });
            }).toPass();
            await tool(page)
                .getByRole("button", { name: /Lancer la correction/ })
                .click();
            await expect(page.locator('.toast-region [role="alert"]').first()).toBeVisible();
            await page.waitForTimeout(500); // toast fade-in over
            await scan(page);
        });
    });
}

test.describe("Keyboard", () => {
    // French browser: lp("fr", "/") is "/" on a French-default site; the "en" URLs carry a prefix.
    test.use({ locale: BROWSER_LOCALE.fr });
    test("Tab from page load reaches the skip link first, Enter moves focus into <main>", async ({ page }) => {
        await page.goto(lp("en", "/"));
        await ready(page);
        await page.keyboard.press("Tab");
        const skip = page.locator(".skip-link");
        await expect(skip).toBeFocused();
        await expect(skip).toBeVisible();
        await expect(skip).toHaveAttribute("href", "#main");
        await page.keyboard.press("Enter");
        await expect(page.locator("main#main")).toBeFocused();
        // The next Tab continues INSIDE the content, not back in the header.
        await page.keyboard.press("Tab");
        expect(await page.evaluate(() => !!document.activeElement?.closest("main"))).toBe(true);
    });

    test("the skip link is localized", async ({ page }) => {
        await page.goto(lp("fr", "/"));
        await ready(page);
        await expect(page.locator(".skip-link")).toHaveText("Aller au contenu");
    });

    test("language switcher: Enter opens, Escape closes and returns focus to the button", async ({ page }) => {
        await page.goto(lp("en", "/"));
        await ready(page);
        const header = page.getByRole("banner");
        const button = header.locator(".lang__btn");
        await button.focus();
        await page.keyboard.press("Enter");
        await expect(button).toHaveAttribute("aria-expanded", "true");
        const options = header.locator(".lang__opt");
        await page.keyboard.press("Tab");
        await expect(options.first()).toBeFocused();
        await page.keyboard.press("Escape");
        await expect(button).toHaveAttribute("aria-expanded", "false");
        await expect(options).toHaveCount(0);
        await expect(button).toBeFocused();
    });

    test("the pre-hydration splash is hidden from assistive tech and holds no focusable element", async ({ page }) => {
        await page.goto(lp("en", "/"));
        const splash = page.locator("#app-splash");
        await expect(splash).toHaveAttribute("aria-hidden", "true");
        await expect(splash.locator("a, button, input, select, textarea, [tabindex]")).toHaveCount(0);
    });
});
