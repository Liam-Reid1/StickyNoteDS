export const isLanMode = Boolean(window.lanPairing?.isLan);

export const availableCommands = [
  { command: 'create', description: 'Create a new note. Can specify text, draw, or image notes. Can specify colour, defaults to yellow. Can specify text, defaults to "New Note"' },
  { command: 'show', description: 'Display hidden notes' },
  { command: 'hide', description: 'Hide visible notes from view' },
  { command: 'clear', description: 'Clears all notes' },
  { command: 'wipe', description: (isLanMode ? 'Removes all deleted note and recently used colour data' : 'Removes all recently used colour data')},
  { command: 'delete', description: 'Deletes all note with selected colour. If no colour is specified, the most recently used note is deleted' },
  { command: 'center', description: 'Sends all notes to center of space' },
  { command: 'scatter', description: 'Randomly distribute notes across the space' },
  { command: 'recolour', description: 'Change the color of all notes. Needs specified colour' },
  ...(isLanMode
    ? [
        { command: 'pair', description: 'Pair with a device on the local network. Can specify pin to connect to (must be 6 numbers). If no pin is entered, will display current LAN Workspace PIN' },
        { command: 'pair reset', description: 'Reset the current LAN pairing. Will prompt new pair code' },
      ]
    : []),
  { command: 'help', description: 'Show the list of available commands' },
];

export const availableColours = [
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
  "blueprint",
];

export const translucentWhite = "\x1b[38;2;128;128;128m";
export const resetColor = "\x1b[0m";

export const defaultCommand = {
  command: "", type: "1", colour: "yellow", text: "New note", pairCode: "",
};

export function handleHelp(command) {
  switch (command) {
    case "note":
      return printHelpNote();
    case "colour":
      return listColours();
    case "help": 
    case "command":
      return("Available commands:\n" +
        availableCommands.map((c) => c.command).join(", ") +
        ", colour, note"
      );
    default: {
      const found = availableCommands.find((c) => c.command === command);
      if (found) {
        return `${found.command}: ${found.description}`;
      }

      return (
        "Available commands:\n" +
        availableCommands.map((c) => c.command).join(", ") +
        ", colour, note, command"
      );
    }
  }
}

function listColours() {
  return "Available colours:\n" + availableColours.join(", ");
}

function printHelpNote() {
  return `
Sticky Notes Help

You can create three types of notes: Text, Draw, and Image. Drag any note to move it around the screen.

Buttons & Controls

+: Creates a new note of the same type as the current note.

Gear: Opens the options overlay. Press the gear icon again to close it.

Eraser: Clears the drawing or image from the note.

X: Deletes the note.

Inside the Gear Overlay...

Paint brush: Repaints the current note with a different colour.

Other note types: Click an option to create a Text, Draw, or Image note. Double-click an option to create that note with a different colour.`;
}
