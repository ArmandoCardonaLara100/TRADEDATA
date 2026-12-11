import Link from 'next/link';
import {ArrowLeft} from 'lucide-react';

import {Brand} from '@/components/app-shell';
import {LegalLinks} from '@/components/legal-links';
import {ThemeSelect} from '@/components/preference-controls';
import {Markdown} from '@/lib/legal/markdown';

/** A legal document as a public TradeData page. The text is the Markdown source, as written (Spanish). */
export function LegalPage({source}:{source:string}){
 return <div className="legal-page" lang="es">
  <header className="legal-header">
   <Link className="brand-home" href="/" aria-label="TradeData"><Brand/></Link>
   <div className="legal-header-actions"><Link className="legal-back" href="/"><ArrowLeft size={15}/>Inicio</Link><ThemeSelect compact/></div>
  </header>
  <main className="legal-content"><article className="legal-document"><Markdown source={source} promoteHeadings/></article></main>
  <footer className="legal-footer"><LegalLinks/><small>© TradeData</small></footer>
 </div>;
}
