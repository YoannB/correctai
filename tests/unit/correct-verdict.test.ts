import { classifyOp, classifyOps, levenshtein, verdictFor } from "@/lib/correct/verdict";
import { diffWords } from "@/lib/text/diff";
import { similarityPercent } from "@/lib/text/similarity";
import { describe, expect, it } from "vitest";

describe("levenshtein", () => {
    it("identical => 0", () => expect(levenshtein("abc", "abc")).toBe(0));
    it("empty side => other length", () => {
        expect(levenshtein("", "abc")).toBe(3);
        expect(levenshtein("abc", "")).toBe(3);
    });
    it("substitution, insertion, deletion", () => {
        expect(levenshtein("kitten", "sitting")).toBe(3);
        expect(levenshtein("rappel", "rappelle")).toBe(2);
    });
});

describe("classifyOp", () => {
    it("equal and whitespace-only ops => none", () => {
        expect(classifyOp({ type: "equal", text: "mot" })).toBe("none");
        expect(classifyOp({ type: "insert", text: " " })).toBe("none");
    });
    it("inserted/deleted punctuation => form", () => {
        expect(classifyOp({ type: "insert", text: "," })).toBe("form");
        expect(classifyOp({ type: "delete", text: "!" })).toBe("form");
    });
    it("inserted/deleted word => content", () => {
        expect(classifyOp({ type: "insert", text: "vraiment" })).toBe("content");
        expect(classifyOp({ type: "delete", text: "très" })).toBe("content");
    });
    it("replace with the same skeleton (accent/case) => form", () => {
        expect(classifyOp({ type: "replace", text: "côté", old: "coté" })).toBe("form");
    });
    it("replace with a close skeleton (typo) => form", () => {
        expect(classifyOp({ type: "replace", text: "rappelle", old: "rappel" })).toBe("form");
    });
    it("replace with a different word => content", () => {
        expect(classifyOp({ type: "replace", text: "excellent", old: "beau" })).toBe("content");
    });
    it("replace without old (defensive) => compares against an empty skeleton", () => {
        expect(classifyOp({ type: "replace", text: "mot" })).toBe("content");
    });
});

describe("verdictFor", () => {
    it("form-only corrections => ready to post, no tag", () => {
        // 1 fix over 12 words => 92% (above the review threshold).
        const before = "Je suis très content de vous écrire, tout se passe bien de votre coté.";
        const after = "Je suis très content de vous écrire, tout se passe bien de votre côté.";
        const ops = diffWords(before, after);
        const v = verdictFor(ops, similarityPercent(ops, before, after));
        expect(v).toEqual({
            formCount: 1,
            contentCount: 0,
            requireAiTag: false,
            readyToPost: true,
            reviewAdvised: false,
        });
    });
    it("a rewording => AI tag required, not ready", () => {
        const before = "Un beau partage.";
        const after = "Un excellent partage.";
        const ops = diffWords(before, after);
        const v = verdictFor(ops, similarityPercent(ops, before, after));
        expect(v.requireAiTag).toBe(true);
        expect(v.readyToPost).toBe(false);
        expect(v.reviewAdvised).toBe(false);
    });
    it("form-only but below the review threshold => review advised", () => {
        const v = verdictFor([{ type: "replace", text: "côté", old: "coté" }], 80);
        expect(v.reviewAdvised).toBe(true);
    });
    it("custom threshold", () => {
        expect(verdictFor([], 95, 99).reviewAdvised).toBe(true);
    });
});

describe("negation: the restored or dropped « ne » is FORM when the sentence keeps its negation", () => {
    const counts = (before: string, after: string) => {
        const v = verdictFor(diffWords(before, after), 100);
        return { form: v.formCount, content: v.contentCount, tag: v.requireAiTag };
    };

    it("real case: « Je me souviens pas » -> « Je ne me souviens pas » is form only", () => {
        expect(counts("Je me souviens pas l'avoir vu", "Je ne me souviens pas l'avoir vu")).toEqual({
            form: 1,
            content: 0,
            tag: false,
        });
    });

    it.each([
        ["pas", "Il vient pas", "Il ne vient pas"],
        ["plus", "Il vient plus", "Il ne vient plus"],
        ["jamais", "Il vient jamais", "Il ne vient jamais"],
        ["rien", "Il dit rien", "Il ne dit rien"],
        ["personne", "Il voit personne", "Il ne voit personne"],
        ["aucun", "Il a aucun doute", "Il n'a aucun doute"],
        ["aucune", "Elle a aucune idée", "Elle n'a aucune idée"],
        ["guère", "Il mange guère", "Il ne mange guère"],
        ["nulle part", "Il va nulle part", "Il ne va nulle part"],
    ])("partner « %s »: form", (_word, before, after) => {
        expect(counts(before, after).content).toBe(0);
    });

    it("elision unfolded with the « n' »: « j'ai pas » -> « je n'ai pas », « c'est pas » -> « ce n'est pas »", () => {
        expect(counts("j'ai pas fini", "je n'ai pas fini")).toEqual({ form: 2, content: 0, tag: false });
        expect(counts("c'est pas grave", "ce n'est pas grave")).toEqual({ form: 2, content: 0, tag: false });
    });

    it("the « ne » dropped (and the pronoun folded back) is form too", () => {
        expect(counts("je n'ai pas fini", "j'ai pas fini")).toEqual({ form: 2, content: 0, tag: false });
    });

    it("adding the negation itself inverts the meaning: « Je me souviens » -> « Je ne me souviens pas » stays content", () => {
        const c = counts("Je me souviens", "Je ne me souviens pas");
        expect(c.content).toBe(2);
        expect(c.tag).toBe(true);
    });

    it("the partner must be in the SAME sentence", () => {
        expect(counts("Je viens. Il dit pas.", "Je ne viens. Il dit pas.").content).toBe(1);
        // A line break also ends the sentence.
        expect(counts("Je viens\nIl dit pas", "Je ne viens\nIl dit pas").content).toBe(1);
    });

    it("a partner only fixed for accents still counts; « nulle » alone is no partner", () => {
        expect(counts("Il mange guere", "Il ne mange guère").content).toBe(0);
        expect(counts("Il va nulle", "Il ne va nulle").content).toBe(1);
    });

    it("classifyOps: pronoun guard branches", () => {
        // « ne » first op (no previous op), previous op an unrelated replace, previous op equal.
        expect(
            classifyOps([
                { type: "insert", text: "ne" },
                { type: "equal", text: " pas" },
            ]),
        ).toEqual(["form", "none"]);
        expect(
            classifyOps([
                { type: "replace", text: "tu", old: "toi" },
                { type: "insert", text: " " },
                { type: "insert", text: "n" },
                { type: "equal", text: "'" },
                { type: "equal", text: "as" },
                { type: "equal", text: " " },
                { type: "equal", text: "pas" },
            ]),
        ).toEqual(["content", "none", "form", "none", "none", "none", "none"]);
        // Mirror alignment: insert "je", then replace j -> n (« j'ai pas » -> « je n'ai pas »).
        expect(
            classifyOps([
                { type: "insert", text: "je" },
                { type: "insert", text: " " },
                { type: "replace", text: "n", old: "j" },
                { type: "equal", text: "'" },
                { type: "equal", text: "ai" },
                { type: "equal", text: " " },
                { type: "equal", text: "pas" },
            ]),
        ).toEqual(["form", "none", "form", "none", "none", "none", "none"]);
        // A replace touching "n'" without the matching full pronoun before it stays as classified:
        // previous op equal, previous insert of another word, or no negation in the sentence.
        expect(
            classifyOps([
                { type: "equal", text: "je" },
                { type: "replace", text: "j", old: "n" },
                { type: "equal", text: " pas" },
            ]),
        ).toEqual(["none", "content", "none"]);
        expect(
            classifyOps([
                { type: "insert", text: "tu" },
                { type: "replace", text: "n", old: "j" },
                { type: "equal", text: " pas" },
            ]),
        ).toEqual(["content", "content", "none"]);
        expect(
            classifyOps([
                { type: "insert", text: "je" },
                { type: "replace", text: "n", old: "j" },
            ]),
        ).toEqual(["content", "content"]);
        // Defensive: replace ops without `old` (never produced by diffWords).
        expect(
            classifyOps([
                { type: "replace", text: "je" },
                { type: "insert", text: "n" },
                { type: "replace", text: "pas" },
                { type: "equal", text: " plus" },
            ]),
        ).toEqual(["content", "form", "content", "none"]);
        // A replaced partner (different word) is not kept: the « ne » stays content.
        expect(
            classifyOps([
                { type: "insert", text: "ne" },
                { type: "equal", text: " " },
                { type: "replace", text: "pas", old: "point" },
            ]),
        ).toEqual(["content", "none", "content"]);
    });
});
