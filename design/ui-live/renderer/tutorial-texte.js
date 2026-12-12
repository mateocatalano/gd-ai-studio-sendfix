// app/renderer/tutorial-texte.js – Alle Texte für den Einrichtungs-Assistenten und die Tutorial-Tour.
// Englisch für Nutzer, später übersetzbar. Keine Laufzeit-Logik, nur Daten.

export const SETUP_ASSISTANT = {
  step1: {
    title: "Welcome to GD AI Studio",
    body: "This app helps you decorate Geometry Dash levels with AI. Load a level, describe the style, and watch the preview render live."
  },
  step2: {
    title: "Connect an AI",
    body: "Choose one way to connect an AI. You only need one. Recommended: a model that can see images (marked “Vision” in the model list) – then the studio checks its own work with real pictures. The free NVIDIA option with the image model Nemotron 3.5 Super VL is a good start. For creating new styles, a strong Vision model such as Claude works best. Google AI Studio (Gemini) is also available with your own API key.",
    providers: [
      {
        id: "nvidia",
        name: "NVIDIA NIM (Free)",
        description: "Free API key from NVIDIA. Recommended: pick the image model “Nemotron 3.5 Super VL” (marked Vision).",
        steps: [
          "Click “Get API key” to open build.nvidia.com in your browser.",
          "Sign in or create a free NVIDIA account.",
          "Create an API key and copy it.",
          "Paste the key here and click “Save”.",
          "Click “Test connection” to verify it works."
        ]
      },
      {
        id: "opencode",
        name: "OpenCode (Local)",
        description: "Runs a local OpenCode server. No API key needed for built-in models.",
        steps: [
          "Nothing to install – OpenCode comes with GD AI Studio.",
          "Click “Start OpenCode” or leave the address blank in Settings to auto-start.",
          "Wait for “OpenCode connected” to appear.",
          "Select a model from the dropdown in the chat header.",
          "Click “Test connection” to verify it works."
        ]
      },
      {
        id: "chatgpt",
        name: "ChatGPT Subscription",
        description: "Use your ChatGPT Plus or Pro subscription via OpenCode OAuth.",
        steps: [
          "Click “Sign in with ChatGPT”.",
          "A browser window opens – sign in with your OpenAI account.",
          "Authorize OpenCode to access your subscription.",
          "Return to the app – the status updates to “connected”.",
          "Click “Test connection” to verify it works."
        ]
      },
      {
        id: "claude",
        name: "Claude Subscription",
        description: "Use your Claude Pro or Max subscription via Claude Code.",
        steps: [
          "Install Claude Code (npm i -g @anthropic-ai/claude-code).",
          "Run “claude auth login” in a terminal and sign in.",
          "Click “Sign in with Claude” in this dialog.",
          "The status updates to “signed in” with your plan.",
          "Click “Test connection” to verify it works."
        ]
      },
      {
        id: "local",
        comingSoon: true,
        name: "Personal Local AI (coming soon)",
        description: "A model tuned for GD AI Studio that runs on your own PC – no account, no cloud. Coming in a later update.",
        steps: [
          "Click “Install & set up” in the connection dialog.",
          "The studio checks your graphics card and suggests a model that can see images.",
          "It installs Ollama if needed and downloads the model (about 6 GB).",
          "A short self-test checks that the model answers and recognises a picture.",
          "Pick the new model (marked Vision) in the model list."
        ]
      }
    ]
  },
  step3: {
    title: "You're Ready",
    body: "Your AI is connected. Start the interactive tutorial to learn the workflow, or skip and explore on your own.",
    startTutorial: "Start tutorial",
    skip: "Skip"
  }
};

export const TUTORIAL_CHAPTERS = [
  {
    id: "chapter1",
    title: "Get Your Level Out of Geometry Dash",
    target: "#btn-insert-level",
    body: "Export your level from Geometry Dash (Pause → Save Level → Export) as a .gdlvl or .gmd file. Then click “Add files” or drag the file into the app. A live connection to the GD Editor is coming in a later update – for now, use the file export.",
    hasSpotlight: true
  },
  {
    id: "chapter2",
    title: "Add the Level",
    target: "#welcome .sugg[data-text=\"Add and decorate a level\"]",
    body: "After exporting, drop the file onto the welcome area or click “Add files”. The level loads, a first preview renders at 0 s, and the analysis runs in the background. You can also add reference images, songs, or videos.",
    hasSpotlight: true
  },
  {
    id: "chapter3",
    title: "Describe the Decoration",
    target: "#input",
    body: "Type what you want: style, theme, colors, specific objects. Examples: “GRIEF style, dark red and black, spikes and chains”, “Underwater with coral and bubbles”, “Neon cyberpunk, glowing lines”. The AI knows all Geometry Dash objects and decoration recipes.",
    hasSpotlight: true
  },
  {
    id: "chapter4",
    title: "Preview",
    target: "#time-slider",
    body: "The preview renders at the selected time. Drag the time slider to scrub through the level. Click ⏯ (Space) to play/pause — frames stream at up to 8 fps in real time. Use −5s/−1s/+1s/+5s buttons for precise seeking. Drag the image to pan, scroll to zoom around the mouse pointer, double-click to reset to the game camera. Press ←/→ for ±1 s, Shift+←/→ for ±5 s, Home/End for start/end. Previews are cached temporarily — click “Save frame” to keep the current image in the session files (Output folder). A loading spinner appears only if a frame takes longer than 300 ms.",
    hasSpotlight: true
  },
  {
    id: "chapter5",
    title: "Refine",
    target: "#input",
    body: "Not quite right? Just reply in chat: “Make the spikes denser”, “Use color channel 3 for the glow”, “Follow the beat at 0:45”. The AI revises the decoration and re-renders. You can also show examples by attaching reference images.",
    hasSpotlight: true
  },
  {
    id: "chapter6",
    title: "Styles, Palettes and Memory",
    target: "#btn-styles",
    body: "Click the palette button to open Templates (ready-made styles) and Your Styles (saved ones). Click a style to fill the input — edit before sending. Choose “+ New style” to create your own: the AI builds blocks, background, then atmosphere. When happy, save it to Your Styles. For new styles, pick a strong Vision model (e.g. Claude) so the AI can check its own preview images. The AI also remembers your corrections across sessions (Settings → memory).",
    hasSpotlight: true
  },
  {
    id: "chapter7",
    title: "Files and Export",
    target: "#files-list",
    body: "Every session keeps a file list: Input (your level, images, audio), Output (decorated levels, renders), Images, History. Click the download icon (⬇) to save any file. Drag from the list to the desktop or your Geometry Dash levels folder.",
    hasSpotlight: true
  },
  {
    id: "chapter8",
    title: "Back Into the Game",
    target: null,
    body: "Save the decorated level from the Output folder and import it in Geometry Dash (Pause → Load Level → Import). ⚠ Always use a copy of your original level – never overwrite the only version. The decorated level adds objects in a new group so you can remove them if needed.",
    hasSpotlight: false
  },
  {
    id: "chapter9",
    title: "Help Is Always Here",
    target: "#btn-help",
    body: "Click the ? button in the header anytime to replay the tutorial, jump to a specific chapter, or re-run the setup assistant. You can also find these under Help in the app menu.",
    hasSpotlight: true
  }
];

export const HELP_MENU = {
  replayTutorial: "Replay tutorial",
  chapters: "Chapters…",
  setupAssistant: "Setup assistant"
};

export const KEYBOARD_HINTS = {
  next: "→ or Space: Next",
  prev: "←: Previous",
  exit: "Esc: Exit tutorial"
};