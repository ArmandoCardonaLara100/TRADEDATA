import {FriendProfilePage} from '@/features/friends/friend-profile';
export default async function Page({params}:{params:Promise<{friendId:string}>}){
 const {friendId}=await params;
 return <FriendProfilePage key={friendId} friendId={friendId}/>;
}
