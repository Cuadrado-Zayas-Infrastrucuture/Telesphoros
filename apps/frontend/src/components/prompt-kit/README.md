# Prompt Kit adaptations

Source: https://github.com/ibelick/prompt-kit/tree/5a9496635cc0e1bf7679fe2a9e35d9b36b99c08a
MIT © 2025 Julien Thibeaut. License retained beside these components.

Spec 053 slice C1b brings back, from this repository's own history (removed with the chat by spec 052 RC1b and #525), only the pieces the
AI assistance page uses: `PromptInput` and its context, `PromptInputTextarea`, `PromptSuggestion` and `MessageContent`. They use Telesphoros
tokens and the existing `Textarea` and `Button`; no tooltip, avatar, markdown or autosize dependency, and no transport of any kind.

`PromptInput` now requires its accessible name and always refuses empty text: the chat's file-only submission (`allowEmpty`, specs/021) has
no use on this page.
