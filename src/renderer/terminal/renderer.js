import './terminalstyle.css';
import '@xterm/xterm/css/xterm.css';
import 'font-awesome/css/font-awesome.min.css';

import {
  isLanMode,
  availableCommands,
  availableColours,
  defaultCommand,
  handleHelp,
} from './config.js';
import { createTerminal } from './terminalFactory.js';
import { getIsPairingOpen, handlePairSubmit, initPairingListener } from './pairing.js';

const container = document.getElementById("app-container");
const terminalContainer = document.getElementById("terminalContainer");
const openBtn = document.getElementById("openBtn");
const closeBtn = document.getElementById("closeBtn");
const minimizeBtn = document.getElementById("minimizeBtn");
const commandTerminalEl = document.getElementById("commandTerminal");
const colourTerminalEl = document.getElementById("colourTerminal");
const textTerminalEl = document.getElementById("textTerminal");
const typeContainer = document.getElementById("typeContainer");
const radioButtons = document.querySelectorAll('input[name="choice"]');

let fullCommand = { ...defaultCommand };
let lastCommand = "";

export function minimizeWindow() {
  if (getIsPairingOpen()) return;
  container.classList.remove("expanded");
  terminalContainer.style.display = "none";
}

function getVisibleTerminals() {
  const terminals = [
    { term: commandTerm, container: commandTerminalEl },
    { term: colourTerm, container: colourTerminalEl },
    { term: textTerm, container: textTerminalEl },
  ];
  return terminals.filter(
    (item, index) => index === 0 || item.container.classList.contains("visible")
  );
}

function moveFocus(currentTerm, direction) {
  const visible = getVisibleTerminals();
  const currentIndex = visible.findIndex((item) => item.term === currentTerm);
  if (currentIndex === -1) return;

  const nextIndex = currentIndex + direction;
  if (nextIndex >= 0 && nextIndex < visible.length) {
    visible[nextIndex].term.focus();
  }
}

function checkCommand(currentCommand = getCommandBuffer()) {
  const trimmed = currentCommand.trim().toLowerCase();
  const switchedPairMode = (trimmed === "pair") !== (lastCommand === "pair");
  lastCommand = trimmed;

  if (switchedPairMode) {
    textTerminalInstance.reset();
    fullCommand.text = defaultCommand.text;
  }
  activeTextSuggestions.length = 0;

  typeContainer.classList.remove("visible");
  colourTerminalEl.classList.remove("visible");
  textTerminalEl.classList.remove("visible");

  if (trimmed === "create") {
    typeContainer.classList.add("visible");
    colourTerminalEl.classList.add("visible");
    colourFitAddon.fit();

    if (fullCommand.type === "1") {
      textTerminalInstance.setPrompt("text? ");
      textTerminalInstance.setBuffer(textTerminalInstance.getBuffer());
      textTerminalEl.classList.add("visible");
      textFitAddon.fit();
    }
  } else if (trimmed === "delete" || trimmed === "recolour") {
    colourTerminalEl.classList.add("visible");
    colourFitAddon.fit();
  } else if (trimmed === "pair" && isLanMode) {
    textTerminalInstance.setPrompt("pin? ");
    textTerminalInstance.setBuffer(textTerminalInstance.getBuffer());
    textTerminalEl.classList.add("visible");
    textFitAddon.fit();
  } else if (trimmed === "help") {
    textTerminalInstance.setPrompt("with? ");
    activeTextSuggestions.push(...availableCommands.map((c) => c.command), "note", "colour", "command");
    textTerminalInstance.setBuffer(textTerminalInstance.getBuffer());
    textTerminalEl.classList.add("visible");
    textFitAddon.fit();
  }
}

async function handleGlobalEnter() {
  const cmd = fullCommand.command.trim();

  if (cmd === "pair" && (getIsPairingOpen() || textTerminalInstance.getBuffer().trim())) {
    const ok = await handlePairSubmit(textTerminalInstance);
    if (!ok) return;
  } else {
    switch (cmd) {
      case "help":
        fullCommand.text = handleHelp(fullCommand.text);
        fullCommand.colour = availableColours[Math.floor(Math.random() * 13)];
        break;
      case "pair":
        fullCommand.type = "1";
        fullCommand.colour = availableColours[Math.floor(Math.random() * 13)];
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
  commandTerm.focus();
}

const commandTerminalInstance = createTerminal(commandTerminalEl, {
  prompt: "> ",
  maxLength: 18,
  suggestions: availableCommands.map((c) => c.command),
  onInput: (val) => {
    fullCommand.command = val;
    checkCommand(val);
  },
  onEnter: handleGlobalEnter,
  onUp: () => moveFocus(commandTerm, -1),
  onDown: () => moveFocus(commandTerm, 1),
  onEscape: minimizeWindow,
});

const colourTerminalInstance = createTerminal(colourTerminalEl, {
  prompt: "colour? ",
  maxLength: 13,
  suggestions: availableColours,
  onInput: (val) => {
    fullCommand.colour = availableColours.includes(val.toLowerCase()) ? val.toLowerCase() : null;
  },
  onEnter: handleGlobalEnter,
  onUp: () => moveFocus(colourTerm, -1),
  onDown: () => moveFocus(colourTerm, 1),
  onEscape: minimizeWindow,
});

const activeTextSuggestions = [];

const textTerminalInstance = createTerminal(textTerminalEl, {
  prompt: "text? ",
  maxLength: 125,
  suggestions: activeTextSuggestions, // Holds a reference to this exact array
  getMaxLength: () => (fullCommand.command.trim() === "pair" ? 6 : 125),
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
  onEscape: minimizeWindow,
});

const { term: commandTerm, getBuffer: getCommandBuffer } = commandTerminalInstance;
const { term: colourTerm, fitAddon: colourFitAddon } = colourTerminalInstance;
const { term: textTerm, fitAddon: textFitAddon } = textTerminalInstance;

// Initialize LAN pairing prompt handler
initPairingListener({
  commandTerminalInstance,
  textTerminalInstance,
  onExpandUI: () => {
    window.electronAPI.disableClickThrough();
    container.classList.add("expanded");
    terminalContainer.style.display = "block";
  },
});

// UI & Window Event Listeners
radioButtons.forEach((radio) => {
  radio.addEventListener("click", (event) => {
    fullCommand.type = event.target.value;
    colourTerm.focus();
    checkCommand();
  });
});

container.addEventListener("mouseenter", () => {
  window.electronAPI.disableClickThrough();
});

container.addEventListener("mouseleave", () => {
  if (getIsPairingOpen()) return;
  if (!container.classList.contains("expanded")) {
    window.electronAPI.enableClickThrough();
  }
});

container.addEventListener("click", (event) => {
  if (window.getSelection()?.toString()) return;
  const visible = getVisibleTerminals();
  if (visible.some(({ container: termEl }) => termEl.contains(event.target))) {
    return;
  }
  visible.at(-1).term.focus();
});

openBtn.addEventListener("click", () => {
  window.electronAPI.disableClickThrough();
  container.classList.add("expanded");
  setTimeout(() => {
    terminalContainer.style.display = "block";
    setTimeout(() => {
      commandTerm.focus();
    }, 50);
  }, 300);
});

minimizeBtn.addEventListener("click", minimizeWindow);

closeBtn.addEventListener("click", () => {
  window.electronAPI.onCloseTerminal();
});
