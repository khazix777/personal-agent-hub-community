// Only the hash goes to D1. Send the code to one friend privately.
import { random, digest } from './src/common.mjs'
const code = random()
console.log('一次性邀请码（48 小时有效）', code)
console.log("INSERT INTO invitations VALUES ('" + (await digest(code)) + "',unixepoch()+172800);")
