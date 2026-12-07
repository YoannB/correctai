# CorrectAI

Correcteur d'orthographe et de grammaire par IA, gratuit, qui corrige **la forme** (orthographe, accords,
conjugaison, ponctuation) sans toucher **au fond** : pas de reformulation, pas de résumé, pas de traduction. Le style,
le ton et le vocabulaire de l'auteur restent les siens.

Site en ligne : https://correctai-preview.netlify.app

## Ce que fait le site

- **Correction** : le texte (3 000 caractères max., la norme d'un post LinkedIn) est envoyé à un agent OpenRouter qui
  renvoie uniquement le texte corrigé et sa langue détectée. Les sauts de ligne, emojis, @mentions, #hashtags et URL
  sont conservés.
- **Diff et score** : les deux versions sont comparées mot à mot ; le score est le pourcentage de similarité entre le
  texte d'origine et le texte corrigé.
- **Verdict AI Act (art. 50)** : chaque modification est classée en _forme_ (faute de frappe, accent, casse,
  ponctuation) ou _fond_ (mot ajouté, supprimé ou remplacé par un autre). Corrections de forme uniquement → le texte
  reste celui de l'auteur, **prêt à publier** (exception « édition d'assistance ») ; au moindre changement de fond →
  une **mention « généré par IA »** est conseillée.
- **Exemples** pré-corrigés affichés sans appel IA, quota quotidien par utilisateur, six langues (français à la
  racine, puis `en`, `es`, `de`, `it`, `pt`).

## Règles du verdict

Ce que dit la loi, et ce que CorrectAI en a déduit. Code : [`lib/correct/verdict.ts`](lib/correct/verdict.ts), couleurs :
[`constants/corrector.ts`](constants/corrector.ts) (`LEVEL_TONES`). L'app mobile reprend ces mêmes règles.

**La base légale.** L'article 50 du Règlement (UE) 2024/1689 (AI Act) impose de signaler un texte généré ou manipulé par
IA. Il exclut l'IA qui fait de **l'assistance à l'édition standard** sans modifier substantiellement le texte (voir
aussi le considérant 133). La loi pose un critère **qualitatif** (la forme ou le fond) et **aucun pourcentage**.

**Ce que CorrectAI en déduit.**

1. Chaque modification est classée _forme_ (accent, casse, faute de frappe proche du mot d'origine, ponctuation, « ne »
   de négation rétabli) ou _fond_ (mot ajouté, supprimé ou remplacé par un autre mot).
2. Une seule modification de fond suffit : **mention « IA » conseillée** (couleur orange).
3. Que des corrections de forme : le texte reste celui de l'auteur, **prêt à poster** (couleur verte), quel que soit
   le pourcentage.

**Le score** est un repère, pas un verdict : `100 - modifications / mots x 100`. Une modification compte pour un,
qu'il s'agisse d'un accent ou d'un mot. Sur un texte court, un seul accent fait vite baisser le score (4 mots, 1
accent : 75 %), d'où une couleur qui ne dépend pas du score.

| Niveau                 | Quand                                                 | Couleur | Badge                   |
| ---------------------- | ----------------------------------------------------- | ------- | ----------------------- |
| Parfait !              | aucune modification                                   | vert    | Prêt à poster           |
| Très bon !             | 1 ou 2 corrections de forme                           | vert    | Prêt à poster           |
| Bonnes corrections     | 3 corrections de forme ou plus, score de 80 % ou plus | vert    | Prêt à poster           |
| Nombreuses corrections | 3 corrections de forme ou plus, score sous 80 %       | vert    | Prêt à poster, à relire |
| Reformulation détectée | au moins une modification de fond                     | orange  | Tag « IA » requis       |

Les chiffres (80 %, 3 corrections) sont des **choix de CorrectAI** pour le confort de lecture (`REVIEW_THRESHOLD`,
`REVIEW_MIN_FIXES`) : le conseil de relecture n'a aucune portée juridique. Le classement forme / fond est une
interprétation de l'exception « assistance à l'édition », pas un avis juridique.

## Stack

Next.js 16 (App Router, Turbopack) · React 19 · TypeScript · Material UI 9 derrière une API neutre · `next-intl` 4 ·
OpenRouter via le Vercel AI SDK · Vitest, Playwright, Storybook 10 · Netlify.

**Version : CorrectAI 1.4.2, moteur issu du boilerplate [Axons](https://github.com/YoannB/axons)
[v0.20.0](https://github.com/YoannB/axons/tree/v0.20.0).**

`AGENTS.md` et `docs/` décrivent le moteur (en anglais) pour les agents de code.

## Démarrage rapide

Prérequis : Node.js 24+ et npm.

```bash
git clone https://github.com/YoannB/correctai.git
cd correctai
npm ci
cp .env.example .env.local
npm run dev
```

(Sous PowerShell : `Copy-Item .env.example .env.local`.)

Puis ouvrir http://localhost:3000. Sans `OPENROUTER_API_KEY`, la couche IA est coupée (bouton de correction désactivé,
compteur et mentions masqués, `/api/run` répond 503) ; les exemples pré-corrigés restent consultables.

## Variables d'environnement

Référence complète et commentée : [`.env.example`](.env.example). Les principales :

| Variable                     | Rôle                                                                                                             |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `OPENROUTER_API_KEY`         | Clé OpenRouter, serveur uniquement. Vide = IA désactivée. Lue aussi au build (sur Netlify : Builds + Functions). |
| `OPENROUTER_MODEL`           | Identifiant du modèle OpenRouter (défaut `openrouter/free`) ; à vérifier dans le catalogue au déploiement.       |
| `AI_QUOTA_SECRET`            | Secret HMAC des IP pour le quota serveur (≥ 32 caractères, **obligatoire en production**).                       |
| `AI_GLOBAL_DAILY_CAP`        | Plafond global d'appels IA par jour, toutes IP confondues (défaut 1000).                                         |
| `AI_RATE_PER_MIN`            | Rafale : appels max. par minute et par IP (défaut 2).                                                            |
| `NEXT_PUBLIC_SITE_URL`       | URL publique du site (canonical, hreflang, sitemap).                                                             |
| `NEXT_PUBLIC_DEFAULT_LOCALE` | `fr` : le français est servi à la racine.                                                                        |
| `NEXT_PUBLIC_LOCALES`        | Sous-ensemble des langues servies (vide = les six).                                                              |
| `NEXT_PUBLIC_AI_DAILY_LIMIT` | Corrections par jour et par utilisateur (côté client et côté serveur) ; 0 ou vide = fonction masquée.            |
| `NEXT_PUBLIC_AI_QUOTA_TZ`    | Fuseau IANA qui découpe la « journée » du quota (ex. `Europe/Paris`) ; vide = UTC.                               |
| `NEXT_PUBLIC_ADS_ENABLED`    | `false` tant que de vraies balises publicitaires ne sont pas branchées.                                          |
| `NEXT_PUBLIC_GTM_ID`         | Google Tag Manager (vide = non chargé). Le bandeau cookies n'existe que si GTM ou les pubs sont actifs.          |
| `LEGAL_*`                    | Informations éditeur des mentions légales (serveur uniquement) ; jamais de vraies valeurs dans le dépôt.         |
| `LEGAL_EDITOR_ADDRESS_KIND`  | `street` (défaut) ou `city` si `LEGAL_EDITOR_ADDRESS` n'est qu'une ville (« situé à Nantes, France »).           |

Le nom du site (`SITE_NAME`) et l'URL du dépôt sont déclarés une seule fois dans
[`constants/site.ts`](constants/site.ts).

## Où vit le code propre à CorrectAI

| Emplacement                                                                            | Contenu                                                                          |
| -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| [`components/home/Home.tsx`](components/home/Home.tsx)                                 | Corps de la page d'accueil : l'outil et ses blocs SEO.                           |
| `components/home/Corrector.tsx`, `CorrectorScore.tsx`                                  | Éditeurs, exemples, diff, score et verdict.                                      |
| `components/home/ToolHero.tsx`, `ToolFeatures.tsx`, `SeoContent.tsx`                   | Accroche, points forts, contenu SEO (dont la section AI Act).                    |
| [`lib/correct/verdict.ts`](lib/correct/verdict.ts)                                     | Classement forme/fond des modifications (dont le « ne » de négation) et verdict. |
| [`constants/corrector.ts`](constants/corrector.ts)                                     | Limite de caractères, exemples, exemple par défaut, id de l'agent.               |
| [`capabilities/agents/correct.md`](capabilities/agents/correct.md)                     | Prompt et réglages de l'agent de correction.                                     |
| `messages/*.json` (`corrector`, `toolHero`, `seoContent`, `toolFeatures`, `meta.home`) | Textes de l'outil dans les six langues.                                          |

Identité du site : [`constants/site.ts`](constants/site.ts) (nom, titres, options d'en-tête, ressources SEO),
[`components/ui/Logo.tsx`](components/ui/Logo.tsx), [`app/icon.svg`](app/icon.svg),
[`styles/tokens.css`](styles/tokens.css) et `messages/*.json`.

## Contrôle qualité

À lancer avant toute PR (c'est aussi ce que la CI exécute sur les PR vers `main`) :

```bash
npm run typecheck && npm run lint && npm run format:check && npm run test && npm run build && npm run test:e2e && npm run storybook:build
```

Plus `npm audit`. Le formatage est géré par Prettier (`npm run format`).

## Déploiement

Le site Netlify est lié à `main` : chaque merge déclenche un déploiement automatique (adaptateur Next.js de Netlify, Node
24). Les variables d'environnement se règlent dans Netlify > Site configuration > Environment variables.
`main` est protégée : passer par une branche et une PR.

## Mettre à jour le moteur

Le moteur vient du dépôt `upstream`, dont les tags sont rangés localement sous `axons/` pour ne pas se mélanger à ceux
de CorrectAI. Configuration, une seule fois par clone :

```bash
git remote add upstream https://github.com/YoannB/axons.git
git config remote.upstream.tagOpt --no-tags
git config --add remote.upstream.fetch "+refs/tags/*:refs/tags/axons/*"
```

Mise à jour, sur une branche dédiée, en suivant les notes de la release :

```bash
git fetch upstream
git merge --no-ff -m "Merge upstream vX.Y.Z" axons/vX.Y.Z
```

En cas de conflit : garder la version CorrectAI de l'identité et du contenu (les fichiers listés plus haut, la `version`
de `package.json` / `package-lock.json`), prendre le moteur de la release, puis reporter à la main les nouvelles clés de
messages et constantes. Mettre à jour la ligne « Version » en tête de ce README, relancer le contrôle qualité complet et
ouvrir une PR.

## Versions et tags

Les tags de CorrectAI suivent leur propre numérotation (`v1.0.0`…) et sont annotés avec la version du moteur. Une
version se publie après le merge de sa PR, tag par tag : `git push origin vX.Y.Z`. Ne jamais lancer `git push --tags`,
qui publierait aussi les tags `axons/*` locaux.

## Licence

Copyright (C) 2026 Yoann Barbier. Logiciel libre sous licence **GNU AGPL v3.0 only** (`AGPL-3.0-only`) : voir
[`LICENSE`](LICENSE). Toute version modifiée exploitée comme service en ligne doit publier son code source sous la même
licence.
