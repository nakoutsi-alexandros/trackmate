// Offline hashing helper: read a password from stdin, emit only the encoded hash.
// This helper cannot connect to Google, Vercel, or production.
import {hashPassword} from '../lib/authPassword.mjs';
let input='';
try{
  process.stdin.setEncoding('utf8');
  for await(const chunk of process.stdin){input+=chunk;if(Buffer.byteLength(input,'utf8')>514)throw Error('Password too long');}
  input=input.replace(/\r?\n$/,'');
  if(Buffer.byteLength(input,'utf8')<16)throw Error('Use a random unique password of at least 16 characters for account resets');
  console.log(await hashPassword(input));
}catch(e){console.error(e.message);process.exitCode=1;}
