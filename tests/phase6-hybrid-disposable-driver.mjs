// Deliberately excluded from test discovery. Run only against an expressly authorized disposable target.
const expectedDatabase = process.env.PHASE6_APPROVED_DISPOSABLE_DATABASE;
const approvedOrder = process.env.PHASE6_ORDER_ID;
const requestJson = process.env.PHASE6_ENGINE_REQUEST_JSON;
const configured = process.env.DATABASE_URL;
if (process.env.NODE_ENV !== 'test' || !expectedDatabase || !approvedOrder || !requestJson || !configured) {
  throw new Error('Set the approved disposable target and synthetic request first.');
}
let uri;
try {
  uri = new URL(configured);
} catch {
  throw new Error('Supply a valid disposable PostgreSQL DSN.');
}
if (!['postgres:', 'postgresql:'].includes(uri.protocol) ||
    !uri.hostname || decodeURIComponent(uri.pathname.slice(1)) !== expectedDatabase) {
  throw new Error('The configured DSN does not match the approved disposable database.');
}
const request = JSON.parse(requestJson);
if (!request?.actor?.id || !request?.command?.type ||
    !Number.isSafeInteger(request.expectedRevision) || typeof request.operationId !== 'string') {
  throw new Error('Supply a valid synthetic engine request.');
}
const { pool } = await import('../shared/db.ts');
try {
  const check = await pool.query('SELECT current_database() AS name');
  if (check.rows[0]?.name !== expectedDatabase) throw new Error('Connected to the wrong database.');
  const { applyHybridDelivery } = await import('../server/hybridDeliveryEngine.ts');
  const result = await applyHybridDelivery(approvedOrder, request);
  console.log(JSON.stringify({
    revision: result.revision,
    route: result.state.route,
    assignmentRevision: result.state.assignmentRevision,
    replayed: result.replayed,
  }));
} catch (error) {
  // Avoid dumping database credentials, request contents or SQL parameters to the console.
  console.error(JSON.stringify({
    status: error.status,
    code: error.code ?? error.cause?.code ?? 'PHASE6_ENGINE_ERROR',
  }));
  process.exitCode = 1;
} finally {
  await pool.end();
}

