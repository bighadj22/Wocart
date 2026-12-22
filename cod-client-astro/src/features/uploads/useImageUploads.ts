import { useCallback, useState } from "react";
import { useT } from "@/i18n/react";
import { notify } from "@/lib/notify";
import { partitionUploadFiles, uploadFailure, type ImageUploadFolder, type MediaImage } from "./api";
import { useImageUpload } from "./useImageUpload";

/** Several files a merchant picked or dropped, uploaded one after the other; `onUploaded` takes each as it lands with the file it was, and the merchant is told what failed. */
export function useImageUploads(folder: ImageUploadFolder, onUploaded: (image: MediaImage, file: File) => void, folderId: string | null = null) {
  const common = useT("common");
  const { upload } = useImageUpload(folder, folderId);
  const [uploading, setUploading] = useState(false);

  const uploadAll = useCallback(
    async (files: Iterable<File>) => {
      const { accepted, unsupportedCount, tooLargeCount } = partitionUploadFiles([...files]);
      if (unsupportedCount > 0) notify.error(common("feedback.unsupported_file"));
      if (tooLargeCount > 0) notify.error(common("feedback.file_too_large"));
      if (!accepted.length) return;
      setUploading(true);
      try {
        for (const file of accepted) onUploaded(await upload(file), file);
        notify.success(common("feedback.uploaded"));
      } catch (cause) {
        notify.error(common(`feedback.${uploadFailure(cause)}`));
      } finally {
        setUploading(false);
      }
    },
    [common, onUploaded, upload],
  );

  return { uploadAll, uploading };
}
