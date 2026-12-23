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

  let buffer = "";
  let cursor = 0;
  let currentPrompt = prompt;
  let prevCursorRowOffset = 0;

  window.addEventListener("resize", () => {
    fitAddon.fit();
    render();
  });

  function getSuggestionRemainder() {
    if (buffer.length === 0 || suggestions.length === 0 || cursor !== buffer.length) {
      return "";
    }
    const match = suggestions.find((item) => item.startsWith(buffer));
    return match && match !== buffer ? match.slice(buffer.length) : "";
  }

  function render(includeSuggestion = true) {
    const cols = term.cols || 80;
    const remainder = includeSuggestion ? getSuggestionRemainder() : "";

    // Move cursor back up to the first row of the current prompt
    let seq = "";
    if (prevCursorRowOffset > 0) {
      seq += `\x1b[${prevCursorRowOffset}A`;
    }
    seq += "\r\x1b[J" + currentPrompt + buffer; // Prompt, input buffer, and suggestion
    if (remainder.length > 0) {
      seq += `${translucentWhite}${remainder}${resetColor}`;
    }

    const totalLength = currentPrompt.length + buffer.length + remainder.length;
    let endRow = Math.floor(totalLength / cols);
    let endCol = totalLength % cols;

    if (totalLength > 0 && endCol === 0) {
      seq += " \b";
    }

    // Calculate target row & column for the logical cursor
    const targetPos = currentPrompt.length + cursor;
    const targetRow = Math.floor(targetPos / cols);
    const targetCol = targetPos % cols;

    // Move cursor vertically to targetRow
    const rowDiff = endRow - targetRow;
    if (rowDiff > 0) {
      seq += `\x1b[${rowDiff}A`;
    } else if (rowDiff < 0) {
      seq += `\x1b[${-rowDiff}B`;
    }

    // Move cursor horizontally to targetCol
    seq += `\x1b[${targetCol + 1}G`;
    term.write(seq);
    prevCursorRowOffset = targetRow;
  }

  function complete() {
    const remainder = getSuggestionRemainder();
    if (remainder.length > 0) {
      buffer += remainder;
      cursor = buffer.length;
      render(false);
      onInput(buffer);
    }
  }

  function setPrompt(nextPrompt) {
    if (currentPrompt === nextPrompt) return;
    currentPrompt = nextPrompt;
    setBuffer(buffer);
  }

  function setBuffer(val) {
    buffer = [...String(val ?? "")]
      .filter((ch) => allowChar(ch))
      .join("")
      .slice(0, getMaxLength());
    cursor = buffer.length;
    render(true);
    onInput(buffer);
  }

  function reset() {
    buffer = "";
    cursor = 0;
    currentPrompt = prompt;
    prevCursorRowOffset = 0;
    term.clear();
    render(false);
  }

  // Initial draw
  render(false);

  term.onData((e) => {
    switch (e) {
      case "\r": // Enter key
        render(false); // Clear ghost suggestion before submitting
        onInput(buffer);
        onEnter();
        // Reset row tracking for the next line after external output/newline
        prevCursorRowOffset = 0;
        break;

      case "\u007F": // Backspace
        if (cursor > 0) {
          buffer = buffer.slice(0, cursor - 1) + buffer.slice(cursor);
          cursor--;
          render(true);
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
          render(true);
        }
        break;

      case "\x1b[D": // Left Arrow
        if (cursor > 0) {
          cursor--;
          render(true);
        }
        break;

      case "\x1b": // Esc
        if (typeof isPairingOpen !== "undefined" && isPairingOpen) break;
        containerElement.classList.remove("expanded");
        document.getElementById("terminalContainer").style.display = "none";
        break;

      default: { // Printable characters
        let inserted = false;
        const limit = getMaxLength();
        for (const ch of e) {
          if (allowChar(ch)) {
            if (buffer.length >= limit) break;
            inserted = true;
            buffer = buffer.slice(0, cursor) + ch + buffer.slice(cursor);
            cursor++;
          }
        }
        if (inserted) {
          render(true);
          onInput(buffer);
        }
        break;
      }
    }
  });

  return { term, fitAddon, getBuffer: () => buffer, setBuffer, setPrompt, reset };
}