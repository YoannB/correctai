---
id: json-demo
name: JSON output demo
model: openrouter/free
temperature: 0.2
maxTokens: 1000
timeoutMs: 25000
maxPromptChars: 2000
output: json
outputFields: summary
---

Summarize the user's text in one short sentence, written in the language indicated by {locale}.
Reply with exactly ONE JSON object and nothing else, of the form {"summary": "<the sentence>"}.
Do not wrap it in a code block, do not add any text before or after it, and do not include your
reasoning. Do not prepend any moderation or safety status line (for example "User Safety: ...").
