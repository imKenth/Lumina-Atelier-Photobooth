import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { buildReportCsv, getReportData } = require('../electron/services/reportService.cjs');

function makePrisma(data, calls = {}) {
  const model = (name) => ({
    findMany: async (query) => {
      calls[name] = query;
      return data[name];
    },
  });
  return {
    customer: model('customers'),
    event: model('events'),
    photoSession: model('sessions'),
    printJob: model('printJobs'),
  };
}

test('operational reports aggregate real records and apply inclusive date filters', async () => {
  const createdAt = new Date(2026, 2, 12, 12);
  const calls = {};
  const report = await getReportData(
    makePrisma({
      customers: [
        {
          id: 1,
          name: 'Avery Guest',
          phone: '555-0100',
          email: 'avery@example.test',
          address: '1 Main Street',
          createdAt,
          _count: { events: 2, sessions: 3 },
        },
      ],
      events: [
        {
          id: 2,
          eventName: 'Spring Gala',
          eventType: 'Wedding',
          customerId: 1,
          customer: { name: 'Avery Guest' },
          eventDate: createdAt,
          location: 'Grand Hall',
          status: 'Completed',
          _count: { sessions: 1 },
        },
      ],
      sessions: [
        {
          id: 3,
          sessionCode: 'SES-0003',
          customer: { name: 'Avery Guest' },
          event: { eventName: 'Spring Gala' },
          template: { name: 'Emerald Grid' },
          startedAt: createdAt,
          sessionStatus: 'Completed',
          photos: [{ id: 1 }, { id: 2 }],
          printJobs: [{ id: 4 }],
        },
      ],
      printJobs: [
        {
          id: 4,
          jobCode: 'PRT-0004',
          session: {
            sessionCode: 'SES-0003',
            customer: { name: 'Avery Guest' },
            event: { eventName: 'Spring Gala' },
          },
          printerName: 'Epson',
          imageFormat: 'image/png',
          paperSize: '4x6',
          copies: 2,
          status: 'Completed',
          createdAt,
          completedAt: createdAt,
        },
        {
          id: 5,
          jobCode: 'PRT-0005',
          session: {},
          printerName: 'Epson',
          paperSize: '4x6',
          copies: 8,
          status: 'Failed',
          createdAt,
        },
        {
          id: 6,
          jobCode: 'PRT-0006',
          session: {},
          printerName: 'Canon',
          paperSize: '5x7',
          copies: 1,
          status: 'Completed',
          createdAt,
        },
      ],
    }, calls),
    { startDate: '2026-03-01', endDate: '2026-03-31' }
  );

  assert.deepEqual(report.summary, {
    totalCustomers: 1,
    totalEvents: 1,
    totalSessions: 1,
    totalPhotos: 2,
    totalPrintJobs: 3,
    completedPrintJobs: 2,
    failedPrintJobs: 1,
    completedCopies: 3,
  });
  assert.equal(report.customers[0].eventCount, 2);
  assert.equal(report.events[0].customerName, 'Avery Guest');
  assert.equal(report.sessions[0].photoCount, 2);
  assert.deepEqual(report.printsByPrinter, [
    { printerName: 'Epson', jobs: 2, completedJobs: 1, copies: 2 },
    { printerName: 'Canon', jobs: 1, completedJobs: 1, copies: 1 },
  ]);
  assert.deepEqual(report.printDates, [
    { date: '2026-03-12', jobs: 3, completedJobs: 2, failedJobs: 1, copies: 3 },
  ]);
  assert.equal(calls.customers.where.createdAt.gte.getHours(), 0);
  assert.equal(calls.customers.where.createdAt.lte.getHours(), 23);
  assert.deepEqual(Object.keys(report.summary).filter((key) => /payment|revenue|balance|sales/i.test(key)), []);
});

test('operational report CSV escapes user data and includes required sections', async () => {
  const report = await getReportData(
    makePrisma({
      customers: [
        {
          id: 1,
          name: 'Avery, "Guest"',
          phone: null,
          email: 'avery@example.test',
          address: '1 Main Street',
          createdAt: new Date(2026, 2, 12),
          _count: { events: 1, sessions: 1 },
        },
      ],
      events: [],
      sessions: [],
      printJobs: [],
    })
  );

  const csv = buildReportCsv(report);
  assert.match(csv, /"Avery, ""Guest"""/);
  for (const section of ['CUSTOMERS', 'EVENTS', 'PHOTO SESSIONS', 'PRINT JOBS', 'PRINT USAGE BY PRINTER']) {
    assert.ok(csv.includes(section), `CSV is missing ${section}`);
  }
  assert.doesNotMatch(csv, /revenue|payment|balance|sales/i);
});
