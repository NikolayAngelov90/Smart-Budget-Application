/**
 * Reload the page. Its own module so a test can replace it: jsdom's
 * window.location cannot be redefined or spied on.
 */
export function reloadPage(): void {
  window.location.reload();
}
