# Astra AI

A responsive dark-mode Gemini chat app built with React, TypeScript, Vite, and Tailwind CSS. It supports browser-local conversation history, Google Search grounding, multimodal attachments, PDF export, and selected-text follow-ups.

## Run locally

1. Install Node.js 20 or later.
2. Install dependencies: `npm install`
3. Start the development server: `npm run dev`
4. Open the URL printed by Vite, then select **Settings** and add a Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey).

The API key is stored in this browser's local storage. Calls go directly from the browser to the Gemini API; do not use this client-only setup to distribute a shared secret.

## Build and deploy

- `npm run build` creates the static production site in `dist/`.
- Deploy `dist/` to Vercel, or publish it as a static GitHub Pages site. The relative Vite base path supports project subpaths.

## Project layout

```text
src/
  App.tsx          Chat interface, thread controls, uploads, previews, and modals
  main.tsx         React entry point
  styles.css       Tailwind layers and responsive dark UI
  lib/
    gemini.ts      Gemini streaming, multimodal payloads, and grounding sources
    storage.ts     Local API key, model, and thread persistence
    types.ts       Shared chat, attachment, source, and thread types
```

The model selector includes the requested Gemini model IDs and allows a custom model ID. Available models depend on the Gemini API project and API version.
