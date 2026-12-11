/** Version of the Terms and Conditions and the Privacy Notice that new accounts accept. */
export const LEGAL_VERSION='2026-11-19';

/**
 * Accounts created from this moment on must have accepted the legal documents.
 * Accounts created earlier keep working exactly as before (they are never asked again).
 * Set to the production release of the consent checkbox.
 */
export const CONSENT_REQUIRED_SINCE=new Date('2026-12-11T00:00:00Z');

export const LEGAL_PATHS={privacy:'/aviso-de-privacidad',terms:'/terminos'} as const;
