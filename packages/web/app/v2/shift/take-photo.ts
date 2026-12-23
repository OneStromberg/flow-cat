/**
 * Opens the phone's own camera and gives back the picture as a data URL, or null when there is none.
 * Must be called straight from a tap, or the browser blocks it.
 */
export function takePhoto(input: HTMLInputElement): Promise<string | null> {
  return new Promise((resolve) => {
    let settled = false;
    const settle = (value: string | null) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('focus', onFocus);
      resolve(value);
    };
    // Older browsers say nothing when the camera is closed without a photo; coming back to the page is the only sign.
    const onFocus = () => setTimeout(() => { if (!input.files?.length) settle(null); }, 800);
    input.value = '';
    input.oncancel = () => settle(null);
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return settle(null);
      const reader = new FileReader();
      reader.onload = () => settle(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => settle(null);
      reader.readAsDataURL(file);
    };
    window.addEventListener('focus', onFocus);
    input.click();
  });
}
