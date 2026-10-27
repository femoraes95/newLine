const test = require('node:test');
const assert = require('node:assert/strict');

const { createAttendanceRegistrationJob } = require('../src/services/attendanceRegistrationCron');

test('registers each Oracle attendance as a QR visitor and skips an already registered card', async () => {
  const visitorPayloads = [];
  const successes = [];
  const job = createAttendanceRegistrationJob({
    queryAttendances: async () => ([
      { NAME: 'PAC- Ana', CARDNUMBER: 123, DOC: 456 },
      { NAME: 'PAC- Bruno', CARDNUMBER: 789, DOC: 987 },
    ]),
    createVisitor: async (payload) => { visitorPayloads.push(payload); return { id: payload.personCard[0].cardNumber }; },
    findSuccessfulRegistration: async (_key, cardNumber) => (cardNumber === 789 ? { cardNumber } : null),
    recordSuccess: async (_request, details) => { successes.push(details); },
    recordError: async () => {},
    getIdempotencyTtlMs: () => 60000,
    now: () => new Date('2026-10-27T15:00:00Z'),
    accessHours: 12,
  });

  const result = await job.runOnce();

  assert.deepEqual(result, { found: 2, registered: 1, duplicates: 1, failed: 0 });
  assert.equal(visitorPayloads.length, 1);
  assert.equal(visitorPayloads[0].name, 'PAC- Ana');
  assert.equal(visitorPayloads[0].personType, 'Visitant');
  assert.deepEqual(visitorPayloads[0].personCard, [{
    personId: 0,
    type: 'QRCODE',
    cardNumber: 123,
    readableCode: 123,
  }]);
  assert.equal(successes[0].operation, 'oracleAttendanceCreateVisitor');
});

test('does not run a second cycle while the first Oracle query is pending', async () => {
  let releaseQuery;
  const pendingQuery = new Promise((resolve) => { releaseQuery = resolve; });
  const job = createAttendanceRegistrationJob({
    queryAttendances: async () => pendingQuery,
    createVisitor: async () => ({}),
    findSuccessfulRegistration: async () => null,
    recordSuccess: async () => {},
    recordError: async () => {},
    getIdempotencyTtlMs: () => 60000,
  });

  const firstCycle = job.runOnce();
  const secondResult = await job.runOnce();
  releaseQuery([]);

  assert.deepEqual(secondResult, { skipped: true, reason: 'running' });
  assert.deepEqual(await firstCycle, { found: 0, registered: 0, duplicates: 0, failed: 0 });
});

test('serializes equal cards across jobs so only one visitor is created', async () => {
  let registered = false;
  let visitorCalls = 0;
  const dependencies = {
    queryAttendances: async () => ([{ NAME: 'PAC- Ana', CARDNUMBER: 123, DOC: 456 }]),
    createVisitor: async () => { visitorCalls += 1; registered = true; return { id: 1 }; },
    findSuccessfulRegistration: async () => (registered ? { cardNumber: 123 } : null),
    recordSuccess: async () => {},
    recordError: async () => {},
    getIdempotencyTtlMs: () => 60000,
  };

  const firstJob = createAttendanceRegistrationJob(dependencies);
  const secondJob = createAttendanceRegistrationJob(dependencies);
  const [first, second] = await Promise.all([firstJob.runOnce(), secondJob.runOnce()]);

  assert.equal(visitorCalls, 1);
  assert.equal(first.registered + second.registered, 1);
  assert.equal(first.duplicates + second.duplicates, 1);
});
