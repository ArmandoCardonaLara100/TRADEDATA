/** Chart photos and image answers in trading sessions. Uploaded straight to storage, so they can exceed the 4.5 MB request limit of the app server. */
export const MAX_SESSION_IMAGE_BYTES=10*1024*1024;
export const SESSION_IMAGE_TYPES:Record<string,'png'|'jpg'|'webp'>={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'};
export const SESSION_IMAGE_ACCEPT=Object.keys(SESSION_IMAGE_TYPES).join(',');
export const sessionImageSrc=(path:string)=>`/api/session-files?path=${encodeURIComponent(path)}`;
