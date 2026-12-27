"use client"

import { cn } from "@/lib/utils"

/**
 * Lesson video player with the browser's download, cast, picture-in-picture
 * and right-click "Save video as…" options turned off.
 */
export function ProtectedVideo({
  src,
  className,
  onEnded,
}: {
  src: string
  className?: string
  onEnded?: () => void
}) {
  return (
    <video
      key={src}
      src={src}
      controls
      controlsList="nodownload noremoteplayback"
      disablePictureInPicture
      disableRemotePlayback
      playsInline
      preload="metadata"
      onContextMenu={(event) => event.preventDefault()}
      onEnded={onEnded}
      className={cn("aspect-video w-full bg-black", className)}
    />
  )
}
