import { app } from "electron";
import crypto from "node:crypto";
import path from "node:path";

export const INSTANCE_ID = crypto.randomUUID();
export const UDP_PORT = 41234;
export const MULTICAST_ADDR = "239.255.42.99";
export const DRAG_THROTTLE_MS = 40;
export const TOMBSTONE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const NOTE_SIZE = 250;
export const MAX_NOTES = 10;
export const MAX_NOTE_TEXT_LENGTH = 10000;
export const MAX_CANVAS_JSON_LENGTH = 500000;
export const MAX_IMAGE_LENGTH = 5 * 1024 * 1024;
export const ALLOWED_IMAGE_DATA_URI = /^data:image\/(jpeg|gif|png);base64,[A-Za-z0-9+/]+=*$/;

export const ALLOWED_COLOURS = new Set([
  "red", "coral", "orange", "peach", "yellow", "lime", "green", "mint",
  "cyan", "blue", "lavender", "purple", "pink", "white", "grey",
  "christmas", "snow", "gingerbread", "neo", "velvet", "synthwave", "matcha", "blueprint",
]);

const profileArg = process.argv.find((arg) => arg.startsWith("--profile="));
export const profileName = profileArg ? profileArg.slice("--profile=".length).trim() : null;

if (profileName) {
  app.setPath("userData", path.join(app.getPath("temp"), `sticky-notes-${profileName}`));
}

export function normalizeColour(colour) {
  return typeof colour === "string" && ALLOWED_COLOURS.has(colour) ? colour : "yellow";
}

export function normalizeNoteInput(data = {}) {
  const parsedType = Number(data.type);
  const type = [1, 2, 3].includes(parsedType) ? parsedType : 1;
  const colour = normalizeColour(data.colour);

  if (type === 3) {
    const content =
      typeof data.content === "string" &&
      data.content.length <= MAX_IMAGE_LENGTH &&
      ALLOWED_IMAGE_DATA_URI.test(data.content)
        ? data.content
        : null;
    return { type, colour, content };
  }

  const rawText = typeof data.content === "string" ? data.content : data.text;
  const content = typeof rawText === "string" ? rawText.slice(0, MAX_NOTE_TEXT_LENGTH) : "";

  return { type, colour, content };
}
