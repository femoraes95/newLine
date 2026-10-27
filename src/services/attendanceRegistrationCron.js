const crypto = require('crypto');
const { createVisitor } = require('./idsecure');
const { findSuccessfulRegistration, recordSuccess, recordError } = require('./localControl');
const { acquireRegistrationLock, getIdempotencyTtlMs } = require('./idempotency');
const { addHours, formatSaoPauloDateTime } = require('./saoPauloTime');
const { queryAttendances } = require('./oracleAttendances');

const CRON_INTERVAL_MS = 30 * 1000;

function getField(row, field) {
  return row[field] ?? row[field.toUpperCase()] ?? row[field.toLowerCase()];
}

function createAttendanceRegistrationJob(dependencies = {}) {
  const services = {
    queryAttendances: dependencies.queryAttendances || queryAttendances,
    createVisitor: dependencies.createVisitor || createVisitor,
    findSuccessfulRegistration: dependencies.findSuccessfulRegistration
      || findSuccessfulRegistration,
    recordSuccess: dependencies.recordSuccess || recordSuccess,
    recordError: dependencies.recordError || recordError,
    getIdempotencyTtlMs: dependencies.getIdempotencyTtlMs || getIdempotencyTtlMs,
    now: dependencies.now || (() => new Date()),
    accessHours: dependencies.accessHours || Number.parseInt(process.env.VISITOR_ACCESS_HOURS || '12', 10),
  };
  let running = false;

  async function registerAttendance(row) {
    const name = getField(row, 'name');
    const cardNumber = getField(row, 'cardNumber');
    const doc = getField(row, 'doc');
    const idempotencyKey = cardNumber === undefined || cardNumber === null
      ? `doc:${String(doc).trim().toLowerCase()}`
      : `card:${String(cardNumber).trim().toLowerCase()}`;
    const request = {
      method: 'CRON',
      originalUrl: '/cron/oracle-attendances',
      requestId: crypto.randomUUID(),
      body: { name, cardNumber, doc },
      idsecureControl: {
        operation: 'oracleAttendanceCreateVisitor',
        name,
        cardNumber,
        idempotencyKey,
      },
    };

    const releaseRegistrationLock = await acquireRegistrationLock(idempotencyKey);

    try {
      const previousRegistration = await services.findSuccessfulRegistration(
        idempotencyKey,
        cardNumber,
        services.getIdempotencyTtlMs(),
      );
      if (previousRegistration) {
        return 'duplicate';
      }

      const startedAt = services.now();
      const payload = {
        name,
        doc,
        visitorStartDate: formatSaoPauloDateTime(startedAt),
        visitorEndDate: formatSaoPauloDateTime(addHours(startedAt, services.accessHours)),
        password: '00000',
        password2: '00000',
        personType: 'Visitant',
        personCard: [{
          personId: 0,
          type: 'QRCODE',
          cardNumber,
          readableCode: cardNumber,
        }],
      };
      const result = await services.createVisitor(payload);
      await services.recordSuccess(request, {
        operation: 'oracleAttendanceCreateVisitor',
        name,
        cardNumber,
        idempotencyKey,
        httpStatus: 201,
        message: 'Paciente cadastrado via Oracle com sucesso',
        idsecureResponse: result,
      });
      return 'registered';
    } catch (error) {
      await services.recordError(request, {
        operation: 'oracleAttendanceCreateVisitor',
        name,
        cardNumber,
        idempotencyKey,
        httpStatus: error.response?.status || 500,
        message: error.message,
        idsecureResponse: error.response?.data || null,
      });
      throw error;
    } finally {
      releaseRegistrationLock();
    }
  }

  async function runOnce() {
    if (running) {
      return { skipped: true, reason: 'running' };
    }

    running = true;
    try {
      const attendances = await services.queryAttendances();
      const summary = {
        found: attendances.length,
        registered: 0,
        duplicates: 0,
        failed: 0,
      };

      // Cadastros sequenciais evitam rajadas no iDSecure e preservam a ordem do Oracle.
      // eslint-disable-next-line no-restricted-syntax
      for (const attendance of attendances) {
        try {
          // eslint-disable-next-line no-await-in-loop
          const outcome = await registerAttendance(attendance);
          if (outcome === 'registered') summary.registered += 1;
          if (outcome === 'duplicate') summary.duplicates += 1;
        } catch (error) {
          summary.failed += 1;
          console.error(`[OracleCron] Falha ao cadastrar atendimento: ${error.message}`);
        }
      }

      return summary;
    } finally {
      running = false;
    }
  }

  function start() {
    return setInterval(() => {
      runOnce()
        .then((summary) => console.log('[OracleCron] Ciclo concluído:', summary))
        .catch((error) => console.error(`[OracleCron] Falha na consulta Oracle: ${error.message}`));
    }, CRON_INTERVAL_MS);
  }

  return { runOnce, start };
}

module.exports = {
  CRON_INTERVAL_MS,
  createAttendanceRegistrationJob,
};
