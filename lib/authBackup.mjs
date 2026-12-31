// This first version operates exclusively on explicitly synthetic, local data.
// No environment credentials, provider APIs or remote storage are used.
import {randomBytes,scrypt as scryptCallback,createCipheriv,createDecipheriv} from 'node:crypto';
import {promisify} from 'node:util';
const scrypt=promisify(scryptCallback),VERSION='trackmate-fixture-backup-v1',MAX=10*1024*1024;
const derive=(passphrase,salt)=>scrypt(passphrase,salt,32,{N:1<<15,r:8,p:3,maxmem:64*1024*1024});
function validateSecret(passphrase){if(typeof passphrase!=='string'||passphrase.length<20||Buffer.byteLength(passphrase,'utf8')>512)throw Error('Use a unique backup passphrase of at least 20 characters');}
function validateFixture(source){if(!source||source.environment!=='fixture'||typeof source!=='object'||Array.isArray(source))throw Error('Only explicit synthetic fixture data can be backed up');return source;}
function decode(value,length){if(typeof value!=='string'||!/^[A-Za-z0-9_-]+$/.test(value))throw Error('Invalid backup');const bin=Buffer.from(value,'base64url');if((length&&bin.length!==length)||bin.toString('base64url')!==value)throw Error('Invalid backup');return bin;}
export async function encryptFixtureBackup(source,passphrase){
  validateSecret(passphrase);validateFixture(source);
  const data=Buffer.from(JSON.stringify(source),'utf8');if(data.length>MAX)throw Error('Fixture too large');
  const salt=randomBytes(16),iv=randomBytes(12),key=await derive(passphrase,salt);
  const cipher=createCipheriv('aes-256-gcm',key,iv);cipher.setAAD(Buffer.from(VERSION));
  const enc=Buffer.concat([cipher.update(data),cipher.final()]);
  return {version:VERSION,salt:salt.toString('base64url'),iv:iv.toString('base64url'),tag:cipher.getAuthTag().toString('base64url'),ciphertext:enc.toString('base64url')};
}
export async function decryptFixtureBackup(envelope,passphrase){
  validateSecret(passphrase);
  if(!envelope||envelope.version!==VERSION||typeof envelope.ciphertext!=='string'||envelope.ciphertext.length>Math.ceil(MAX*4/3))throw Error('Invalid backup');
  const key=await derive(passphrase,decode(envelope.salt,16)),iv=decode(envelope.iv,12),tag=decode(envelope.tag,16);
  const cipher=createDecipheriv('aes-256-gcm',key,iv);cipher.setAAD(Buffer.from(VERSION));cipher.setAuthTag(tag);
  const clear=Buffer.concat([cipher.update(decode(envelope.ciphertext)),cipher.final()]);
  return validateFixture(JSON.parse(clear.toString('utf8')));
}
