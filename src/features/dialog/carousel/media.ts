/**
 * Which carousel slide is the preview trailer.
 *
 * The slide list holds the trailer as one more URL (`features/dialog/
 * controller.ts`), so both the slide renderer and the indicator strip need to
 * recognise it: a video gets native controls along its bottom edge, and the
 * indicators would sit on top of them.
 */

/** The part of `CarouselTrailer` this module reads. */
export interface SlideTrailer {
  external: string;
  local: string;
}

/** Whether a URL is a video rather than an image. */
export function isVideo(url: string): boolean {
  return /\.mp4($|\?)/i.test(url);
}

/**
 * Whether the slide at `url` is the trailer.
 *
 * A cached trailer is a local asset path; the list still carries the source
 * URL (the controller builds it before the download), so both forms count.
 */
export function isTrailerSlide(
  url: string,
  trailer: SlideTrailer | null | undefined
): boolean {
  if (!url) return false;
  if (isVideo(url)) return true;
  if (!trailer) return false;
  return url === trailer.external || url === trailer.local;
}
