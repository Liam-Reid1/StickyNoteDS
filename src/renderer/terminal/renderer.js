import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import './terminalstyle.css';
import '@xterm/xterm/css/xterm.css';
import 'font-awesome/css/font-awesome.min.css';

let isPairingOpen = false;
let resolveFirstLaunchPairing = null;
let suggestedPairingCode = "";

const container = document.getElementById("app-container");
const openBtn = document.getElementById("openBtn");
const closeBtn = document.getElementById("closeBtn");
const minimizeBtn = document.getElementById("minimizeBtn");

const commandTerminal = document.getElementById("commandTerminal");
const colourTerminal = document.getElementById("colourTerminal");
const textTerminal = document.getElementById("textTerminal");

const radioButtons = document.querySelectorAll('input[name="choice"]');
const typeContainer = document.getElementById("typeContainer");

const isLanMode = Boolean(window.lanPairing?.isLan);

const availableCommands = [
  "create",
  "show",
  "hide",
  "clear",
  "wipe",
  "delete",
  "center",
  "scatter",
  "recolour",
  ...(isLanMode ? ["pair", "pair reset"] : []),
  "help",
  "help note",
  "help colour"
];
const availableColours = [
  "red",
  "coral",
  "orange",
  "peach",
  "yellow",
  "lime",
  "green",
  "mint",
  "cyan",
  "blue",
  "lavender",
  "purple",
  "pink",
  "white",
  "grey",
  "christmas",
  "snow",
  "gingerbread",
  "neo",
  "velvet",
  "synthwave",
  "matcha",
  "blueprint"
];

const translucentWhite = "\x1b[38;2;128;128;128m";
const resetColor = "\x1b[0m";

container.addEventListener("mouseenter", () => {
  window.electronAPI.disableClickThrough();
});

container.addEventListener("mouseleave", () => {
  if (isPairingOpen) return;
  if (!container.classList.contains("expanded")) {
    window.electronAPI.enableClickThrough();
  }
});

container.addEventListener("click", (event) => {
  if (window.getSelection()?.toString()) return;

  const terminals = [
    { term: commandTerm, container: commandTerminal },
    { term: colourTerm, container: colourTerminal },
    { term: textTerm, container: textTerminal },
  ];

  const visibleTerminals = terminals.filter(
    (item, index) => index === 0 || item.container.classList.contains("visible"),
  );

  if (visibleTerminals.some(({ container: termEl }) => termEl.contains(event.target))) {
    return;
  }

  visibleTerminals.at(-1).term.focus();
});

openBtn.addEventListener("click", () => {
  window.electronAPI.disableClickThrough();
  container.classList.add("expanded");
  setTimeout(() => {
    document.getElementById("terminalContainer").style.display = "block";
    setTimeout(() => {
      commandTerm.focus();
    }, 50);
  }, 300);
});

minimizeBtn.addEventListener("click", () => {
  if (isPairingOpen) return;
  container.classList.remove("expanded");
  document.getElementById("terminalContainer").style.display = "none";
});

closeBtn.addEventListener("click", () => {
  window.electronAPI.onCloseTerminal();
});

const defaultCommand = { command: "", type: "1", colour: "yellow", text: "New note", pairCode: "" };
let fullCommand = { ...defaultCommand };

function createTerminal(containerElement, config = {}) {
  const {
    prompt = "> ",
    maxLength = 16,
    getMaxLength = () => maxLength,
    allowChar = (ch) => ch >= String.fromCharCode(32) && ch <= String.fromCharCode(126),
    suggestions = [],
    onInput = () => {},
    onEnter = () => {},
    onUp = () => {},
    onDown = () => {},
  } = config;

  const defaultOptions = { cursorBlink: true, rows: 10, theme: { background: "#1e1e1e" } };
  const term = new Terminal(defaultOptions);
  const fitAddon = new FitAddon();

  term.open(containerElement);
  term.loadAddon(fitAddon);
  fitAddon.fit();

  window.addEventListener("resize", () => {
    fitAddon.fit();
  });

  let buffer = "";
  let cursor = 0;
  let currentPreviewLength = 0;

  term.write(prompt);

  function clearPreview() {
    if (currentPreviewLength > 0) {
      term.write(" ".repeat(currentPreviewLength) + "\b".repeat(currentPreviewLength));
      currentPreviewLength = 0;
    }
  }

  function suggest() {
    if (buffer.length === 0 || suggestions.length === 0) return;
    const match = suggestions.find((item) => item.startsWith(buffer));
    if (match && match !== buffer) {
      const remainder = match.slice(buffer.length);
      currentPreviewLength = remainder.length;
      term.write(`${translucentWhite}${remainder}${resetColor}`);
      term.write("\b".repeat(currentPreviewLength));
    }
  }

  function complete() {
    if (buffer.length === 0 || suggestions.length === 0) return;
    const match = suggestions.find((item) => item.startsWith(buffer));
    if (match && match !== buffer) {
      clearPreview();
      const remainder = match.slice(buffer.length);
      buffer = match;
      cursor = buffer.length;
      term.write(remainder);
      onInput(buffer);
    }
  }

  let currentPrompt = prompt;

  function setPrompt(nextPrompt) {
    if (currentPrompt === nextPrompt) return;
    currentPrompt = nextPrompt;
    setBuffer(buffer);
  }

  function setBuffer(val) {
    clearPreview();
    buffer = [...String(val ?? "")]
      .filter((ch) => allowChar(ch))
      .join("")
      .slice(0, getMaxLength());
    cursor = buffer.length;
    term.clear();
    term.write("\r\x1b[K" + currentPrompt + buffer);
    onInput(buffer);
  }

  function reset() {
    clearPreview();
    buffer = "";
    cursor = 0;
    currentPrompt = prompt;
    term.clear();
    term.write("\r\x1b[K" + currentPrompt);
  }

  term.onData((e) => {
    switch (e) {
      case "\r": // Enter key
        clearPreview();
        onInput(buffer);
        onEnter();
        break;

      case "\u007F": // Backspace
        if (cursor > 0) {
          clearPreview();
          buffer = buffer.slice(0, cursor - 1) + buffer.slice(cursor);
          cursor--;
          const tail = buffer.slice(cursor);
          term.write("\b" + tail + " " + "\x1b[D".repeat(tail.length + 1));
          suggest();
          onInput(buffer);
        }
        break;

      case "\t": // Tab
        complete();
        onDown();
        break;

      case "\x1b[A": // Up Arrow
        onUp();
        break;

      case "\x1b[B": // Down Arrow
        onDown();
        break;

      case "\x1b[C": // Right Arrow
        if (cursor < buffer.length) {
          cursor++;
          term.write("\x1b[C");
        }
        break;

      case "\x1b[D": // Left Arrow
        if (cursor > 0) {
          cursor--;
          term.write("\x1b[D");
        }
        break;

      case "\x1b": // Esc
        if (isPairingOpen) break;
        container.classList.remove("expanded");
        document.getElementById("terminalContainer").style.display = "none";
        break;

      default: { // Printable characters
        let inserted = false;
        const limit = getMaxLength();
        for (const ch of e) {
          if (allowChar(ch)) {
            if (buffer.length >= limit) break;
            if (!inserted) {
              clearPreview();
              inserted = true;
            }
            buffer = buffer.slice(0, cursor) + ch + buffer.slice(cursor);
            const tail = buffer.slice(cursor + 1);
            term.write(ch + tail + "\x1b[D".repeat(tail.length));
            cursor++;
          }
        }
        if (inserted) {
          suggest();
          onInput(buffer);
        }
        break;
      }
    }
  });

  return { term, fitAddon, getBuffer: () => buffer, setBuffer, setPrompt, reset };
}

function moveFocus(currentTerm, direction) {
  const terminals = [
    { term: commandTerm, container: commandTerminal },
    { term: colourTerm, container: colourTerminal },
    { term: textTerm, container: textTerminal },
  ];

  const visibleTerminals = terminals.filter(
    (item, index) => index === 0 || item.container.classList.contains("visible"),
  );

  const currentIndex = visibleTerminals.findIndex((item) => item.term === currentTerm);
  if (currentIndex === -1) return;

  const nextIndex = currentIndex + direction;
  if (nextIndex >= 0 && nextIndex < visibleTerminals.length) {
    visibleTerminals[nextIndex].term.focus();
  }
}

async function handlePairSubmit() {
  const candidate = textTerminalInstance.getBuffer().trim() || suggestedPairingCode;
  if (!window.lanPairing || !candidate) return false;

  const res = await window.lanPairing.submit(candidate);
  if (!res.ok) {
    textTerm.write(`\r\n\x1b[31m${res.error}\x1b[0m\r\npin? `);
    textTerminalInstance.setPrompt("pin? ");
    textTerminalInstance.setBuffer("");
    return false;
  }


  isPairingOpen = false;
  suggestedPairingCode = "";
  const done = resolveFirstLaunchPairing;
  resolveFirstLaunchPairing = null;
  done?.();
  return true;
}

async function handleGlobalEnter() {
  const cmd = fullCommand.command.trim();

  if (cmd === "pair" && (isPairingOpen || textTerminalInstance.getBuffer().trim())) {
    const ok = await handlePairSubmit();
    if (!ok) return;
  } else {
    switch (cmd) {
      case "help":
        fullCommand.text = "add help text here";
        break;
      case "help colour":
        fullCommand.text = listColours();
        fullCommand.colour = availableColours[Math.floor(Math.random() * availableColours.length)];
        break;
      case "help note":
        fullCommand.text = printHelpNote();
        fullCommand.colour = availableColours[Math.floor(Math.random() * availableColours.length)];
        break;
      case "pair":
        fullCommand.type = "1";
        fullCommand.colour = availableColours[Math.floor(Math.random() * 13)];;
        break;
    }
    fullCommand.text = fullCommand.type != 1 ? null : fullCommand.text;
    window.electronAPI.sendTerminalCommand({ ...fullCommand });
  }

  commandTerminalInstance.reset();
  colourTerminalInstance.reset();
  textTerminalInstance.reset();

  fullCommand = { ...defaultCommand };
  if (radioButtons.length > 0) {
    radioButtons[0].checked = true;
  }

  checkCommand("");
  commandTerminalInstance.term.focus();
}

const commandTerminalInstance = createTerminal(commandTerminal, {
  prompt: "> ",
  maxLength: 16,
  suggestions: availableCommands,
  onInput: (val) => {
    fullCommand.command = val;
    checkCommand(val);
  },
  onEnter: handleGlobalEnter,
  onUp: () => moveFocus(commandTerm, -1),
  onDown: () => moveFocus(commandTerm, 1),
});
const { term: commandTerm, getBuffer: getCommandBuffer } = commandTerminalInstance;

const colourTerminalInstance = createTerminal(colourTerminal, {
  prompt: "colour? ",
  maxLength: 11,
  suggestions: availableColours,
  onInput: (val) => {
    fullCommand.colour = availableColours.includes(val) ? val : null;
  },
  onEnter: handleGlobalEnter,
  onUp: () => moveFocus(colourTerm, -1),
  onDown: () => moveFocus(colourTerm, 1),
});

const textTerminalInstance = createTerminal(textTerminal, {
  prompt: "text? ",
  maxLength: 113,
  getMaxLength: () => (fullCommand.command.trim() === "pair" ? 6 : 113),
  allowChar: (ch) =>
    fullCommand.command.trim() === "pair"
      ? ch >= "0" && ch <= "9"
      : ch >= String.fromCharCode(32) && ch <= String.fromCharCode(126),
  onInput: (val) => {
    fullCommand.text = val || "New note";
  },
  onEnter: handleGlobalEnter,
  onUp: () => moveFocus(textTerm, -1),
  onDown: () => moveFocus(textTerm, 1),
});

const { term: colourTerm, fitAddon: colourFitAddon } = colourTerminalInstance;

const { term: textTerm, fitAddon: textFitAddon } = textTerminalInstance;

let lastCommand = "";

function checkCommand(currentCommand = getCommandBuffer()) {
  const trimmed = currentCommand.trim();
  const switchedPairMode =
    (trimmed === "pair") !== (lastCommand === "pair");
  lastCommand = trimmed;

  if (switchedPairMode) {
    textTerminalInstance.reset();
    fullCommand.text = defaultCommand.text;
  }

  typeContainer.classList.remove("visible");
  colourTerminal.classList.remove("visible");
  textTerminal.classList.remove("visible");

  if (trimmed === "create") {
    typeContainer.classList.add("visible");
    colourTerminal.classList.add("visible");
    colourFitAddon.fit();

    if (fullCommand.type === "1") {
      textTerminalInstance.setPrompt("text? ");
      textTerminalInstance.setBuffer(textTerminalInstance.getBuffer());
      textTerminal.classList.add("visible");
      textFitAddon.fit();
    }
  } else if (trimmed === "delete" || trimmed === "recolour") {
    colourTerminal.classList.add("visible");
    colourFitAddon.fit();
  } else if (trimmed === "pair" && isLanMode) {
    textTerminalInstance.setPrompt("pin? ");
    textTerminalInstance.setBuffer(textTerminalInstance.getBuffer());
    textTerminal.classList.add("visible");
    textFitAddon.fit();
  }
}

window.lanPairing?.onPrompt(({ suggestedCode }) => {
  return new Promise((resolve) => {
    isPairingOpen = true;
    suggestedPairingCode = suggestedCode;
    resolveFirstLaunchPairing = resolve;

    window.electronAPI.disableClickThrough();
    container.classList.add("expanded");
    document.getElementById("terminalContainer").style.display = "block";

    setTimeout(() => {
      commandTerminalInstance.setBuffer("pair");
      textTerminalInstance.setPrompt("pin? ");
      textTerminalInstance.setBuffer(suggestedCode);
      textFitAddon.fit();
      textTerm.focus();
    }, 320);
  });
});

radioButtons.forEach((radio) => {
  radio.addEventListener("click", (event) => {
    fullCommand.type = event.target.value;
    colourTerm.focus();
    checkCommand();
  });
});

function listColours() {
  return("Available colours:\n" + availableColours.join(", "));
}

function printHelpNote() {
  return(`
Sticky Notes Help

You can create three types of notes: Text, Draw, and Image. Drag any note to move it around the screen.

Buttons & Controls

+: Creates a new note of the same type as the current note.

Gear: Opens the options overlay. Press the gear icon again to close it.

Eraser: Clears the drawing or image from the note.

X: Deletes the note.

Inside the Gear Overlay...

Paint brush: Repaints the current note with a different colour.

Other note types: Click an option to create a Text, Draw, or Image note. Double-click an option to create that note with a different colour.`)
}