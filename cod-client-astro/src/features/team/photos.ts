import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { renewIdentity } from "@/lib/session";

type Photos = ReadonlyMap<string, string>;

const NONE: Photos = new Map();
/** How long one reading serves every screen that names members. */
const FRESH_MS = 60_000;

let photos: Photos = NONE;
let readAt = 0;
let reading: Promise<void> | null = null;
const watchers = new Set<(photos: Photos) => void>();

/** Reads every member's photo once for all who ask; without an answer, initials are shown. */
function read(): void {
  if (reading) return;
  const mine = apiFetch<{ data: Array<{ userId: string; image: string }> }>("/api/team/photos").then(
    ({ data }) => {
      if (reading !== mine) return;
      reading = null;
      photos = new Map(data.map(({ userId, image }) => [userId, image]));
      readAt = Date.now();
      watchers.forEach((watch) => watch(photos));
    },
    () => {
      if (reading === mine) reading = null;
    },
  );
  reading = mine;
}

/** After a change: what was read, and any reading that began before it, no longer counts. */
function readAgain(): void {
  readAt = 0;
  reading = null;
  if (watchers.size > 0) read();
}

/** Members' photos by their id, for a screen that names them; empty until they are read. */
export function useMemberPhotos(): Photos {
  const [known, setKnown] = useState(photos);
  useEffect(() => {
    watchers.add(setKnown);
    setKnown(photos);
    if (Date.now() - readAt > FRESH_MS) read();
    return () => {
      watchers.delete(setKnown);
    };
  }, []);
  return known;
}

/** Whose photo a change is about: the signed-in member's own, or anyone's by an admin. */
export type PhotoOwner = { me: true } | { userId: string };

const pathOf = (owner: PhotoOwner) => ("me" in owner ? "/api/profile/photo" : `/api/users/${encodeURIComponent(owner.userId)}/photo`);

async function change(path: string, init: RequestInit, mine: boolean): Promise<string | null> {
  const { data } = await apiFetch<{ data: { image: string | null } }>(path, init);
  readAgain();
  if (mine) void renewIdentity().catch(() => undefined);
  return data.image;
}

/** Sends a photo's file; answers its URL. `mine` also shows it in the dashboard's own menu. */
export const sendPhoto = (owner: PhotoOwner, file: File, mine: boolean) =>
  change(pathOf(owner), { method: "PUT", headers: { "Content-Type": "application/octet-stream" }, body: file }, mine);

/** Shows an image of the Media Library as a member's photo: an admin's choice. */
export const choosePhoto = (userId: string, key: string, mine: boolean) =>
  change(`${pathOf({ userId })}/library`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key }) }, mine);

export const removePhoto = (owner: PhotoOwner, mine: boolean) => change(pathOf(owner), { method: "DELETE" }, mine);
