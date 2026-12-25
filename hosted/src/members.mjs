import { check, fields, sql, uuid } from './common.mjs'

// No arbitrary table, user fields, impersonation, role assignment or access to other saves.
export async function members(db, user, path, body) {
  check(user.role === 'admin', 403, '仅社区管理员可操作。')
  const current = `EXISTS(SELECT 1 FROM sessions s JOIN users u ON u.id=s.uid
    WHERE s.hash=? AND u.role='admin' AND u.disabled=0 AND s.expires>unixepoch())`
  if (path === 'community/accounts') {
    fields(body, ['page'])
    check(Number.isSafeInteger(body.page) && body.page >= 0 && body.page <= 100000)
    const [summary, records] = await db.batch([
      sql(
        db,
        `SELECT paused,revision,(SELECT COUNT(*) FROM users) AS total
        FROM registration WHERE id=1 AND ${current}`,
        user.hash,
      ),
      sql(
        db,
        `SELECT id,name,role,disabled,revision FROM users WHERE ${current}
        ORDER BY rowid DESC LIMIT 20 OFFSET ?`,
        user.hash,
        body.page * 20,
      ),
    ])
    check(summary.results.length === 1, 503, '暂时无法确认社区状态，请刷新。')
    return Response.json({ ...summary.results[0], accounts: records.results })
  }
  const revision = body.revision
  check(Number.isSafeInteger(revision) && revision >= 0)
  let update
  if (path === 'community/registration') {
    fields(body, ['paused', 'revision'])
    check(typeof body.paused === 'boolean')
    update = sql(
      db,
      `UPDATE registration SET paused=?,revision=revision+1
      WHERE id=1 AND revision=? AND ${current} RETURNING revision`,
      Number(body.paused),
      revision,
      user.hash,
    )
  } else {
    check(path === 'community/status', 404, '无此入口')
    fields(body, ['id', 'disabled', 'revision'])
    check(uuid(body.id) && typeof body.disabled === 'boolean' && body.id !== user.uid)
    update = sql(
      db,
      `UPDATE users SET disabled=?,revision=revision+1
      WHERE id=? AND role='user' AND revision=? AND ${current} RETURNING revision`,
      Number(body.disabled),
      body.id,
      revision,
      user.hash,
    )
  }
  // D1 change counts include trigger-driven session revocations. Check just the target row.
  const result = await update.first()
  check(result?.revision === revision + 1, 409, '操作未生效，请刷新后核对状态。')
  return Response.json({ ok: true })
}
