// CorrectAI domain rules on top of the generic text kit (lib/text/): what KIND of edits the
// model made, and the AI-disclosure verdict that follows (EU AI Act, art. 50 — assistive
// editing exception). Pure: no React, no IO. lib/text/ keeps the generic measure (diff, similarity,
// bands); the legal meaning of an edit belongs here (docs/text-tools.md).
import { isPunctuation, isWhitespace, skeletonOf, type DiffOp } from "@/lib/text/diff";

/** Similarity ratio (on skeletons) at or above which a word replacement is a FORM fix (typo). */
export const FORM_RATIO = 0.6;
/**
 * Re-read advice (UX, not legal): a form-only correction below this similarity (%) AND with at
 * least REVIEW_MIN_FIXES fixes. The minimum keeps short texts calm: one accent in four words
 * is 75% but needs no re-read. Product choices (README: "Règles du verdict"), no law sets a figure.
 */
export const REVIEW_THRESHOLD = 80;
export const REVIEW_MIN_FIXES = 3;

export type EditKind = "none" | "form" | "content";

/** Levenshtein distance (two rolling rows). */
export function levenshtein(a: string, b: string): number {
    if (a === b) return 0;
    if (a.length === 0) return b.length;
    if (b.length === 0) return a.length;
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    let curr = new Array<number>(b.length + 1);
    for (let i = 1; i <= a.length; i++) {
        curr[0] = i;
        for (let j = 1; j <= b.length; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
        }
        [prev, curr] = [curr, prev];
    }
    return prev[b.length];
}

/**
 * FORM = spelling/accent/case/typo or punctuation; CONTENT = a word added, removed or swapped
 * for a different one (a rewording). Whitespace-only edits do not count.
 */
export function classifyOp(op: DiffOp): EditKind {
    if (op.type === "equal" || isWhitespace(op.text)) return "none";
    if (op.type === "insert" || op.type === "delete") return isPunctuation(op.text) ? "form" : "content";
    const before = skeletonOf(op.old ?? "");
    const after = skeletonOf(op.text);
    if (before === after) return "form";
    const longest = Math.max(before.length, after.length);
    return 1 - levenshtein(before, after) / longest >= FORM_RATIO ? "form" : "content";
}

// French negation: restoring or dropping the "ne" / "n'" of a negation the sentence ALREADY
// carries ("Je me souviens pas" -> "Je ne me souviens pas") does not change the meaning: FORM.
// Adding or removing the negating word itself ("pas", "jamais"…) inverts it and stays CONTENT,
// so the partner must be an UNCHANGED word of the same sentence. Skeletons (accent-free).
const NE_WORDS = new Set(["ne", "n"]);
const NEGATION_WORDS = new Set(["pas", "plus", "jamais", "rien", "personne", "aucun", "aucune", "guere"]);
// Elided pronoun unfolded with the "n'" ("j'ai pas" -> "je n'ai pas", "c'est" -> "ce n'est").
const ELIDED = new Set(["j", "c", "m", "t", "s", "l", "d", "qu"]);
const SENTENCE_END = /[.!?…\n]/;

/** Skeleton of a word present in both versions (unchanged, or only its accents/case fixed). */
function keptWord(op: DiffOp): string | null {
    if (op.type === "equal") return skeletonOf(op.text);
    if (op.type === "replace" && skeletonOf(op.old ?? "") === skeletonOf(op.text)) return skeletonOf(op.text);
    return null;
}

/** Does this run of ops (one sentence) keep a negating word, "nulle part" included? */
function keepsNegation(ops: readonly DiffOp[]): boolean {
    const words = ops.map(keptWord).filter((w): w is string => w !== null && w !== "");
    return words.some((w, k) => NEGATION_WORDS.has(w) || (w === "nulle" && words[k + 1] === "part"));
}

/** "j" <-> "je", "c" <-> "ce", "qu" <-> "que"… (either direction). */
function isElision(a: string, b: string): boolean {
    return (ELIDED.has(a) && b === `${a}e`) || (ELIDED.has(b) && a === `${b}e`);
}

/**
 * Kind of every op, with the sentence context that a single op lacks: an inserted/deleted
 * "ne" / "n'" is FORM when its sentence keeps a negating word, and so is the elided pronoun
 * unfolded (or folded) next to it. Everything else is classifyOp.
 *
 * The word diff aligns the elided forms two ways, both handled:
 * - « j'ai » -> « je n'ai »: replace j->je, then insert "n" (and the reverse: replace je->j, delete "n");
 * - « je n'ai » -> « j'ai »: delete "je", then replace n->j (and the reverse: insert "je", replace j->n).
 */
export function classifyOps(ops: readonly DiffOp[]): EditKind[] {
    const kinds = ops.map(classifyOp);
    // Sentence index of each op: a new sentence starts after an op holding . ! ? … or a line break.
    const sentenceOf: number[] = [];
    let sentence = 0;
    for (const op of ops) {
        sentenceOf.push(sentence);
        if (SENTENCE_END.test(op.text)) sentence++;
    }
    const negated = (s: number) => keepsNegation(ops.filter((_, k) => sentenceOf[k] === s));
    // The closest previous op that is not a whitespace-only edit.
    const previous = (i: number): number => {
        let j = i - 1;
        while (j >= 0 && kinds[j] === "none" && ops[j].type !== "equal") j--;
        return j;
    };
    ops.forEach((op, i) => {
        if (op.type === "insert" || op.type === "delete") {
            if (!NE_WORDS.has(skeletonOf(op.text)) || !negated(sentenceOf[i])) return;
            kinds[i] = "form";
            const j = previous(i);
            const prev = ops[j];
            if (prev?.type === "replace" && isElision(skeletonOf(prev.old ?? ""), skeletonOf(prev.text)))
                kinds[j] = "form";
            return;
        }
        if (op.type !== "replace") return;
        // One side is the "n'", the other the elided pronoun; the full pronoun is the op before.
        const [a, b] = [skeletonOf(op.old ?? ""), skeletonOf(op.text)];
        const pronoun = NE_WORDS.has(a) ? b : NE_WORDS.has(b) ? a : null;
        if (pronoun === null || !negated(sentenceOf[i])) return;
        const j = previous(i);
        const prev = ops[j];
        if ((prev?.type === "insert" || prev?.type === "delete") && isElision(skeletonOf(prev.text), pronoun)) {
            kinds[i] = "form";
            kinds[j] = "form";
        }
    });
    return kinds;
}

/**
 * What the result shows (label key in messages → corrector.bands, tone in constants/corrector):
 * driven by the KIND and NUMBER of edits, not by the percentage alone, so a short text with
 * one accent fix stays "great". perfect = no edit; great = 1 to REVIEW_MIN_FIXES - 1 form
 * fixes; good = more form fixes; low = form fixes with a re-read advised; reworded = any
 * content edit (AI notice advised).
 */
export type VerdictLevel = "perfect" | "great" | "good" | "low" | "reworded";

export interface Verdict {
    level: VerdictLevel;
    formCount: number;
    contentCount: number;
    /** Any rewording => the AI touched the substance: an "AI-generated" label is advised. */
    requireAiTag: boolean;
    /** Form-only corrections: the text stays the author's own, ready to post. */
    readyToPost: boolean;
    /** Ready to post, but so many fixes that a careful re-read is advised (UX, not legal). */
    reviewAdvised: boolean;
}

export function verdictFor(ops: DiffOp[], percent: number, reviewThreshold = REVIEW_THRESHOLD): Verdict {
    let formCount = 0;
    let contentCount = 0;
    for (const kind of classifyOps(ops)) {
        if (kind === "form") formCount++;
        else if (kind === "content") contentCount++;
    }
    const requireAiTag = contentCount > 0;
    const readyToPost = !requireAiTag;
    const reviewAdvised = readyToPost && formCount >= REVIEW_MIN_FIXES && percent < reviewThreshold;
    const level: VerdictLevel = requireAiTag
        ? "reworded"
        : reviewAdvised
          ? "low"
          : formCount === 0
            ? "perfect"
            : formCount < REVIEW_MIN_FIXES
              ? "great"
              : "good";
    return { level, formCount, contentCount, requireAiTag, readyToPost, reviewAdvised };
}
