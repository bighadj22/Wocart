import { defineServerExtension, ExtensionError, type ExtensionContext } from "@wocart/extension";
import { passport, type Note } from "./passport";

const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

const notes = (ctx: ExtensionContext) => ctx.storage!.collection<Note>("notes");

function noteId(id: string | undefined): string {
  if (!id || !ID.test(id)) throw new ExtensionError(400, "INVALID_NOTE_ID", "A note's id is 1 to 64 lowercase letters, digits and hyphens");
  return id;
}

function noteOf(body: unknown): { note: Note; revision: string | null } {
  const given = (body ?? {}) as Record<string, unknown>;
  const text = typeof given.text === "string" ? given.text.trim() : "";
  if (text.length < 1 || text.length > 2000) throw new ExtensionError(422, "INVALID_NOTE", "A note is 1 to 2000 characters");
  if (given.pinned !== undefined && typeof given.pinned !== "boolean") throw new ExtensionError(422, "INVALID_NOTE", "pinned is true or false");
  if (given.revision !== undefined && given.revision !== null && typeof given.revision !== "string") throw new ExtensionError(422, "INVALID_NOTE", "revision is the one the note was read at, or null for a new note");
  return { note: { text, pinned: given.pinned === true }, revision: (given.revision as string | null | undefined) ?? null };
}

export default defineServerExtension({
  passport,
  routes: [
    {
      method: "GET",
      path: "/",
      permission: "notes:view",
      summary: "The newest notes, a page at a time",
      async handle(request, ctx) {
        const page = await notes(ctx).query({ orderBy: { field: "updatedAt", direction: "desc" }, limit: 50, cursor: request.query.cursor ?? null });
        return { body: page };
      },
    },
    {
      method: "PUT",
      path: "/:id",
      permission: "notes:write",
      body: "json",
      maxBytes: 16 * 1024,
      summary: "Writes a note, only if no one changed it since it was read",
      async handle(request, ctx) {
        const { note, revision } = noteOf(request.body);
        const written = await notes(ctx).compareAndSet(noteId(request.params.id), revision, note);
        if (!written.ok) throw new ExtensionError(409, "NOTE_CHANGED", "Someone changed this note since you read it");
        return { status: revision === null ? 201 : 200, body: written.document };
      },
    },
    {
      method: "DELETE",
      path: "/:id",
      permission: "notes:write",
      summary: "Deletes a note",
      async handle(request, ctx) {
        if (!(await notes(ctx).delete(noteId(request.params.id)))) throw new ExtensionError(404, "NOTE_NOT_FOUND", "There is no such note");
        return { status: 204 };
      },
    },
  ],
});
