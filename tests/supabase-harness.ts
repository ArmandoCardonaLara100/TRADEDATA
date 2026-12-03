import {PGlite} from '@electric-sql/pglite';
import {readFile,readdir} from 'node:fs/promises';

/** Minimal Supabase surface (auth, storage, roles) so real migrations run in PGlite. */
export async function createSupabaseHarness(users:string[]){
 const db=new PGlite();
 await db.exec(`create role anon; create role authenticated;
 create schema auth; create table auth.users(id uuid primary key,created_at timestamptz not null default now(),banned_until timestamptz);
 create schema storage;
 create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(bucket_id text,name text,primary key(bucket_id,name));
 alter table storage.objects enable row level security;
 create function storage.foldername(path text) returns text[] language sql immutable as $$select string_to_array(regexp_replace(path,'/[^/]*$',''),'/')$$;
 grant usage on schema storage to authenticated;
 grant select,insert,delete on storage.objects to authenticated;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 grant usage on schema auth,public to authenticated,anon;
 grant execute on function auth.uid() to authenticated,anon;`);
 for(const id of users)await db.query('insert into auth.users(id) values($1)',[id]);
 const dir=new URL('../supabase/migrations/',import.meta.url);
 const files=(await readdir(dir)).filter(file=>file.endsWith('.sql')).sort();
 const migrate=async(filter:(file:string)=>boolean)=>{for(const file of files.filter(filter))await db.exec(await readFile(new URL(file,dir),'utf8'));};
 async function asUser<T>(id:string,work:()=>Promise<T>){
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${id}',false)`);
  try{return await work();}finally{await db.exec('reset role');}
 }
 return {db,files,migrate,asUser};
}
