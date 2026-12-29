/** For health checks of the web app itself, so it doesn't ask the API. */
export function GET() {
  return new Response('ok');
}
