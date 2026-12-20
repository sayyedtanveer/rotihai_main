// Reduce only the local preview. The server needs the exact source for hashing and retention.
export async function previewBlob(file: File): Promise<Blob> {
  if (file.size < 350 * 1024 || typeof createImageBitmap !== "function") return file;
  const bitmap = await createImageBitmap(file, {imageOrientation:"from-image"});
  try {
    const scale = Math.min(1, 1024 / Math.max(bitmap.width,bitmap.height));
    if (scale === 1) return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.fillStyle = "white";
    ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
    const thumbnail = await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/jpeg",0.88));
    return thumbnail && thumbnail.size < file.size ? thumbnail : file;
  } finally {
    bitmap.close();
  }
}
