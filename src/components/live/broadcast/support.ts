/*
 * Whether this browser can draw the animated broadcast: WebGL, checked once.
 */
let supported: boolean | null = null;

export function broadcastSupported(): boolean {
  if (supported !== null) return supported;
  if (typeof document === 'undefined') return (supported = false);
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl');
    supported = Boolean(gl);
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    supported = false;
  }
  return supported;
}
