import 'server-only';

import {readFile} from 'node:fs/promises';
import path from 'node:path';

/** The legal documents are the Markdown files in /legal, rendered as written. */
export type LegalDocument='aviso-de-privacidad'|'terminos'|'aviso-simplificado';

export async function readLegalDocument(name:LegalDocument){
 return readFile(path.join(process.cwd(),'legal',`${name}.md`),'utf8');
}
