export const isLanMode = Boolean(window.lanPairing?.isLan);

export const availableCommands = [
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
  "help colour",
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

export function listColours() {
  return "Available colours:\n" + availableColours.join(", ");
}

export function printHelpNote() {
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
