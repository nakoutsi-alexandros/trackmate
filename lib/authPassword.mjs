import {randomBytes,scrypt as scryptCallback,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
const scrypt=promisify(scryptCallback);
const OPTIONS={N:1<<15,r:8,p:3,maxmem:64*1024*1024};
const PREFIX='scrypt$1';
export const validPassword=p=>typeof p==='string'&&Buffer.byteLength(p,'utf8')>=1&&Buffer.byteLength(p,'utf8')<=512;
const validSalt=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{22}$/.test(s)&&Buffer.from(s,'base64url').toString('base64url')===s;
const validKey=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{43}$/.test(s)&&Buffer.from(s,'base64url').toString('base64url')===s;
export const isPasswordHash=v=>{if(typeof v!=='string')return false;const parts=v.split('$');return parts.length===4&&`${parts[0]}$${parts[1]}`===PREFIX&&validSalt(parts[2])&&validKey(parts[3]);};
async function derive(password,salt){return scrypt(password,salt,32,OPTIONS);}
// Unique random 128-bit salt; fixed versioned work factor. 32-byte key.
export async function hashPassword(password){
  if(!validPassword(password))throw Error('Password must contain 1–512 UTF-8 bytes');
  const salt=randomBytes(16),hash=await derive(password,salt);
  return `${PREFIX}$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}
// Use a dummy hash for an absent/legacy/disabled user to avoid the easy, cheap timing difference.
const DUMMY_HASH=`${PREFIX}$${Buffer.alloc(16,123).toString('base64url')}$${Buffer.alloc(32,14).toString('base64url')}`;
export async function verifyPassword(password,encoded){
  if(!validPassword(password))return false;
  const valid=isPasswordHash(encoded),parts=(valid?encoded:DUMMY_HASH).split('$');
  const derived=await derive(password,Buffer.from(parts[2],'base64url'));
  const matches=timingSafeEqual(derived,Buffer.from(parts[3],'base64url'));
  return valid&&matches;
}
