import { app } from "electron";
import crypto from "node:crypto";
import path from "node:path";
import dotenv from "dotenv";

export const CLIENT_ID = crypto.randomUUID();

export const ALLOWED_COLOURS = new Set([
  "red", "coral", "orange", "peach", "yellow", "lime", "green", "mint",
  "cyan", "blue", "lavender", "purple", "pink", "white", "grey",
  "christmas", "snow", "gingerbread", "neo", "velvet", "synthwave", "matcha", "blueprint",
]);

export const MAX_NOTE_TEXT_LENGTH = 10000;
export const MAX_CANVAS_JSON_LENGTH = 500000;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const NOTE_SIZE = 250;
export const MAX_NOTES = 10;

dotenv.config({
  path: app.isPackaged
    ? path.join(process.resourcesPath, ".env")
    : path.resolve(process.cwd(), ".env"),
});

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
  const rawText = typeof data.content === "string" ? data.content : data.text;
  const content = typeof rawText === "string" ? rawText.slice(0, MAX_NOTE_TEXT_LENGTH) : "";

  return { type, colour, content };
}
