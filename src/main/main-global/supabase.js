import { createClient } from "@supabase/supabase-js";
import { CLIENT_ID, MAX_IMAGE_BYTES, MAX_NOTES } from "./config.js";

let supabaseInstance = null;

function getSupabase() {
  if (!supabaseInstance) {
    supabaseInstance = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY);
  }
  return supabaseInstance;
}

export function formatSupabaseError(error) {
  if (!error) return null;
  if (typeof error.message === "string" && error.message.includes("<!DOCTYPE html>")) {
    return new Error("Database is waking up or unreachable (Cloudflare 526/5xx). Try again in a moment.");
  }
  return error;
}

function hasValidImageMagicBytes(buffer, ext) {
  if (ext === "png") {
    return (
      buffer.length >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    );
  }
  if (ext === "jpg") {
    return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (ext === "gif") {
    const header = buffer.subarray(0, 6).toString("ascii");
    return header === "GIF87a" || header === "GIF89a";
  }
  return false;
}

export function initSupabaseRealtime({ noteManager }) {
  return getSupabase()
    .channel("schema-db-changes")
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "notes" }, (payload) => {
      const { id, content, x_pos, y_pos, colour, type, canvas_json } = payload.new;
      noteManager.createNote(id, content, x_pos, y_pos, colour, type, canvas_json, { recordColour: true });
    })
    .on("postgres_changes", { event: "DELETE", schema: "public", table: "notes" }, (payload) => {
      noteManager.closeById(payload.old.id);
    })
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "notes" }, (payload) => {
      const { id, content, x_pos, y_pos, colour, type, canvas_json, updated_by } = payload.new;
      if (updated_by === CLIENT_ID) return;

      noteManager.sendContent(id, { id, content, colour, type, canvas_json });
      noteManager.moveIfIdle(id, x_pos, y_pos);
    })
    .subscribe();
}

export async function callSupabase({ noteManager }) {
  const { data: rows, error } = await getSupabase().from("notes").select("*");
  if (error) {
    const formatted = formatSupabaseError(error);
    console.error(formatted.message);
    throw formatted;
  }
  if (rows) {
    for (const row of rows) {
      noteManager.createNote(row.id, row.content, row.x_pos, row.y_pos, row.colour, row.type, row.canvas_json, {
        recordColour: false,
      });
    }
  }
}

export async function moveSupabase(id, x_pos, y_pos) {
  try {
    const { data: result, error } = await getSupabase()
      .from("notes")
      .update({ x_pos, y_pos, updated_by: CLIENT_ID })
      .eq("id", id);

    if (error) throw error;
    return { success: true, result };
  } catch (err) {
    console.error("Failed to update note position:", err);
    return { success: false, error: err.message };
  }
}

export async function insertNote({ content, colour, type }) {
  const supabase = getSupabase();

  const { count, error: countError } = await supabase
    .from("notes")
    .select("*", { count: "exact", head: true });

  if (countError) throw formatSupabaseError(countError);

  if (count >= MAX_NOTES) {
    throw new Error(`Note limit reached. You can only create up to ${MAX_NOTES} notes.`);
  }

  const randomX = Math.floor(Math.random() * 500) + 100;
  const randomY = Math.floor(Math.random() * 500) + 100;

  const { data, error } = await supabase.from("notes").insert([
    {
      content,
      x_pos: randomX,
      y_pos: randomY,
      colour,
      type,
      canvas_json: null,
    },
  ]);

  if (error) throw formatSupabaseError(error);
  return data;
}

export async function deleteNoteById(id) {
  const { error } = await getSupabase().from("notes").delete().eq("id", id);
  if (error) throw formatSupabaseError(error);
}

export async function clearAllNotes() {
  const { error } = await getSupabase().from("notes").delete().not("id", "is", null);
  if (error) throw formatSupabaseError(error);
}

export async function deleteNotesByColour(colour) {
  const { data, error } = await getSupabase()
    .from("notes")
    .delete()
    .eq("colour", colour)
    .select("id");

  if (error) throw formatSupabaseError(error);
  return (data ?? []).map((row) => row.id);
}

export async function deleteMostRecentNote() {
  const { data: recentNotes, error: fetchError } = await getSupabase()
    .from("notes")
    .select("id")
    .order("created_at", { ascending: false })
    .limit(1);

  if (fetchError) throw formatSupabaseError(fetchError);
  if (!recentNotes || recentNotes.length === 0) return null;

  const mostRecentId = recentNotes[0].id;
  await deleteNoteById(mostRecentId);
  return mostRecentId;
}

export async function recolourAllNotes(colour) {
  const { data, error } = await getSupabase()
    .from("notes")
    .update({ colour, updated_by: CLIENT_ID })
    .not("id", "is", null)
    .select("id, content, colour, type");

  if (error) throw formatSupabaseError(error);
  return data ?? [];
}

export async function uploadNoteImage(noteId, dataUrl) {
  const matches = dataUrl.match(/^data:(image\/(jpeg|png|gif));base64,(.+)$/);
  if (!matches) throw new Error("Unsupported or malformed image format");

  const mimeType = matches[1];
  const ext = matches[2] === "jpeg" ? "jpg" : matches[2];
  const fileBuffer = Buffer.from(matches[3], "base64");

  if (fileBuffer.length > MAX_IMAGE_BYTES) {
    throw new Error("Image exceeds 5MB limit");
  }
  if (!hasValidImageMagicBytes(fileBuffer, ext)) {
    throw new Error("Image bytes do not match declared format");
  }

  const filePath = `${noteId}/${Date.now()}.${ext}`;
  const { error: uploadError } = await getSupabase()
    .storage
    .from("note-images")
    .upload(filePath, fileBuffer, {
      contentType: mimeType,
      upsert: true,
    });

  if (uploadError) throw formatSupabaseError(uploadError);

  const { data: urlData } = getSupabase().storage.from("note-images").getPublicUrl(filePath);
  return urlData.publicUrl;
}

export async function updateNoteRecord(id, updateData) {
  const { error } = await getSupabase()
    .from("notes")
    .update({ ...updateData, updated_by: CLIENT_ID })
    .eq("id", id);

  if (error) throw formatSupabaseError(error);
}
