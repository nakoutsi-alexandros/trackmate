// Offline synthetic data backup + restore. Refuses overwrite and remote sources.
import {readFile,stat,writeFile} from 'node:fs/promises';
import {encryptFixtureBackup,decryptFixtureBackup} from '../lib/authBackup.mjs';
try{
 const [action,source,destination,...rest]=process.argv.slice(2);
 if(rest.length||!['backup','restore'].includes(action)||!source||!destination)throw Error('Usage: fixture-backup.mjs backup|restore local-input.json local-output.json (passphrase via stdin)');
 const info=await stat(source);if(!info.isFile()||info.size>14*1024*1024)throw Error('Local fixture file too large or invalid');
 let passphrase='';process.stdin.setEncoding('utf8');for await(const chunk of process.stdin){passphrase+=chunk;if(Buffer.byteLength(passphrase,'utf8')>514)throw Error('Passphrase too long');}passphrase=passphrase.replace(/\r?\n$/,'');
 const input=JSON.parse(await readFile(source,'utf8'));
 const result=action==='backup'?await encryptFixtureBackup(input,passphrase):await decryptFixtureBackup(input,passphrase);
 await writeFile(destination,JSON.stringify(result,null,2)+'\n',{mode:0o600,flag:'wx'});
 console.log(action==='backup'?'Encrypted fixture backup saved.':'Verified fixture restore written to new local file.');
}catch(e){console.error('Fixture backup/restore failed: '+e.message);process.exitCode=1;}
