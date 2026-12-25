// Run privately on a trusted terminal. Only digest-based SQL goes to D1.
import { random, digest } from './src/common.mjs'
const args = process.argv.slice(2)
if (args.length && (args.length !== 1 || args[0] !== '--shared')) throw Error('仅支持 --shared')
const code = random()
const hash = await digest(code)
if (args.length) {
  console.log('共享邀请码（7 天，最多 20 个新账号）', code)
  console.log(`INSERT INTO shared_invitations(hash,expires) VALUES ('${hash}',unixepoch()+604800);`)
  console.log(`UPDATE shared_invitations SET revoked=1 WHERE hash='${hash}';`)
} else {
  console.log('一次性邀请码（48 小时有效）', code)
  console.log(`INSERT INTO invitations VALUES ('${hash}',unixepoch()+172800);`)
}
