import {notFound} from 'next/navigation';
import {ModerationQueue} from '@/features/community/moderation-queue';
import {isFullAdmin} from '@/lib/server/admin';
import {requireUser} from '@/lib/server/http';
/** Admins only (server check here, and again inside every database function). */
export default async function Page(){const user=await requireUser();if(!await isFullAdmin(user.id))notFound();return <ModerationQueue/>;}
