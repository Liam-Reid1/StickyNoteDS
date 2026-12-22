import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { translucentWhite, resetColor } from './config';

export function createTerminal(containerElement, config = {}) {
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