import {TemplateEditor} from '@/features/session/templates';
export default async function Page({params}:{params:Promise<{id:string}>}){const {id}=await params;return <TemplateEditor key={id} id={id}/>;}
