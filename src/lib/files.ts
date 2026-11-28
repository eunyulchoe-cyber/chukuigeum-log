import { isNative, nativePlugin, type FilesystemPlugin, type SharePlugin } from "./platform";

/**
 * Hand a file to the user. In a browser it is a normal download. In the Android WebView blob
 * downloads do nothing, so the file is written to the cache dir and the system share sheet opens
 * (Drive / 카카오톡 / 이메일 / 파일에 저장 ...). Returns true when the file was delivered.
 */
export async function deliverFile(opts: {
  fileName: string;
  mime: string;
  /** base64 payload (no data: prefix) */
  base64: string;
  title?: string;
}): Promise<boolean> {
  if (!isNative()) {
    const bin = atob(opts.base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([bytes], { type: opts.mime }));
    const a = document.createElement("a");
    a.href = url;
    a.download = opts.fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return true;
  }
  const Filesystem = nativePlugin<FilesystemPlugin>("Filesystem");
  const Share = nativePlugin<SharePlugin>("Share");
  if (!Filesystem || !Share) return false;
  try {
    const written = await Filesystem.writeFile({
      path: opts.fileName,
      data: opts.base64,
      directory: "CACHE",
    });
    await Share.share({
      title: opts.title ?? opts.fileName,
      dialogTitle: opts.title ?? "파일 저장·공유",
      files: [written.uri],
    });
    return true;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    // Closing the share sheet is not an error.
    if (/cancel/i.test(msg)) return true;
    return false;
  }
}

export function safeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|]+/g, "_").slice(0, 40);
}
