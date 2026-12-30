import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { begin, execute } from '../../src/modules/ebbwatch/battle.ts'
import { parse, replay } from '../../src/modules/ebbwatch/progress.ts'
import { campaign } from './routes.mjs'

// Freeze the v1 wire format and state independently of future profile defaults.
// Only the original fields participate, including every pre-action unit snapshot.
function profile(chapter) {
  const { gear, talents } = campaign[chapter]
  return { version: 1, medals: Array.from({ length: 6 }, (_, i) => i < chapter ? 2 : 0),
    chapter, gear: [...gear], talents: [...talents], orders: [], reduced: false }
}
function unit(u) {
  return [u.id, u.role, u.pos, u.hp, u.max, u.done, u.brace, u.mark, u.root,
    u.atk, u.armor, u.reach, u.stride, u.talent, u.cool]
}
function state(b) {
  return [b.chapter, b.round, b.pending, b.held, b.seals, b.events, b.result, b.units.map(unit)]
}
function digest(b, frames) {
  const steps = frames.map(({ units, motion: m }) =>
    [units.map(unit), m.id, m.path, m.target, m.value, m.skill])
  return createHash('sha256').update(JSON.stringify([state(b), steps])).digest('base64url').slice(0, 16)
}

// Release v1. Each 96-bit checksum covers the restored state and that input's
// ordered animation frames. The first entry in each route is the empty prefix.
// A defender digit encodes a single brace by that hero, not a generated AI move.
const golden = [
  { defenders: '012012012012012012010100', won: [
    'M6ikqbe-Nr6hgBzZ 99DjmSYdOB1xqGx2 jgpRi8lQ4TFL9fFD q-RMN4s7IOcZapdu 33iCdEDaof26GXDN Li6Cyw0hAhyJJNND',
    'KFG9lkJfhjVUcQON eUjNWSG-0czB5sXj DvvHnq1ndJr_TJIm jJIdim2YF2dhvO4G YNS6jqq2XZFrcZZo cK6OZxR6skvnA5l1',
  ], lost: [
    'M6ikqbe-Nr6hgBzZ Y4U4SWzS9R6_dGRy CFxZ5hP_RkgUpyXB iy7Q1EPc8DKXueHn LynWR635taPl4w7z wQMCy5XcZUsjKUjK',
    'PmKO2LPxcvU7Y8yw q0DV1IQ0EeUuiN3B vp7KFxEnNcZ8xNVI YD1Q8UxrjpgC-D3V vEy_iPRhE4BKWcSG f3DbSqpkFLR2egZf',
    'sP8zrerQEXxUBiVg y4lKdCzsZ_vKJ_xH DhMTR-J3dJu-1R2X pcodQHNxJeyGySQq gDg8Osl9j7WB8_Db 3fhF95KWfy-aHL82',
    'E9Iyqw7oNUfi9asE jJDQd6QN9JJoV76s SNpfx5UzRu1pSa0c tkK-HOhob1TpxqWH mryezU12fqdvung6 YlJ9PCtzQE3FVDvD',
    'hQFgr6K7sBXJ9CDm',
  ] },
  { defenders: '012012012012012012012012012012', won: [
    'taGfH3QKU6aE93ms EEDpwl6aGFEe7OO0 MemPIsfUOdkEEhmF j1dPkvLdZx59tYK9 vpUmOttLQBhRtvn5 2CljEiNEIGVl68ss',
    '3zOxfKFFMR4vnbnP 9wZuiddaWEMYDqSj y2lbbP_YT8xcd-pr AIxbiIpRugZy8RTF kCt-uiDT-R_SGmza E8qwqq4L9Dy5LuzW',
    'JvHx6_sy-4K_J4xU HbD9-S3Ymo03pVjY ZYzYzq_V_H9mnrta',
  ], lost: [
    'taGfH3QKU6aE93ms _uB3LIG4GdDs9TaT wXXAluydMTdw7vbj S9IqnX_-Ci89TlIh E6d222-6WZ7VtEZX l3jVvsdP_1eRjLpq',
    'ikXCH4483v2xArUP eTxUieDOnij0uM2c MPqtyNsLZJguAf1U riMTZB749yyyHC50 OCGuhpXyg9Jr4FTF 7PWaycl-_Cr18Ta4',
    'iFl5CLiq-9Z988qK 6j-riHmz-OguO0RV rPYIXCrfMq_7C6Uc arQbqv3xuXtcmWr9 mU6cN31J-knmiquN bcbv6EqHfFgBpxse',
    'ZG86O6iCL-iWXTWg pvghxtpTefFBxXGW OchwC6wlrmFP7eVi zFYSbtn4j3ifMrP0 mrwJWOOsTiUT4h2x tyZYOI97DKYWYA_-',
    '9TCqaHpXZ51ZF3Ab bJAXVoFv7dAtyLlp 8-re8F86dqdhC9Lh _Dc6rGlw7KSMb5Em iAop6mpyp1us47iq nNY3fmUSBezNSMmm',
    'Qabp0aKUSLMF-4oV',
  ] },
  { defenders: '012012012012012020202', won: [
    'rkRyxuVJZuMb5fgN Z7OGmx0vwKUsQfEd 5zEpIDemmOU2OrVc uK-7rhSJX6vyzszC MLZ-vIM6q3aoylCs goqMtLxZ0pcrjYHf',
    'b-sBSe-N4sUQpVYR mpiuCF_hoC9XCFhl XgPE0oaR0ePQlAG0 0-kVlllAXfpqNlvT RBFHSuIKZ7N9GzPi yZ_AhF9Ibdr4keUF',
    'oy0LqwvV6q2-lAYG',
  ], lost: [
    'rkRyxuVJZuMb5fgN zs-v_SPnKawkpgtt Y3oE710v4pXhZVfB T12Ebzvhl7cfRqN0 kjThTKfyivQsz9mK H8qxmTXhJL_z2mRA',
    'UAjuy-odXMcPkc6K gABBiTa_oy_SFwK8 9kd2R7OTLTdwD7uF lZMvax9lItIxh4XQ lJ-ta54OeB-1l-L8 Gqer1h2E4GOLWX23',
    'HbEFe_uf3Xh8mpq5 pncJVC2PpARSMjIk U-8VXHipfbNjo3zx c11HFKC9ZW2muE_a afyrG3S2RSPAAlWD 45MEoTe0z52cL0DB',
    '7KtK-w7-gUsjJDJg y9UQSQM9QE7H4OtQ M9QohBDLqZYkA2N2 9NKfUtCa9DpOW5Ee',
  ] },
  { defenders: '012012012012012012', won: [
    '6rzgQOuEdwpTt11v dFEDRZUneFR6UnOR bcJ_Pl8oGZD9a0Ic -xbmbcn7I8leqXiI MTfItdn9_CTlxGqz L3li6e0GLCqG95mw',
    'beu6AA5XnJ7zSFHE Ok4hmNKnIDarex9m zW7iabLkqmqGxeHr fUDL7ektdrMts7HO 5zrlFW5Yy2So86RE W2MLZ6iwElDcHmYI',
    'jUhool6Geul5-RQX 61Id5QeDOMiZd8Va WUC7MS4vJo_q7UPi FsoZ5bP9I675aeRX SLHSgKUfzu0pidZi OL3wQAavT8hwGveJ',
    'M-yaiMYsLV85gY8Q R9GArUJY7rRcS-qW fS6Ij4CjwSagdmsM D9MHZqxJ3B_oc-H2 FZuUbpZiLcLvep3W eCbHcPuWOZNJ1riD',
    'GvZvBSkyCYZCGeAG IUP39kx-kszMJ0SE sSE9LQVwRt7983b1 T77d_8yY6o009LMR 4ze9QZkOXXARdmk3',
  ], lost: [
    '6rzgQOuEdwpTt11v wRtdthDxcxvcKdVp RVZC13BvrfrI-vJD it12Xz5mhgQXGgjQ hinyrqZN4hIQDAq6 5jVZUkdHh2wzTl3w',
    'Vvgopj44u_YXq3LF z9sizvqb882PHtvj mVEwUPakWNxo0RWZ D5fb9ugSe1XPyinf hRdz2_r0jqdLJzAl vXx8rjjkfL6SGTGW',
    'tyzIoIfg43FuqbWB lJ4aCv8Z-E5SvWKb edU1Ivbt7YRVJN0B 10wzdSZpUYox_KO5 SQHMPrvkLdDr61m3 UcKZuUYZXFrYDa_c',
    '-mFHvESynqOeQqWy',
  ] },
  { defenders: '012012012012022', won: [
    'VRngrDB85UBrSWNQ pBfIZ-rQHEEDlwc7 ww548RlH-BXjtdF0 Higs6fhuBZCAfqmI vEPBfUpRITKnt-eo oWyUYY1T0Tjrg9Nd',
    'uLj142YZAD4q1cCq 7LeLPQhWuePbTVim BneK7vyy1ZOJbn9Q 4-SEP8D2kQa_1yUH 4JcVpvGI3Tjn1iUn 30qtbub5c5H1Zrhp',
    'y5rShBbP25znB9Ok VWxjDS1bUXW2NtnN 51kkK2liLxSxeVsQ WI8GLUGTAdwZg9Kn fpoIn6IEDaYwnUlr 2wUyLFlG4vvlcfhV',
    'j3ji6RoTHO6z_SDe OaQe9cIGpLGJLaup o02XI-1EDTFS8_t_ OoqsWwggC7AryFql czFY7Vh9cs_2c5rO IWHYl0irTN8U32OS',
    'NaNYhNPLzYo814qc fflR5N_8_RI2_aCz d8EpojmT4j_odC7V Rde-xyrZAtU9vuZ3 GYX8K0ROQfxAe1Qq',
  ], lost: [
    'VRngrDB85UBrSWNQ ZiTpEOhBaeU-SerY AHKKmcnJyF0w9Nsp ZJazPPQauveOeV9u RacdohrkVIuIEXN8 lzhxnn-X6zVUm8Xn',
    'JDjyWM7IbpQ8Uua1 i1O0jM6LeKUdA8WZ P22ZtpKt0_Hk7of2 zw7Qq9QrebmO4XxQ k5QBUw4Wenw0FeZH xqIWRFeJJJOHRkJD',
    '4jYVSSMFlnOgUo2J 6vaZDHzXGMVwiP2v 6lTfWhYHGi1Xzb8i a_KHIuxjV2DIrieb',
  ] },
  { defenders: '012012012020200', won: [
    'wfB0BcP3XPULsp1z iNzy0WXqc8YFVT29 wjcrmAYBHqDvjfHR qbX6BRuxwG3ktp3c xumG3bLKYxtnSYFw SlDU1eZtoIh0229t',
    'zd8M_zyb0vmIDGjW MKp87-gGB1q2K8Tc Tz-rmWpXLguFPsce RKL43qU0Qi2BvCN9 hfirEQ_S2G6dvTYT Usd97N14rOCJ0YeP',
    '4HIdFt6MQerbvgay 2Qqy6Ow8cJl1wxY1 rDgIFVzXjYthfkAv 41rRGg27Yno0dby1 TZKYg7ZqPcXSk4eu MM2et2UEvX4MNrQA',
    'CLhgG2Luwccppeid CHcxPZZJCWw2-XRT PdjxYWpetwWnn1B0 el1dzRlTE95PtbRn uI5euWUZfMjgRN3H cxN--WkI8HtoNJx9',
    'ZC647e8-j-ylVIvG vfzjErAiuanYK6sJ g9BBtHn7TiVrCJSg e3o3v9mj2cZIOgQs tHipCjRfrwU8A3EJ br0x8u68JfbR4jfH',
    'WbY368O4uaZ7SuFO BAxMmWlCz6GwwjVe Ek5KYMRavHEzpaqk ABitNpiakBUdeK68 6EsaltyHhyZz6FHx I_kmFn2KMxdRorqI',
    'v1UMZCAHhO3XPc1V HcjJXjZk1ISnIB3z t5tJOzP53N6wT9KG D-HG7GMusPkNb_wn rJgEw04RuiYkFiAV oace9mElu2zK34XD',
    'mUHMlrPeAknXEJuv fDpNB-4mA86VuoHm 2txCZ5w3xuRQYjGB QMzSRUA4QcGU1uHx lxTlPS4luRuKjodN pAb-o4LpLj5Yusgy',
    'ZM4CfVn3DjHUBRnr iBY45NGiaKiNKeO4 N9qvAb7nbQTKt7_J',
  ], lost: [
    'wfB0BcP3XPULsp1z 7U_cwBrPi84Ane6R YfAVLFUS99v5UUvF QE0YiVUTibQdYRL0 K2s-7XM9hRfEWGqg wnRfa-J-nF8UWo5T',
    '0F6Iwilbowtgxyfd 2I0nO8JpFEc4Z6cx XUpEMf-LNy3gh0JA Nby8Jk6PAZyoZZxn ypflqoz36oKoyMmR 4E4T15RY4StHT2Rx',
    'u7cG8zD41-OUD7IH 90PK-umztH7n6F8s qFo1IZSbsWqiEnrR Aah0gne1y_BTmfW2',
  ] },
]

for (const [chapter, recorded] of golden.entries()) {
  for (const outcome of ['won', 'lost']) {
    test(`v1 第 ${chapter+1} 章 · ${outcome} 全前缀、敌方顺序与重开`, () => {
      const start = profile(chapter)
      const orders = outcome === 'won' ? campaign[chapter].orders :
        [...recorded.defenders].map(id => Number(id)*10000 + 4000)
      const expected = recorded[outcome].join(' ').split(' ')
      assert.equal(expected.length, orders.length+1)
      const battle = begin(chapter, start)
      let replies = 0
      for (let n = 0; n <= orders.length; n++) {
        const frames = []
        const prefix = orders.slice(0, n)
        const label = '前缀 ' + n + ' · ' + prefix.join(' ')
        if (n) {
          execute(battle, orders[n-1], frames)
          const actors = frames.map(f => f.motion.id)
          assert.equal(actors[0], Math.floor(orders[n-1]/10000), label)
          for (let i = 1; i < actors.length; i++) {
            assert.ok(actors[i] >= 3 && actors[i] >= actors[i-1], label)
            replies++
          }
        }
        const restored = replay(parse(JSON.parse(JSON.stringify({ ...start, orders: prefix }))))
        assert.deepEqual(state(restored), state(battle), label)
        assert.equal(digest(restored, frames), expected[n], label)
      }
      assert.ok(replies > 0)
      assert.equal(battle.result, outcome)
      assert.throws(() => parse({ ...start, orders: [...orders, 4000] }))
      const restarted = replay(parse({ ...start, orders: [] }))
      assert.equal(digest(restarted, []), expected[0])
    })
  }
}

test('v1 存档拒绝锁定章节、非法配装、越界输入及未结算移动换人', () => {
  const base = profile(0)
  for (const patch of [
    { chapter: 1 }, { medals: [0, 2, 0, 0, 0, 0] }, { gear: [3, 1, 0] },
    { talents: [4, 0, 0] }, { orders: [99999] }, { orders: [1040.5] },
    { orders: [1040, 14000] }, { orders: [1040, 1039] }, { orders: [4000, 4000] },
    { chapter: -1, orders: [4000] }, { orders: Array(145).fill(4000) },
  ]) assert.throws(() => parse({ ...base, ...patch }), JSON.stringify(patch))
})
