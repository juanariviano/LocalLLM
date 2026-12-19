export function isLocalRequest(request: Request) {
  const host = request.headers.get('host') ?? '';
  const origin = request.headers.get('origin');
  return /^(?:127\.0\.0\.1|localhost)(?::\d{1,5})?$/.test(host) &&
    (origin === null || origin === `http://${host}`);
}

export function hasJsonBody(request: Request) {
  return request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() === 'application/json';
}
