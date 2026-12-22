-- The merchant's own order in the Media Library: folders to put images in,
-- and a name to find each one by (cod-shared/media/catalog.ts).
--
-- A folder is a row, never a part of a Media Key: a key is stored wherever
-- its image is shown, so moving an image or renaming a folder changes no key
-- and no URL. An image is in one folder at most; `folder_id` NULL is the
-- folder its key names (`products`, `landing`). Deleting a folder keeps its
-- images: they go back there (ON DELETE SET NULL).
--
-- Additive: a new table, two nullable columns that read NULL for every image
-- kept today, and two indexes. The running server names its own columns when
-- it writes `media`, and never reads these.
CREATE TABLE media_folders (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL COLLATE NOCASE,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX media_folders_name ON media_folders (name);

ALTER TABLE media ADD COLUMN name TEXT;
ALTER TABLE media ADD COLUMN folder_id TEXT REFERENCES media_folders (id) ON DELETE SET NULL;

-- A folder's images, newest first, read through that folder's rows only.
-- Partial: an image in no folder costs this index nothing.
CREATE INDEX media_in_folder ON media (folder_id, status, created_at) WHERE folder_id IS NOT NULL;

-- Which product shows an image: read when an image is opened and before one
-- is deleted, through that image's rows instead of every product image.
CREATE INDEX product_images_media_key ON product_images (media_key);
