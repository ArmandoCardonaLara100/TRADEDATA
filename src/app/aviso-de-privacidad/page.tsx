import type {Metadata} from 'next';

import {LegalPage} from '@/features/legal/legal-page';
import {readLegalDocument} from '@/lib/legal/documents';

// Public and indexable (the rest of the site is not indexed).
export const metadata:Metadata={title:{absolute:'Aviso de Privacidad | TradeData'},robots:{index:true,follow:true}};
export const dynamic='force-static';

export default async function PrivacyNotice(){return <LegalPage source={await readLegalDocument('aviso-de-privacidad')}/>;}
