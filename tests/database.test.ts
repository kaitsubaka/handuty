import { beforeAll, describe, expect, it } from 'vitest';
import { asUser, codeOf, createDatabase, createUser, type Database } from './db/database';

const DAY_MS = 24 * 60 * 60 * 1000;

/** A 30-minute boundary `days` days from now, plus `minutes`. */
function slot(days: number, minutes = 0): string {
  const start = new Date(Date.now() + days * DAY_MS);
  start.setUTCMinutes(0, 0, 0);
  return new Date(start.getTime() + minutes * 60 * 1000).toISOString();
}

let db: Database;

async function register(userId: string, role: 'CLIENT' | 'WORKER', birthDate = '1990-01-01') {
  await createUser(db, userId);
  return asUser(
    db,
    userId,
    `select * from public.register_profile($1, $2, 'Bogotá', '3001234567', '1234567', $3, 'Calle 1')`,
    [`${userId} name`, role, birthDate],
  );
}

async function saveService(workerId: string, category = 'PAINTING', id: string | null = null) {
  const [service] = await asUser<{ id: string }>(
    db,
    workerId,
    `select * from public.save_service($1, $2, 20000, 'Interior painting')`,
    [id, category],
  );
  return service;
}

function book(clientId: string, serviceId: string, startAt: string, minutes = 60) {
  return asUser<{ id: string; price: number; address: string }>(
    db,
    clientId,
    `select * from public.book_service($1, $2, $3)`,
    [serviceId, startAt, minutes],
  );
}

beforeAll(async () => {
  db = await createDatabase();
  await register('worker', 'WORKER');
  await register('client', 'CLIENT');
  await register('other', 'CLIENT');
}, 60_000);

describe('profiles (R1, R2, D6)', () => {
  it('refuses a second profile', async () => {
    expect(
      await codeOf(
        asUser(
          db,
          'client',
          `select public.register_profile('x', 'CLIENT', 'c', '3001234567', '1234567', '1990-01-01', 'a')`,
        ),
      ),
    ).toBe('PROFILE_EXISTS');
  });

  it('refuses an underage user and writes nothing', async () => {
    const young = new Date(Date.now() - 17 * 365 * DAY_MS).toISOString().slice(0, 10);
    expect(await codeOf(register('young', 'CLIENT', young))).toBe('UNDERAGE');
    const rows = await db.query(`select 1 from public.profiles where user_id = 'young'`);
    expect(rows.rows).toHaveLength(0);
  });

  it('refuses a signed-out caller', async () => {
    expect(
      await codeOf(asUser(db, null, `select public.edit_profile('c', '3001234567', 'a')`)),
    ).toMatch(/permission denied/);
  });

  it('shows private data only to its owner', async () => {
    expect(await asUser(db, 'client', 'select user_id from public.private_profiles')).toEqual([
      { user_id: 'client' },
    ]);
    expect(await codeOf(asUser(db, null, 'select * from public.profiles'))).toMatch(
      /permission denied/,
    );
  });

  it('edits only the contact fields, validated', async () => {
    expect(await codeOf(asUser(db, 'client', `select public.edit_profile('c', 'abc', 'a')`))).toBe(
      'INVALID_PHONE',
    );
    const [profile] = await asUser<{ city: string }>(
      db,
      'client',
      `select * from public.edit_profile(' Medellín ', '3009999999', 'Calle 2')`,
    );
    expect(profile.city).toBe('Medellín');
  });

  it('gives users no direct write access', async () => {
    expect(
      await codeOf(asUser(db, 'client', `update public.profiles set name = 'x' where true`)),
    ).toMatch(/permission denied/);
  });
});

describe('services (R3, R7)', () => {
  it('lets only workers save services, one per category', async () => {
    expect(await codeOf(saveService('client'))).toBe('FORBIDDEN');
    const service = await saveService('worker', 'CLEANING');
    expect(await codeOf(saveService('worker', 'CLEANING'))).toBe('CATEGORY_TAKEN');
    expect(await codeOf(saveService('worker', 'PAINTING', service.id))).toBeUndefined();
  });

  it('is readable by signed-out visitors', async () => {
    const rows = await asUser(db, null, 'select category from public.services');
    expect(rows.length).toBeGreaterThan(0);
  });

  it('refuses to remove a service with upcoming bookings', async () => {
    const service = await saveService('worker', 'GARDENING');
    await book('other', service.id, slot(3));
    expect(
      await codeOf(asUser(db, 'worker', `select public.remove_service($1)`, [service.id])),
    ).toBe('SERVICE_HAS_BOOKINGS');
  });
});

describe('bookings (R4, R5, R6)', () => {
  let serviceId: string;

  beforeAll(async () => {
    serviceId = (await saveService('worker', 'PLUMBING')).id;
  });

  it('books a free slot at the hourly price with the client address', async () => {
    const [booking] = await book('client', serviceId, slot(1), 90);
    expect(booking.price).toBe(30000);
    expect(booking.address).toBe('Calle 2');
  });

  it('refuses overlapping, misaligned, past and too-far slots', async () => {
    await book('client', serviceId, slot(2));
    expect(await codeOf(book('other', serviceId, slot(2, 30)))).toBe('SLOT_TAKEN');
    expect(await codeOf(book('other', serviceId, slot(2, 60)))).toBeUndefined();
    expect(await codeOf(book('other', serviceId, slot(4, 10)))).toBe('INVALID_START');
    expect(await codeOf(book('other', serviceId, slot(-1)))).toBe('START_IN_PAST');
    expect(await codeOf(book('other', serviceId, slot(91)))).toBe('START_TOO_FAR');
    expect(await codeOf(book('other', serviceId, slot(5), 45))).toBe('INVALID_DURATION');
    expect(await codeOf(book('worker', serviceId, slot(6)))).toBe('FORBIDDEN');
  });

  it('shows a booking only to its client and worker', async () => {
    const [booking] = await book('client', serviceId, slot(7));
    const visible = (user: string) =>
      asUser(db, user, 'select id from public.bookings where id = $1', [booking.id]);
    expect(await visible('client')).toHaveLength(1);
    expect(await visible('worker')).toHaveLength(1);
    expect(await visible('other')).toHaveLength(0);
  });

  it('gives busy slots to signed-in users only', async () => {
    const slots = await asUser(db, 'other', 'select * from public.busy_slots($1)', [serviceId]);
    expect(slots.length).toBeGreaterThan(0);
    expect(Object.keys(slots[0])).toEqual(['start_at', 'end_at']);
    expect(
      await codeOf(asUser(db, null, 'select * from public.busy_slots($1)', [serviceId])),
    ).toMatch(/permission denied/);
  });

  it('caps the upcoming bookings of a client', async () => {
    await register('busy', 'CLIENT');
    for (let day = 10; day < 20; day += 1) {
      await book('busy', serviceId, slot(day));
    }
    expect(await codeOf(book('busy', serviceId, slot(30)))).toBe('TOO_MANY_BOOKINGS');
  });

  it('cancels only the own upcoming booking', async () => {
    const [booking] = await book('client', serviceId, slot(8));
    const cancel = (user: string) =>
      asUser(db, user, 'select public.cancel_booking($1)', [booking.id]);
    expect(await codeOf(cancel('other'))).toBe('FORBIDDEN');
    expect(await codeOf(cancel('client'))).toBeUndefined();
    expect(await codeOf(cancel('client'))).toBe('BOOKING_NOT_FOUND');
  });

  it('rates a finished booking once and moves the service average', async () => {
    const past = await db.query<{ id: string }>(
      `insert into public.bookings (service_id, client_id, worker_id, client_name, worker_name,
         category, address, start_at, end_at, price)
       values ($1, 'client', 'worker', 'c', 'w', 'PLUMBING', 'a',
         now() - interval '3 hours', now() - interval '2 hours', 1000),
         ($1, 'client', 'worker', 'c', 'w', 'PLUMBING', 'a',
         now() - interval '5 hours', now() - interval '4 hours', 1000)
       returning id`,
      [serviceId],
    );
    const [first, second] = past.rows.map((row) => row.id);
    const rate = (user: string, id: string, rating: number) =>
      asUser(db, user, 'select public.rate_booking($1, $2)', [id, rating]);
    expect(await codeOf(rate('other', first, 5))).toBe('FORBIDDEN');
    expect(await codeOf(rate('client', first, 6))).toBe('INVALID_RATING');
    await rate('client', first, 5);
    await rate('client', second, 2);
    expect(await codeOf(rate('client', first, 4))).toBe('ALREADY_RATED');
    const service = await db.query(
      'select rating_sum, rating_count, rating::text from public.services where id = $1',
      [serviceId],
    );
    expect(service.rows[0]).toEqual({ rating_sum: 7, rating_count: 2, rating: '3.5' });
  });

  it('refuses to rate an unfinished booking', async () => {
    const [booking] = await book('client', serviceId, slot(9));
    expect(
      await codeOf(asUser(db, 'client', 'select public.rate_booking($1, 4)', [booking.id])),
    ).toBe('BOOKING_NOT_FINISHED');
  });
});

describe('chats (R8)', () => {
  it('opens one chat per client and worker', async () => {
    const open = () =>
      asUser<{ id: string }>(db, 'client', `select * from public.open_chat('worker')`);
    const [first] = await open();
    const [again] = await open();
    expect(first.id).toBe('client_worker');
    expect(again.id).toBe(first.id);
    expect(await codeOf(asUser(db, 'worker', `select public.open_chat('client')`))).toBe(
      'FORBIDDEN',
    );
    expect(await codeOf(asUser(db, 'client', `select public.open_chat('other')`))).toBe(
      'WORKER_NOT_FOUND',
    );
  });

  it('lets only participants send and read, at most 10 a minute', async () => {
    const send = (user: string, text: string) =>
      asUser(db, user, `select * from public.send_message('client_worker', $1)`, [text]);
    expect(await codeOf(send('other', 'hi'))).toBe('FORBIDDEN');
    expect(await codeOf(send('client', '   '))).toBe('INVALID_MESSAGE');
    for (let i = 0; i < 10; i += 1) {
      await send('client', `message ${i}`);
    }
    expect(await codeOf(send('client', 'one more'))).toBe('TOO_MANY_MESSAGES');
    expect(await codeOf(send('worker', 'reply'))).toBeUndefined();

    const read = (user: string) => asUser(db, user, 'select id from public.messages');
    expect(await read('worker')).toHaveLength(11);
    expect(await read('other')).toHaveLength(0);
    const [chat] = await asUser<{ last_message: string }>(
      db,
      'client',
      'select last_message from public.chats',
    );
    expect(chat.last_message).toBe('reply');
  });
});
