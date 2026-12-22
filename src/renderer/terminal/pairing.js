let isPairingOpen = false;
let resolveFirstLaunchPairing = null;
let suggestedPairingCode = "";

export function getIsPairingOpen() {
  return isPairingOpen;
}

export async function handlePairSubmit(textTerminalInstance) {
  const candidate = textTerminalInstance.getBuffer().trim() || suggestedPairingCode;
  if (!window.lanPairing || !candidate) return false;

  const res = await window.lanPairing.submit(candidate);
  if (!res.ok) {
    textTerminalInstance.term.write(`\r\n\x1b[31m${res.error}\x1b[0m\r\npin? `);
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

export function initPairingListener({
  commandTerminalInstance,
  textTerminalInstance,
  onExpandUI,
}) {
  window.lanPairing?.onPrompt(({ suggestedCode }) => {
    return new Promise((resolve) => {
      isPairingOpen = true;
      suggestedPairingCode = suggestedCode;
      resolveFirstLaunchPairing = resolve;

      onExpandUI();

      setTimeout(() => {
        commandTerminalInstance.setBuffer("pair");
        textTerminalInstance.setPrompt("pin? ");
        textTerminalInstance.setBuffer(suggestedCode);
        textTerminalInstance.fitAddon.fit();
        textTerminalInstance.term.focus();
      }, 320);
    });
  });
}
