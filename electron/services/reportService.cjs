function parseDateOnly(value, boundary) {
  if (!value) return null;
  const text = String(value).slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) throw new Error(`Invalid date filter: ${value}`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date =
    boundary === 'end'
      ? new Date(year, month - 1, day, 23, 59, 59, 999)
      : new Date(year, month - 1, day, 0, 0, 0, 0);
  if (
    Number.isNaN(date.getTime()) ||
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    throw new Error(`Invalid date filter: ${value}`);
  }
  return date;
}

function dateKey(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (part) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function normalizeRange(filter = {}) {
  const startDate = parseDateOnly(filter.startDate, 'start');
  const endDate = parseDateOnly(filter.endDate, 'end');
  if (startDate && endDate && startDate.getTime() > endDate.getTime()) {
    throw new Error('Start date cannot be after the end date.');
  }
  const dateRange = {};
  if (startDate) dateRange.gte = startDate;
  if (endDate) dateRange.lte = endDate;
  return {
    startDate,
    endDate,
    filtered: Boolean(startDate || endDate),
    dateRange,
  };
}

function makeCsvCell(value) {
  if (value === null || value === undefined) return '';
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function makeCsvRow(values) {
  return values.map(makeCsvCell).join(',');
}

async function getReportData(prisma, filter = {}) {
  const range = normalizeRange(filter);
  const createdRange = range.filtered ? { createdAt: range.dateRange } : {};
  const eventRange = range.filtered ? { eventDate: range.dateRange } : {};
  const sessionRange = range.filtered ? { startedAt: range.dateRange } : {};
  const printRange = range.filtered ? { createdAt: range.dateRange } : {};

  const [customers, events, sessions, printJobs] = await Promise.all([
    prisma.customer.findMany({
      where: createdRange,
      orderBy: { createdAt: 'desc' },
      include: { _count: { select: { events: true, sessions: true } } },
    }),
    prisma.event.findMany({
      where: eventRange,
      orderBy: { eventDate: 'desc' },
      include: {
        customer: { select: { id: true, name: true, email: true, phone: true } },
        _count: { select: { sessions: true } },
      },
    }),
    prisma.photoSession.findMany({
      where: sessionRange,
      orderBy: { startedAt: 'desc' },
      include: {
        customer: { select: { id: true, name: true } },
        event: { select: { id: true, eventName: true } },
        template: { select: { id: true, name: true } },
        photos: { select: { id: true } },
        printJobs: { select: { id: true } },
      },
    }),
    prisma.printJob.findMany({
      where: printRange,
      orderBy: { createdAt: 'asc' },
      include: {
        session: {
          include: {
            customer: { select: { id: true, name: true } },
            event: { select: { id: true, eventName: true } },
          },
        },
      },
    }),
  ]);

  const completedPrintJobs = printJobs.filter((job) => job.status === 'Completed');
  const failedPrintJobs = printJobs.filter((job) => job.status === 'Failed');
  const printUsage = new Map();
  const printDates = new Map();
  for (const job of printJobs) {
    const printerName = job.printerName || 'Unknown printer';
    const usage = printUsage.get(printerName) || { printerName, jobs: 0, completedJobs: 0, copies: 0 };
    usage.jobs += 1;
    if (job.status === 'Completed') {
      usage.completedJobs += 1;
      usage.copies += Number(job.copies || 0);
    }
    printUsage.set(printerName, usage);

    const date = dateKey(job.createdAt);
    const daily = printDates.get(date) || { date, jobs: 0, completedJobs: 0, failedJobs: 0, copies: 0 };
    daily.jobs += 1;
    if (job.status === 'Completed') {
      daily.completedJobs += 1;
      daily.copies += Number(job.copies || 0);
    }
    if (job.status === 'Failed') daily.failedJobs += 1;
    printDates.set(date, daily);
  }

  return {
    generatedAt: new Date().toISOString(),
    range: {
      startDate: range.startDate ? dateKey(range.startDate) : null,
      endDate: range.endDate ? dateKey(range.endDate) : null,
      filtered: range.filtered,
    },
    summary: {
      totalCustomers: customers.length,
      totalEvents: events.length,
      totalSessions: sessions.length,
      totalPhotos: sessions.reduce((sum, session) => sum + session.photos.length, 0),
      totalPrintJobs: printJobs.length,
      completedPrintJobs: completedPrintJobs.length,
      failedPrintJobs: failedPrintJobs.length,
      completedCopies: completedPrintJobs.reduce((sum, job) => sum + Number(job.copies || 0), 0),
    },
    customers: customers.map((customer) => ({
      id: customer.id,
      name: customer.name,
      phone: customer.phone,
      email: customer.email,
      address: customer.address,
      eventCount: customer._count.events,
      sessionCount: customer._count.sessions,
      createdAt: customer.createdAt,
    })),
    events: events.map((event) => ({
      id: event.id,
      eventName: event.eventName,
      eventType: event.eventType,
      customerName: event.customer?.name || '',
      customerId: event.customerId,
      eventDate: event.eventDate,
      location: event.location,
      status: event.status,
      sessionCount: event._count.sessions,
    })),
    sessions: sessions.map((session) => ({
      id: session.id,
      sessionCode: session.sessionCode,
      customerName: session.customer?.name || '',
      eventName: session.event?.eventName || '',
      templateName: session.template?.name || '',
      sessionDate: session.startedAt,
      photoCount: session.photos.length,
      status: session.sessionStatus,
      printJobCount: session.printJobs.length,
    })),
    printJobs: printJobs.map((job) => ({
      id: job.id,
      jobCode: job.jobCode,
      customerName: job.session?.customer?.name || '',
      eventName: job.session?.event?.eventName || '',
      sessionCode: job.session?.sessionCode || '',
      printerName: job.printerName,
      imageFormat: job.imageFormat || '',
      paperSize: job.paperSize,
      copies: job.copies,
      status: job.status,
      errorMessage: job.errorMessage,
      createdAt: job.createdAt,
      completedAt: job.completedAt,
    })),
    printsByPrinter: Array.from(printUsage.values()).sort((a, b) => b.jobs - a.jobs),
    printDates: Array.from(printDates.values()).sort((a, b) => a.date.localeCompare(b.date)),
  };
}

function buildReportCsv(report, businessName = 'Lumina Atelier Photobooth') {
  if (!report || !report.summary) throw new Error('Report data is required to build a CSV export.');
  const lines = [];
  const add = (...values) => lines.push(makeCsvRow(values));
  const blank = () => lines.push('');
  add(businessName, 'Operational Report');
  add('Generated', report.generatedAt);
  add('Date Range', report.range?.filtered ? `${report.range.startDate || ''} to ${report.range.endDate || ''}` : 'All dates');
  blank();

  add('CUSTOMERS');
  add('ID', 'Customer', 'Phone', 'Email', 'Address', 'Events', 'Photo Sessions', 'Registered');
  for (const row of report.customers || []) {
    add(row.id, row.name, row.phone, row.email, row.address, row.eventCount, row.sessionCount, row.createdAt);
  }
  blank();

  add('EVENTS');
  add('ID', 'Event', 'Type', 'Customer', 'Date', 'Location', 'Status', 'Photo Sessions');
  for (const row of report.events || []) {
    add(row.id, row.eventName, row.eventType, row.customerName, row.eventDate, row.location, row.status, row.sessionCount);
  }
  blank();

  add('PHOTO SESSIONS');
  add('ID', 'Session', 'Customer', 'Event', 'Template', 'Date', 'Photos', 'Status');
  for (const row of report.sessions || []) {
    add(row.id, row.sessionCode, row.customerName, row.eventName, row.templateName, row.sessionDate, row.photoCount, row.status);
  }
  blank();

  add('PRINT JOBS');
  add('ID', 'Job', 'Customer', 'Event', 'Session', 'Printer', 'Image Format', 'Paper Size', 'Copies', 'Status', 'Error', 'Created', 'Completed');
  for (const row of report.printJobs || []) {
    add(row.id, row.jobCode, row.customerName, row.eventName, row.sessionCode, row.printerName, row.imageFormat, row.paperSize, row.copies, row.status, row.errorMessage, row.createdAt, row.completedAt);
  }
  blank();

  add('PRINT USAGE BY PRINTER');
  add('Printer', 'Jobs', 'Completed Jobs', 'Completed Copies');
  for (const row of report.printsByPrinter || []) {
    add(row.printerName, row.jobs, row.completedJobs, row.copies);
  }
  blank();

  add('PRINT JOBS BY DATE');
  add('Date', 'Jobs', 'Completed Jobs', 'Failed Jobs', 'Completed Copies');
  for (const row of report.printDates || []) {
    add(row.date, row.jobs, row.completedJobs, row.failedJobs, row.copies);
  }
  return `${lines.join('\r\n')}\r\n`;
}

module.exports = { parseDateOnly, dateKey, normalizeRange, getReportData, buildReportCsv };
