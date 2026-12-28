// Older browsers support the URL constructor but lack URL.parse().
export function parseUrl(value) {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}
