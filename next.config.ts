import type { NextConfig } from 'next';
// Session images are uploaded to and shown from Supabase Storage directly (they can be larger than the app server allows).
const storage=(()=>{try{return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL||'').origin;}catch{return '';}})();
const config: NextConfig = {
 // Trader profiles live at /@usuario (Part 4).
 async rewrites(){return [{source:'/@:username',destination:'/u/:username'}];},
 serverExternalPackages:['@electric-sql/pglite','pg','pdfjs-dist'],
 outputFileTracingIncludes:{'/register':['./legal/*.md'],'/aviso-de-privacidad':['./legal/*.md'],'/terminos':['./legal/*.md']}, poweredByHeader:false,
 async headers(){return [{source:'/(.*)',headers:[
  {key:'X-Content-Type-Options',value:'nosniff'}, {key:'X-Frame-Options',value:'DENY'},
  {key:'Referrer-Policy',value:'strict-origin-when-cross-origin'},
  {key:'Permissions-Policy',value:'camera=(), microphone=(), geolocation=()'},
  {key:'Content-Security-Policy',value:`default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' https://connect.facebook.net; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://images.financialmodelingprep.com https://portal.financialmodelingprep.com https://www.facebook.com ${storage}; font-src 'self'; connect-src 'self' https://www.facebook.com https://connect.facebook.net ${storage}; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'`}
 ]}];}
};
export default config;
