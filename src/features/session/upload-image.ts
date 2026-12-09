'use client';
import {api} from '@/lib/client';
import {supabaseBrowser} from '@/lib/supabase/browser';
import {SESSION_EVIDENCE_BUCKET} from '@/lib/session-evidence';
import {MAX_SESSION_IMAGE_BYTES,SESSION_IMAGE_TYPES} from '@/lib/session-images';

export type ImageProblem='type'|'size';
/** Why a file can't be used as a session image, or null when it can. */
export function imageProblem(file:File):ImageProblem|null{
 if(!SESSION_IMAGE_TYPES[file.type])return 'type';
 if(file.size<1||file.size>MAX_SESSION_IMAGE_BYTES)return 'size';
 return null;
}

/**
 * Uploads a session image straight to the user's own storage folder and returns its path.
 * The server prepares a one-time upload link, then checks the stored file's real format.
 */
export async function uploadSessionImage(file:File):Promise<string>{
 const {path,token}=await api<{path:string;token:string}>('/api/session-files/upload',{method:'POST',body:JSON.stringify({contentType:file.type,size:file.size})});
 const {error}=await supabaseBrowser().storage.from(SESSION_EVIDENCE_BUCKET).uploadToSignedUrl(path,token,file,{contentType:file.type});
 if(error)throw new Error(error.message);
 await api('/api/session-files/upload',{method:'PUT',body:JSON.stringify({path})});
 return path;
}
