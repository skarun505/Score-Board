import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import bcrypt from 'bcryptjs';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-incentives';

const { db } = await import('../src/db.js');
const { app } = await import('../src/index.js');
const {
  SLAB_PRESETS,
  calculateProgressiveIncentive,
  calculateProgressiveIncentiveWithSources,
  resolvePresetKeyForProgram,
  seedDefaultIncentiveSlabs,
} = await import('../src/services/incentives.js');

test('Progressive marginal incentive calculation matches exact slab math & 60/40 partner split', () => {
  const nonDip = SLAB_PRESETS.non_diploma_99k.slabs;
  assert.equal(calculateProgressiveIncentive(8, nonDip).estimated_max_amount, 0);
  assert.equal(calculateProgressiveIncentive(11, nonDip).estimated_max_amount, 2250); // 3 * 750
  assert.equal(calculateProgressiveIncentive(14, nonDip).estimated_max_amount, 5250); // 2250 + 3 * 1000
  assert.equal(calculateProgressiveIncentive(18, nonDip).estimated_max_amount, 11750); // 2250 + 3000 + 4500 + 2000

  // 60/40 split: 8 NIL + 9th direct (750) + 10th partner (60% of 750 = 450, partner 300) + 11th direct (750) = 1950 net, 300 partner, 2250 max
  const mixedEvents = [
    ...Array.from({ length: 8 }, () => ({ lead_source: 'direct' })),
    { lead_source: 'direct' },
    { lead_source: 'channel_partner' },
    { lead_source: 'direct' },
  ];
  const splitRes = calculateProgressiveIncentiveWithSources(mixedEvents, nonDip);
  assert.equal(splitRes.estimated_max_amount, 2250);
  assert.equal(splitRes.estimated_net_amount, 1950);
  assert.equal(splitRes.partner_share_amount, 300);
  assert.equal(splitRes.direct_sales, 10);
  assert.equal(splitRes.channel_partner_sales, 1);

  const ins = SLAB_PRESETS.insurance_nbfc.slabs;
  assert.equal(calculateProgressiveIncentive(6, ins).estimated_max_amount, 0);
  assert.equal(calculateProgressiveIncentive(7, ins).estimated_max_amount, 900);
  assert.equal(calculateProgressiveIncentive(10, ins).estimated_max_amount, 3900); // 3*900 + 1*1200

  assert.equal(resolvePresetKeyForProgram('IDFC Emerging'), 'diploma_ai_pgd');
  assert.equal(resolvePresetKeyForProgram('ABYBP'), 'diploma_ai_pgd');
  assert.equal(resolvePresetKeyForProgram('ABC DM'), 'insurance_nbfc');
  assert.equal(resolvePresetKeyForProgram('ABC BANCA'), 'insurance_nbfc');
  assert.equal(resolvePresetKeyForProgram('Bandhan'), 'non_diploma_99k');
});

test('Finance portal enforces strict Admin & Finance access and supports bulk payouts + counselor incentives', async () => {
  seedDefaultIncentiveSlabs();

  const pinHash = bcrypt.hashSync('111111', 10);
  const finCode = `FIN_TEST_${Date.now()}`;
  const finRes = db.prepare(`
    INSERT INTO users (name, role, employee_code, pin_hash, active)
    VALUES ('Finance Tester', 'finance', ?, ?, 1)
  `).run(finCode, pinHash);
  const finId = Number(finRes.lastInsertRowid);

  const tlUser = db.prepare("SELECT * FROM users WHERE role = 'tl' AND active = 1 LIMIT 1").get();
  const tcUser = db.prepare("SELECT * FROM users WHERE role = 'telecaller' AND active = 1 LIMIT 1").get();

  const [finLogin, tlLogin, tcLogin] = await Promise.all([
    request(app).post('/api/auth/login').send({ employee_code: finCode, pin: '111111' }).expect(200),
    request(app).post('/api/auth/login').send({ employee_code: tlUser.employee_code, pin: '111111' }),
    request(app).post('/api/auth/login').send({ employee_code: tcUser.employee_code, pin: '111111' }),
  ]);

  const finToken = finLogin.body.token;
  assert.equal(finLogin.body.user.role, 'finance');

  // Strict RBAC: TL & Counselor must get 403 on /api/finance/*
  if (tlLogin.status === 200) {
    await request(app)
      .get('/api/finance/overview')
      .set('Authorization', `Bearer ${tlLogin.body.token}`)
      .expect(403);
  }
  if (tcLogin.status === 200) {
    await request(app)
      .get('/api/finance/overview')
      .set('Authorization', `Bearer ${tcLogin.body.token}`)
      .expect(403);
  }

  // Finance can access overview and slabs
  const ovRes = await request(app)
    .get('/api/finance/overview')
    .set('Authorization', `Bearer ${finToken}`)
    .expect(200);
  assert.ok(Array.isArray(ovRes.body.rows));
  assert.ok(ovRes.body.rows.length > 0);

  const targetRow = ovRes.body.rows[0];
  const bulkRes = await request(app)
    .post('/api/finance/payouts/bulk')
    .set('Authorization', `Bearer ${finToken}`)
    .send({
      items: [
        {
          batch_id: targetRow.batch_id,
          telecaller_id: targetRow.telecaller_id,
          program_id: targetRow.program_id,
          verified_sales: 10,
          channel_partner_sales: 2,
          channel_deduction: 600,
          final_actual_amount: 3300,
          status: 'verified',
          remarks: 'Test reconciliation',
        },
      ],
    })
    .expect(200);
  assert.equal(bulkRes.body.updated_count, 1);

  // CSV export works
  const csvRes = await request(app)
    .get('/api/finance/export.csv')
    .set('Authorization', `Bearer ${finToken}`)
    .expect(200);
  assert.match(csvRes.text, /Employee Code/);
  assert.match(csvRes.text, /3300/);

  // Cleanup test finance user & test payout
  db.prepare('DELETE FROM incentive_payouts WHERE updated_by = ?').run(finId);
  db.prepare('DELETE FROM user_logins WHERE user_id = ?').run(finId);
  db.prepare('DELETE FROM audit_log WHERE actor_id = ?').run(finId);
  db.prepare('DELETE FROM users WHERE id = ?').run(finId);
});
