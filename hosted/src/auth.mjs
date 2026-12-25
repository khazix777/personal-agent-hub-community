import {
  generateRegistrationOptions,
  generateAuthenticationOptions,
  verifyRegistrationResponse,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server'
import { decodeAttestationObject, isoBase64URL } from '@simplewebauthn/server/helpers'
import { enrollment, enroll } from './registration.mjs'
import { check, fields, sql, digest, random, encode, limit } from './common.mjs'

const applications = [
  [
    'poker',
    '德州扑克',
    '三间牌室和五人练习桌，与电脑对局。虚拟筹码不能充值或兑换。',
    '/apps/poker/rooms',
    '可玩',
  ],
  ['bridge', '合约桥牌', '选择座位，与电脑搭档完成叫牌、打牌和逐墩复盘。', '/apps/bridge', '可玩'],
  [
    'japanese',
    '日语学习馆',
    '练习日常和技术日语，翻卡、测验和复习错题。',
    '/apps/japanese',
    '可学习',
  ],
].map(([id, name, description, route, status]) => ({ id, name, description, route, status }))
const profile = (username, sessionTag, role) => ({
  username,
  sessionTag,
  role,
  applications,
  permissions: applications.map((a) => a.id).concat(role === 'admin' ? ['community'] : []),
})
const unauthorized = '验证未通过或已过期，请重新登录。'
const cookie = (name, value, age) =>
  '__Host-' + name + '=' + value + '; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=' + age
async function key(request, name) {
  const raw = request.headers
    .get('Cookie')
    ?.split(/;\s*/)
    .find((p) => p.startsWith('__Host-' + name + '='))
    ?.split('=')[1]
  check(raw?.length === 43, 401, unauthorized)
  return digest(raw)
}

export async function identify(request, db, tagRequired = true) {
  const hash = await key(request, 'hub')
  const row = await sql(
    db,
    'SELECT uid,name,tag,role FROM sessions JOIN users ON uid=users.id WHERE disabled=0 AND hash=? AND expires>unixepoch()',
    hash,
  ).first()
  check(row, 401, unauthorized)
  if (tagRequired) check(row.tag === request.headers.get('X-Hub-Session'), 401, unauthorized)
  return { ...row, hash }
}

async function begin(env, body, rpID, ip) {
  const db = env.DB
  fields(body, ['username', 'claim', 'turnstile'])
  let options,
    name = null,
    claim = null
  if (Object.keys(body).length) {
    const signup = await enrollment(env, body, ip, rpID)
    if (signup.sitekey) return Response.json({ sitekey: signup.sitekey }, { status: 428 })
    name = signup.name
    claim = signup.hash
    options = await generateRegistrationOptions({
      rpName: 'Personal Agent Hub',
      rpID,
      userName: name,
      attestationType: 'none',
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    })
  } else options = await generateAuthenticationOptions({ rpID, userVerification: 'required' })
  const token = random()
  await db.batch([
    db.prepare('DELETE FROM challenges WHERE expires<=unixepoch()'),
    db.prepare('DELETE FROM attempts WHERE expires<=unixepoch()'),
    db.prepare('DELETE FROM sessions WHERE expires<=unixepoch()'),
    sql(
      db,
      'INSERT INTO challenges VALUES(?,?,?,?,unixepoch()+180)',
      await digest(token),
      options.challenge,
      name,
      claim,
    ),
  ])
  return Response.json(options, { headers: { 'Set-Cookie': cookie('proof', token, 180) } })
}

async function finish(request, db, body, origin, rpID) {
  fields(body, ['proof'])
  const row = await sql(
    db,
    'DELETE FROM challenges WHERE hash=? AND expires>unixepoch() RETURNING *',
    await key(request, 'proof'),
  ).first()
  const proof = body.proof
  check(row && typeof proof?.id === 'string' && proof.id.length <= 1400, 401, unauthorized)
  const validation = {
    expectedOrigin: origin,
    expectedRPID: rpID,
    expectedChallenge: row.challenge,
    response: proof,
    requireUserVerification: true,
  }
  const token = random(),
    tag = random(),
    hash = await digest(token)
  let uid, write
  if (row.name) {
    let info
    try {
      // Do not resolve third-party attestation trust roots or permit embedded attestations.
      const obj = decodeAttestationObject(isoBase64URL.toBuffer(proof.response.attestationObject))
      if (obj.get('fmt') === 'none')
        info = (await verifyRegistrationResponse(validation)).registrationInfo
    } catch {}
    check(info?.userVerified && info.credential.id === proof.id, 401, unauthorized)
    const cred = info.credential
    uid = crypto.randomUUID()
    write = enroll(db, row, uid, cred, encode(cred.publicKey))
  } else {
    await limit(db, 'account', proof.id, 12, 600)
    const user = await sql(
      db,
      'SELECT * FROM users WHERE credential=? AND disabled=0',
      proof.id,
    ).first()
    check(user, 401, unauthorized)
    let info
    try {
      const answer = await verifyAuthenticationResponse({
        ...validation,
        credential: {
          id: user.credential,
          publicKey: isoBase64URL.toBuffer(user.pub),
          counter: user.counter,
        },
      })
      if (answer.verified) info = answer.authenticationInfo
    } catch {}
    check(info?.userVerified, 401, unauthorized)
    uid = user.id
    write = sql(
      db,
      'UPDATE users SET counter=? WHERE id=? AND counter=? AND disabled=0 AND revision=?',
      info.newCounter,
      uid,
      user.counter,
      user.revision,
    )
  }
  const ttl = 7 * 86400
  const result = await db.batch([
    write,
    sql(
      db,
      `INSERT INTO sessions
    SELECT ?,?,?,unixepoch()+? WHERE changes()=1 AND EXISTS(SELECT 1 FROM users WHERE id=? AND disabled=0)`,
      hash,
      uid,
      tag,
      ttl,
      uid,
    ),
    sql(db, 'SELECT name,role FROM users WHERE id=? AND disabled=0', uid),
  ])
  check(
    result[1].meta.changes === 1,
    409,
    row.name
      ? '注册未完成，名称、名额或认领状态已变化。请重新核对后再试。'
      : '验证已变更，请重新登录。',
  )
  const account = result[2].results[0]
  const headers = new Headers()
  headers.append('Set-Cookie', cookie('hub', token, ttl))
  headers.append('Set-Cookie', cookie('proof', '', 0))
  return Response.json(profile(account.name, tag, account.role), { headers })
}

export async function auth(request, env, path, body) {
  const db = env.DB,
    rpID = new URL(env.ORIGIN).hostname
  if (path === 'session' && !body) {
    const user = await identify(request, db, false)
    return Response.json(profile(user.name, user.tag, user.role))
  }
  if (path === 'logout' && body) {
    fields(body, [])
    const user = await identify(request, db)
    await sql(db, 'DELETE FROM sessions WHERE hash=?', user.hash).run()
    return Response.json({ ok: true }, { headers: { 'Set-Cookie': cookie('hub', '', 0) } })
  }
  check(body && ['begin', 'finish'].includes(path), 404, '无此入口')
  const ip = request.headers.get('CF-Connecting-IP') || 'local'
  await limit(db, 'ip', ip, 40, 600)
  return path === 'begin' ? begin(env, body, rpID, ip) : finish(request, db, body, env.ORIGIN, rpID)
}
