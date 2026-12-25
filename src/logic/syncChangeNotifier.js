export function notifySyncChange() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("writing-studio:data-changed"));
  }
}
