import {notFound} from 'next/navigation';
import {requireUser} from '@/lib/server/http';
import {isFullAdmin} from '@/lib/server/admin';
import {AdminCommunity} from '@/features/community-hub/admin';
export const dynamic='force-dynamic';
export default async function Page(){const user=await requireUser();if(!await isFullAdmin(user.id))notFound();return <AdminCommunity/>;}
