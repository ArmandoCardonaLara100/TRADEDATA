/** Copy around the legal documents (the documents themselves are Spanish-only Markdown in /legal). ES and EN keep identical keys (tested). */
export const legalMessages={
 en:{
  'legal.privacy':'Privacy Notice','legal.terms':'Terms and Conditions','legal.links':'Legal',
  'legal.consentBefore':'I have read and accept the ','legal.consentAnd':' and the ',
  'legal.newTab':'(opens in a new tab)',
  'auth.termsRequired':'To create your account, accept the Terms and Conditions and the Privacy Notice first.',
 },
 es:{
  'legal.privacy':'Aviso de Privacidad','legal.terms':'Términos y Condiciones','legal.links':'Legal',
  'legal.consentBefore':'He leído y acepto los ','legal.consentAnd':' y el ',
  'legal.newTab':'(se abre en una pestaña nueva)',
  'auth.termsRequired':'Para crear tu cuenta, primero acepta los Términos y Condiciones y el Aviso de Privacidad.',
 },
} as const;
