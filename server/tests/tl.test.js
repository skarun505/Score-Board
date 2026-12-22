import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../src/index.js';
import { db, businessDate } from '../src/db.js';

test('Team Leader & Advanced Counselor Features', async (t) => {
  // 1. Login as TL TL001
  const loginRes = await request(app)
    .post('/api/auth/login')
    .send({ employee_code: 'TL001', pin: '111111' })
    .expect(200);

  const tlToken = loginRes.body.token;
  assert.ok(tlToken, 'TL should receive JWT token');
  const tlUser = loginRes.body.user;

  // 2. TL creates a new counselor manually
  const testCode = `TC999_${Date.now().toString().slice(-4)}`;
  const createRes = await request(app)
    .post('/api/tl/counselors')
    .set('Authorization', `Bearer ${tlToken}`)
    .send({
      name: 'Test Manual Counselor',
      employee_code: testCode,
      program_id: tlUser.program_id,
      pin: '111111',
    })
    .expect(201);

  assert.equal(createRes.body.employee_code, testCode);
  const newCounselorId = createRes.body.id;

  // 3. TL edits counselor details
  await request(app)
    .patch(`/api/tl/counselors/${newCounselorId}`)
    .set('Authorization', `Bearer ${tlToken}`)
    .send({ name: 'Updated Manual Counselor' })
    .expect(200);

  const updatedRow = db.prepare('SELECT name FROM users WHERE id = ?').get(newCounselorId);
  assert.equal(updatedRow.name, 'Updated Manual Counselor');

  // 4. Custom count entry: Set count to 3 sales
  const countRes1 = await request(app)
    .post(`/api/tl/counselors/${newCounselorId}/custom-count`)
    .set('Authorization', `Bearer ${tlToken}`)
    .send({ status_code: 'sale_closed', count: 3 })
    .expect(200);

  assert.equal(countRes1.body.new_count, 3);
  assert.equal(countRes1.body.old_count, 0);

  const today = businessDate();
  const salesTodayCount = db.prepare(`
    SELECT COUNT(*) AS c FROM events e JOIN statuses s ON s.id = e.status_id
    WHERE e.telecaller_id = ? AND s.code = 'sale_closed' AND e.business_date = ? AND e.voided = 0
  `).get(newCounselorId, today).c;
  assert.equal(salesTodayCount, 3, 'Event count should match 3');

  // 5. TL Multi-Edit Custom Count & Cross-Day Batch Persistence:
  // TLs can rechange custom count multiple times on the same day
  const countRes2 = await request(app)
    .post(`/api/tl/counselors/${newCounselorId}/custom-count`)
    .set('Authorization', `Bearer ${tlToken}`)
    .send({ status_code: 'sale_closed', count: 4 })
    .expect(200);

  assert.equal(countRes2.body.new_count, 4);
  assert.equal(countRes2.body.old_count, 3);

  // Simulate an older-date event in the active batch and verify GET /api/tl/counselors shows batch-wise total
  db.prepare(`
    UPDATE events SET business_date = '2026-11-01'
    WHERE id = (SELECT id FROM events WHERE telecaller_id = ? AND voided = 0 ORDER BY id ASC LIMIT 1)
  `).run(newCounselorId);

  const counselorsRes = await request(app)
    .get('/api/tl/counselors')
    .set('Authorization', `Bearer ${tlToken}`)
    .expect(200);
  const updatedCounselorCard = counselorsRes.body.find((c) => c.id === newCounselorId);
  assert.equal(updatedCounselorCard.sales_today, 4, 'Active batch sales should include prior business dates');

  // 6. TL Report Summary
  const repRes = await request(app)
    .get('/api/tl/reports/summary')
    .set('Authorization', `Bearer ${tlToken}`)
    .expect(200);

  assert.ok(repRes.body.whatsapp_text.includes('DAILY SALES & FLOOR REPORT'));
  assert.ok(repRes.body.totals !== undefined);

  // 7. TL CSV Export
  const csvRes = await request(app)
    .get(`/api/tl/reports/export.csv?from=${today}&to=${today}`)
    .set('Authorization', `Bearer ${tlToken}`)
    .expect(200);

  assert.ok(csvRes.text.includes('telecaller_name'));

  // 8. Self-Service PIN Change
  await request(app)
    .post('/api/auth/change-pin')
    .set('Authorization', `Bearer ${tlToken}`)
    .send({ current_pin: '111111', new_pin: '222222' })
    .expect(200);

  // Re-verify login with new PIN
  await request(app)
    .post('/api/auth/login')
    .send({ employee_code: 'TL001', pin: '222222' })
    .expect(200);

  // Revert back to 111111 for clean state
  await request(app)
    .post('/api/auth/change-pin')
    .set('Authorization', `Bearer ${tlToken}`)
    .send({ current_pin: '222222', new_pin: '111111' })
    .expect(200);

  // 9. TL-based sales closure sound system
  const soundGet = await request(app)
    .get('/api/tl/sound')
    .set('Authorization', `Bearer ${tlToken}`)
    .expect(200);
  assert.ok(soundGet.body.tl_id);

  // Set built-in sound for this TL
  await request(app)
    .put('/api/tl/sound')
    .set('Authorization', `Bearer ${tlToken}`)
    .send({ sale_sound: 'gong' })
    .expect(200);

  // Verify event creation returns TL's chosen winning sound
  const evRes = await request(app)
    .post('/api/events')
    .set('Authorization', `Bearer ${tlToken}`)
    .send({ telecaller_id: newCounselorId, status_code: 'sale_closed', confirm_duplicate: true })
    .expect(201);
  assert.equal(evRes.body.event.tl.sale_sound, 'gong');

  // Upload custom MP3 audio for this TL
  const fakeMp3 = 'data:audio/mpeg;base64,' + Buffer.from('ID3-test-audio').toString('base64');
  const upRes = await request(app)
    .post('/api/tl/sound/upload')
    .set('Authorization', `Bearer ${tlToken}`)
    .send({ audio: fakeMp3, filename: 'tanmay_win.mp3' })
    .expect(200);
  assert.ok(upRes.body.sound_url.startsWith('/uploads/tl_sound_'));
  assert.equal(upRes.body.sound_name, 'tanmay_win.mp3');

  // Reset custom audio back to floor default
  await request(app)
    .delete('/api/tl/sound/custom')
    .set('Authorization', `Bearer ${tlToken}`)
    .expect(200);

  // 10. TL Program Scoping & New Batch Data Reset
  const tlProgs = await request(app)
    .get('/api/tl/programs')
    .set('Authorization', `Bearer ${tlToken}`)
    .expect(200);
  const tlProgIds = tlProgs.body.map((p) => p.id);
  assert.ok(tlProgIds.includes(tlUser.program_id));

  // Pick a program NOT belonging to TL001
  const otherProg = db.prepare(`
    SELECT id FROM programs WHERE active = 1 AND id NOT IN (${tlProgIds.join(',')}) LIMIT 1
  `).get();
  if (otherProg) {
    const tlBatches = await request(app)
      .get('/api/tl/batches')
      .set('Authorization', `Bearer ${tlToken}`)
      .expect(200);
    assert.ok(!tlBatches.body.some((b) => b.program_id === otherProg.id), 'TL should not see other TL batches');

    await request(app)
      .post('/api/tl/batches')
      .set('Authorization', `Bearer ${tlToken}`)
      .send({ program_id: otherProg.id, name: 'Unauthorized Batch', target: 10 })
      .expect(403);

    await request(app)
      .post(`/api/tl/programs/${otherProg.id}/batch-target`)
      .set('Authorization', `Bearer ${tlToken}`)
      .send({ target: 99 })
      .expect(403);
  }

  // Verify counselor currently has >= 1 sale in current batch
  const beforeReset = await request(app)
    .get('/api/tl/counselors')
    .set('Authorization', `Bearer ${tlToken}`)
    .expect(200);
  const testTcBefore = beforeReset.body.find((c) => c.id === newCounselorId);
  assert.ok(testTcBefore.sales_today >= 1, 'Counselor should have sale before new batch');

  // Create a new active batch for TL001's program -> live TL counters must reset to 0
  const prevActiveBatch = db.prepare('SELECT id FROM batches WHERE program_id = ? AND active = 1').get(tlUser.program_id);
  const newBatchRes = await request(app)
    .post('/api/tl/batches')
    .set('Authorization', `Bearer ${tlToken}`)
    .send({ program_id: tlUser.program_id, name: 'Fresh Reset Batch', target: 40, set_active: true })
    .expect(201);

  const afterReset = await request(app)
    .get('/api/tl/counselors')
    .set('Authorization', `Bearer ${tlToken}`)
    .expect(200);
  const testTcAfter = afterReset.body.find((c) => c.id === newCounselorId);
  assert.equal(testTcAfter.sales_today, 0, 'Counselor sales_today must reset to 0 on new batch');
  assert.equal(testTcAfter.updates_today, 0, 'Counselor updates_today must reset to 0 on new batch');

  // 11. TL can inspect historical batch details & counselor can see batch-wise + historical sales
  if (prevActiveBatch) {
    const histRes = await request(app)
      .get(`/api/tl/batches/${prevActiveBatch.id}/history`)
      .set('Authorization', `Bearer ${tlToken}`)
      .expect(200);
    assert.ok(histRes.body.batch);
    assert.ok(Array.isArray(histRes.body.counselors));
    assert.ok(Array.isArray(histRes.body.events));
    assert.ok(histRes.body.summary.sales >= 1);
  }

  const tcLoginRes = await request(app)
    .post('/api/auth/login')
    .send({ employee_code: testCode, pin: '111111' })
    .expect(200);
  const tcMe = await request(app)
    .get('/api/counselor/me')
    .set('Authorization', `Bearer ${tcLoginRes.body.token}`)
    .expect(200);
  assert.ok(Array.isArray(tcMe.body.batch_history), 'Counselor should receive batch_history');
  assert.ok(tcMe.body.lifetime_stats.total_sales >= 1, 'Counselor should see lifetime_stats');
  assert.ok(Array.isArray(tcMe.body.historical_sales) && tcMe.body.historical_sales.length >= 1, 'Counselor should see historical_sales');

  // 12. TL creates a new program & edits existing batch number/name + target
  const newProgRes = await request(app)
    .post('/api/tl/programs')
    .set('Authorization', `Bearer ${tlToken}`)
    .send({ name: `Test TL Program ${Date.now()}`, batch_name: 'Cohort A', target: 25 })
    .expect(201);
  assert.ok(newProgRes.body.id);

  await request(app)
    .post(`/api/tl/programs/${newProgRes.body.id}/batch-target`)
    .set('Authorization', `Bearer ${tlToken}`)
    .send({ batch_name: 'Batch 102', target: 35 })
    .expect(200);

  const editedBatch = db.prepare('SELECT name, target FROM batches WHERE program_id = ? AND active = 1').get(newProgRes.body.id);
  assert.equal(editedBatch.name, 'Batch 102');
  assert.equal(editedBatch.target, 35);

  // Duplicate batch name for same program must be rejected with 409
  await request(app)
    .post('/api/tl/batches')
    .set('Authorization', `Bearer ${tlToken}`)
    .send({ program_id: newProgRes.body.id, name: 'batch 102', target: 40 })
    .expect(409);

  // TL deletes batch
  await request(app)
    .delete(`/api/tl/batches/${newProgRes.body.batch_id}`)
    .set('Authorization', `Bearer ${tlToken}`)
    .expect(200);
  const deletedBatch = db.prepare('SELECT * FROM batches WHERE id = ?').get(newProgRes.body.batch_id);
  assert.equal(deletedBatch, undefined);

  // TL removes program (deactivates program while preserving row)
  await request(app)
    .delete(`/api/tl/programs/${newProgRes.body.id}`)
    .set('Authorization', `Bearer ${tlToken}`)
    .expect(200);
  const removedProg = db.prepare('SELECT active FROM programs WHERE id = ?').get(newProgRes.body.id);
  assert.equal(removedProg.active, 0);

  // Cleanup created test program & batch
  db.prepare('DELETE FROM batches WHERE program_id = ?').run(newProgRes.body.id);
  db.prepare('DELETE FROM programs WHERE id = ?').run(newProgRes.body.id);

  // Restore previous active batch and cleanup test batch/counselor
  db.prepare('DELETE FROM events WHERE telecaller_id = ?').run(newCounselorId);
  db.prepare('DELETE FROM daily_adjustments WHERE telecaller_id = ?').run(newCounselorId);
  db.prepare('DELETE FROM user_logins WHERE user_id = ?').run(newCounselorId);
  db.prepare('DELETE FROM user_programs WHERE user_id = ?').run(newCounselorId);
  db.prepare('DELETE FROM batches WHERE id = ?').run(newBatchRes.body.batch_id);
  if (prevActiveBatch) {
    db.prepare('UPDATE batches SET active = 1, end_date = NULL WHERE id = ?').run(prevActiveBatch.id);
  }
  db.prepare('DELETE FROM users WHERE id = ?').run(newCounselorId);
});

