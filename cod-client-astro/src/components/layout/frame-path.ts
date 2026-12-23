/** The one route that fills the screen on its own: the root, which only redirects. */
export const FRAMELESS_PATH = /^\/$/;

export function isFramelessPath(pathname: string): boolean {
  return FRAMELESS_PATH.test(pathname);
}
