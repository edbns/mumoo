/** The picture or video type a file's first bytes show, or null when they show none we take. The file name is never trusted. */
export function sniffPictureType(head) {
  const ascii = (offset, length) => String.fromCharCode(...head.subarray(offset, offset + length));
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg';
  if (head.length >= 8 && head[0] === 0x89 && ascii(1, 3) === 'PNG') return 'image/png';
  if (head.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return 'image/webp';
  if (head.length >= 6 && (ascii(0, 6) === 'GIF87a' || ascii(0, 6) === 'GIF89a')) return 'image/gif';
  if (head.length >= 12 && ascii(4, 4) === 'ftyp') return ascii(8, 4) === 'qt  ' ? 'video/quicktime' : 'video/mp4';
  if (head.length >= 4 && head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return 'video/webm';
  return null;
}

/**
 * The file with its type, when the phone or another app handed it over without one (a video saved by an app arrives as
 * "ReactNativeBlobUtilTmp_….mp4" with no type, or as application/octet-stream): its first bytes say what it is. A file with a
 * type is returned as it is.
 */
export async function withPictureType(file) {
  if (file.type && file.type !== 'application/octet-stream') return file;
  const type = sniffPictureType(new Uint8Array(await file.slice(0, 16).arrayBuffer()));
  return type ? new File([file], file.name, { type, lastModified: file.lastModified }) : file;
}
