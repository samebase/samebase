import { useCallback, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import type { api } from "../../../convex/_generated/api";
import { isRenderableRepositoryMediaPath } from "@samebase/git-editor/repositoryMedia";
import { MAX_REPOSITORY_MEDIA_BYTES, MEDIA_SIZE_ERROR } from "@samebase/git-editor/fileContent";
import {
  getDefaultUploadFolderPath,
  normalizeFolderPath,
  type PendingMediaUpload,
} from "./fileViewShared";
import { usePageLeaveGuard } from "@/lib/pageLeaveGuard";

type UploadArgs = (typeof api.fileStagingActions.stageUploadedMedia)["_args"];

export function useFileViewMediaUpload({
  branch,
  buildRepositoryFileUrl,
  navigateByHref,
  selectedFile,
  stageUploadedMedia,
  repositoryId,
}: {
  branch: string;
  buildRepositoryFileUrl: (path: string) => string;
  navigateByHref: (href: string, options?: { replace?: boolean }) => void;
  selectedFile: string;
  stageUploadedMedia: (args: UploadArgs) => Promise<unknown>;
  repositoryId: UploadArgs["repositoryId"];
}) {
  const mediaUploadInputRef = useRef<HTMLInputElement>(null);
  const pendingMediaUploadFolderPathRef = useRef("");
  const [pendingMediaUpload, setPendingMediaUpload] = useState<PendingMediaUpload | null>(null);
  const [mediaUploadError, setMediaUploadError] = useState<string | null>(null);
  const [isUploadingMedia, setIsUploadingMedia] = useState(false);
  const [isMediaUploadDragOver, setIsMediaUploadDragOver] = useState(false);

  usePageLeaveGuard({
    enabled: pendingMediaUpload !== null || isUploadingMedia,
    reason: "Pending media upload",
  });

  const prepareMediaUpload = useCallback((file: File, preferredFolderPath: string) => {
    const looksLikeImage =
      file.type.startsWith("image/") || isRenderableRepositoryMediaPath(file.name);
    if (!looksLikeImage) {
      // Clear any older staged file so a failed validation cannot submit
      // stale media from a previous selection.
      setPendingMediaUpload(null);
      setMediaUploadError("Only image uploads are supported right now.");
      return;
    }

    if (file.size > MAX_REPOSITORY_MEDIA_BYTES) {
      setPendingMediaUpload(null);
      setMediaUploadError(MEDIA_SIZE_ERROR);
      return;
    }
    setMediaUploadError(null);
    setPendingMediaUpload({
      file,
      preferredFolderPath: normalizeFolderPath(preferredFolderPath),
    });
  }, []);

  const handleRequestMediaUpload = useCallback(
    (preferredFolderPath?: string) => {
      pendingMediaUploadFolderPathRef.current =
        preferredFolderPath ?? getDefaultUploadFolderPath(selectedFile);
      mediaUploadInputRef.current?.click();
    },
    [selectedFile],
  );

  const handleMediaUploadInputChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (!file) {
        return;
      }

      prepareMediaUpload(file, pendingMediaUploadFolderPathRef.current);
    },
    [prepareMediaUpload],
  );

  const handleMediaUploadSubmit = useCallback(
    ({ replaceExisting, targetPath }: { replaceExisting: boolean; targetPath: string }) => {
      if (!pendingMediaUpload) {
        return;
      }

      setIsUploadingMedia(true);
      setMediaUploadError(null);

      void pendingMediaUpload.file
        .arrayBuffer()
        .then((bytes) =>
          stageUploadedMedia({
            repositoryId,
            filePath: targetPath,
            bytes,
            branch,
            replaceExisting,
          }),
        )
        .then(() => {
          setPendingMediaUpload(null);
          navigateByHref(buildRepositoryFileUrl(targetPath));
        })
        .catch((error: unknown) => {
          const message =
            error instanceof Error && error.message.length > 0
              ? error.message
              : "Failed to upload image.";
          setMediaUploadError(message);
        })
        .finally(() => {
          setIsUploadingMedia(false);
        });
    },
    [
      branch,
      buildRepositoryFileUrl,
      navigateByHref,
      pendingMediaUpload,
      stageUploadedMedia,
      repositoryId,
    ],
  );

  const handleMediaUploadDrop = useCallback(
    (event: DragEvent<HTMLButtonElement>) => {
      event.preventDefault();
      setIsMediaUploadDragOver(false);

      const fileList = event.dataTransfer.files;
      if (fileList.length === 0) {
        return;
      }

      const file = fileList[0];
      prepareMediaUpload(file, getDefaultUploadFolderPath(selectedFile));
    },
    [prepareMediaUpload, selectedFile],
  );

  const handleCloseMediaUploadDialog = useCallback(() => {
    if (isUploadingMedia) {
      return;
    }
    setPendingMediaUpload(null);
    setMediaUploadError(null);
  }, [isUploadingMedia]);

  return {
    handleCloseMediaUploadDialog,
    handleMediaUploadDrop,
    handleMediaUploadInputChange,
    handleMediaUploadSubmit,
    handleRequestMediaUpload,
    isMediaUploadDragOver,
    isUploadingMedia,
    mediaUploadError,
    mediaUploadInputRef,
    pendingMediaUpload,
    setIsMediaUploadDragOver,
  };
}
