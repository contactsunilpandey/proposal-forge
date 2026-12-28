// Only requests constructed by the in-process review handler can carry this mark.
// No HTTP header or user-controlled field can bypass the advisory lock.
const held = new WeakSet<Request>();
export function alreadyLocked(request: Request): boolean { return held.has(request); }
export function markAlreadyLocked(request: Request): Request { held.add(request); return request; }
